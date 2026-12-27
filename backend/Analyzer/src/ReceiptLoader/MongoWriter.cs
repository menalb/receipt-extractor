using System;
using System.Linq;
using System.Threading.Tasks;

using Amazon.SimpleSystemsManagement;
using Amazon.SimpleSystemsManagement.Model;

using MongoDB.Bson;
using MongoDB.Driver;
using MongoDB.Driver.Authentication.AWS;

namespace ReceiptLoader
{
    /// <summary>
    /// Writes to MongoDB Atlas - the sole system of record now that the read API also reads from
    /// Mongo and the historical backfill has run. Previously used as a best-effort dual-write
    /// alongside DynamoDB while DynamoDB was still authoritative.
    /// </summary>
    public class MongoWriter : IReceiptStore
    {
        private readonly IAmazonSimpleSystemsManagement _ssmClient;

        // Settings come from AWS Systems Manager Parameter Store, never from a committed file:
        // MONGO_CONNECTION_STRING_PARAM only names the SSM parameter that holds the real
        // connection string (a SecureString), it is not the secret itself.
        private readonly string _mongoConnectionStringParameterName = Environment.GetEnvironmentVariable("MONGO_CONNECTION_STRING_PARAM") ?? throw new ArgumentNullException("MONGO_CONNECTION_STRING_PARAM");
        private readonly string _mongoDatabaseName = Environment.GetEnvironmentVariable("MONGO_DATABASE_NAME") ?? throw new ArgumentNullException("MONGO_DATABASE_NAME");
        private readonly string _mongoJobsCollectionName = Environment.GetEnvironmentVariable("MONGO_JOBS_COLLECTION_NAME") ?? throw new ArgumentNullException("MONGO_JOBS_COLLECTION_NAME");
        private readonly string _mongoRawItemsCollectionName = Environment.GetEnvironmentVariable("MONGO_RAW_ITEMS_COLLECTION_NAME") ?? throw new ArgumentNullException("MONGO_RAW_ITEMS_COLLECTION_NAME");
        private readonly string _mongoReceiptsCollectionName = Environment.GetEnvironmentVariable("MONGO_RECEIPTS_COLLECTION_NAME") ?? throw new ArgumentNullException("MONGO_RECEIPTS_COLLECTION_NAME");

        // Cached across warm invocations of the same Lambda execution environment, so we only hit
        // SSM / open a Mongo connection once per cold start rather than on every invocation.
        private static Lazy<Task<IMongoDatabase>> _database;

        // Lets the connection string use authMechanism=MONGODB-AWS (sign in to Atlas with the Lambda's
        // IAM role, no password). Must run once, before any MongoClient is created. Connection
        // strings with a username and password keep working.
        static MongoWriter()
        {
            MongoClientSettings.Extensions.AddAWSAuthentication();
        }

        public MongoWriter(IAmazonSimpleSystemsManagement ssmClient)
        {
            _ssmClient = ssmClient;
        }

        private Task<IMongoDatabase> GetDatabaseAsync()
        {
            _database ??= new Lazy<Task<IMongoDatabase>>(async () =>
            {
                var parameter = await _ssmClient.GetParameterAsync(new GetParameterRequest
                {
                    Name = _mongoConnectionStringParameterName,
                    WithDecryption = true
                });

                var client = new MongoClient(parameter.Parameter.Value);
                return client.GetDatabase(_mongoDatabaseName);
            });

            return _database.Value;
        }

        public async Task LogInitJobAsync(string jobId, string userId, string fileName)
        {
            var db = await GetDatabaseAsync();
            var collection = db.GetCollection<BsonDocument>(_mongoJobsCollectionName);

            var document = new BsonDocument
            {
                ["_id"] = jobId,
                ["user_id"] = ToBsonString(userId),
                ["file_path"] = ToBsonString(fileName),
                ["job_status"] = "SUBMITTED",
                ["submission_time"] = DateTime.UtcNow.ToString("o", System.Globalization.CultureInfo.InvariantCulture)
            };

            await collection.ReplaceOneAsync(
                Builders<BsonDocument>.Filter.Eq("_id", jobId),
                document,
                new ReplaceOptions { IsUpsert = true });
        }

        public async Task LogFinishJobAsync(string jobId, string status)
        {
            var db = await GetDatabaseAsync();
            var collection = db.GetCollection<BsonDocument>(_mongoJobsCollectionName);

            var update = Builders<BsonDocument>.Update
                .Set("job_status", ToBsonString(status))
                .Set("completed_time", DateTime.UtcNow.ToString("o", System.Globalization.CultureInfo.InvariantCulture));

            await collection.UpdateOneAsync(Builders<BsonDocument>.Filter.Eq("_id", jobId), update);
        }

        public async Task LogRawReceiptAsync(string jobId, string receiptId, string userId, string blocksJson)
        {
            var db = await GetDatabaseAsync();
            var collection = db.GetCollection<BsonDocument>(_mongoRawItemsCollectionName);

            // Kept as a JSON string, mirroring how DynamoDB stores it (LogRawReceipt in Function.cs) -
            // this is write-only audit/debug data, not something the app queries into.
            var document = new BsonDocument
            {
                ["_id"] = receiptId,
                ["user_id"] = ToBsonString(userId),
                ["job_id"] = ToBsonString(jobId),
                ["blocks"] = ToBsonString(blocksJson)
            };

            await collection.ReplaceOneAsync(
                Builders<BsonDocument>.Filter.Eq("_id", receiptId),
                document,
                new ReplaceOptions { IsUpsert = true });
        }

        public async Task StoreReceiptItemsAsync(
            Analyzer.BlockAnalisysResult result,
            string receiptId,
            string userId,
            string jobId,
            string imagePath,
            string thumbnailPath)
        {
            var db = await GetDatabaseAsync();
            var collection = db.GetCollection<BsonDocument>(_mongoReceiptsCollectionName);

            var day = result.DateTime ?? DateTime.UtcNow;
            var shop = result.Shop;
            var items = result.Items;

            var document = new BsonDocument
            {
                ["_id"] = receiptId,
                ["user_id"] = ToBsonString(userId),
                ["job_id"] = ToBsonString(jobId),
                ["day"] = day.ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture),
                // Note: DynamoDB stores this path's shop phone number under "phone_number" (see
                // Function.cs StoreReceiptItems), while the Commands stack's manual-entry path
                // stores it under "phone" in the very same receipts-items table - a pre-existing
                // inconsistency between the two write paths. Normalized to "phone" here so the
                // Mongo receipts collection has one consistent shape regardless of write path
                // (and matches what the SPA's client model already expects).
                ["shop"] = shop is null
                    ? BsonNull.Value
                    : new BsonDocument
                    {
                        ["name"] = ToBsonString(shop.Name),
                        ["owner"] = ToBsonString(shop.Owner),
                        ["vat"] = ToBsonString(shop.VAT),
                        ["phone"] = ToBsonString(shop.PhoneNumber),
                        ["address"] = ToBsonString(shop.Address),
                        ["city"] = ToBsonString(shop.City)
                    },
                ["items"] = new BsonArray((items?.Items ?? Enumerable.Empty<Analyzer.Item>()).Select(item => new BsonDocument
                {
                    ["name"] = ToBsonString(item.Name),
                    ["vat"] = ToBsonDecimalDefaultZero(item.VAT),
                    ["price"] = ToBsonDecimalDefaultZero(item.Price)
                })),
                ["total"] = ToBsonDecimalDefaultZero(items?.Total),
                ["total_vat"] = ToBsonDecimalDefaultZero(items?.TotalVAT),
                ["image"] = new BsonDocument
                {
                    ["path"] = ToBsonString(imagePath),
                    ["thumbnail"] = ToBsonString(thumbnailPath)
                },
                ["tags"] = new BsonArray(),
                ["notes"] = BsonNull.Value,
                ["timestamp"] = DateTime.UtcNow.ToString("o", System.Globalization.CultureInfo.InvariantCulture)
            };

            await collection.ReplaceOneAsync(
                Builders<BsonDocument>.Filter.Eq("_id", receiptId),
                document,
                new ReplaceOptions { IsUpsert = true });
        }

        private static BsonValue ToBsonString(string value) => value is null ? BsonNull.Value : new BsonString(value);

        // Defaults to 0 rather than null: matches the original DynamoDB write's convention
        // (StoreReceiptItems always wrote "0" for a missing total/total_vat/item vat/price, never
        // null) and, more importantly, the client's ReceiptItem.VAT/Price are non-nullable decimal
        // - a stored null serializes to JSON null, which throws client-side on deserialization.
        private static BsonValue ToBsonDecimalDefaultZero(decimal? value) => new BsonDecimal128(value ?? 0);
    }
}
