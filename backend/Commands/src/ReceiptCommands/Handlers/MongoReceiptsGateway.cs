using System;
using System.Linq;
using System.Threading.Tasks;

using Amazon.SimpleSystemsManagement;
using Amazon.SimpleSystemsManagement.Model;

using MongoDB.Bson;
using MongoDB.Driver;

using ReceiptCommand.Model;

namespace ReceiptCommands.Handlers;

/// <summary>
/// Writes receipts to MongoDB Atlas. Used behind <see cref="DualWriteReceiptsGateway"/> while
/// DynamoDB is still the system of record for reads (see app/api/template.yaml, which still
/// queries DynamoDB directly via VTL) - this gateway is the write side of the migration running
/// ahead of the read side.
/// </summary>
public class MongoReceiptsGateway : ISaveReceiptsGateway
{
    private readonly IAmazonSimpleSystemsManagement _ssmClient;

    // Settings come from AWS Systems Manager Parameter Store, never from a committed file:
    // MONGO_CONNECTION_STRING_PARAM only names the SSM parameter that holds the real
    // connection string (a SecureString), it is not the secret itself.
    private readonly string _mongoConnectionStringParameterName = Environment.GetEnvironmentVariable("MONGO_CONNECTION_STRING_PARAM") ?? throw new ArgumentNullException("MONGO_CONNECTION_STRING_PARAM");
    private readonly string _mongoDatabaseName = Environment.GetEnvironmentVariable("MONGO_DATABASE_NAME") ?? throw new ArgumentNullException("MONGO_DATABASE_NAME");
    private readonly string _mongoReceiptsCollectionName = Environment.GetEnvironmentVariable("MONGO_RECEIPTS_COLLECTION_NAME") ?? throw new ArgumentNullException("MONGO_RECEIPTS_COLLECTION_NAME");

    // Cached across warm invocations of the same Lambda execution environment, so we only hit
    // SSM / open a Mongo connection once per cold start rather than on every invocation.
    private static Lazy<Task<IMongoCollection<BsonDocument>>> _receiptsCollection;

    public MongoReceiptsGateway(IAmazonSimpleSystemsManagement ssmClient)
    {
        _ssmClient = ssmClient;
    }

    public async Task SaveAsync(SaveReceiptDetails receiptDetails)
    {
        var collection = await GetReceiptsCollectionAsync();
        var document = ToBsonDocument(receiptDetails);

        await collection.ReplaceOneAsync(
            Builders<BsonDocument>.Filter.Eq("_id", receiptDetails.Id),
            document,
            new ReplaceOptions { IsUpsert = true });
    }

    private Task<IMongoCollection<BsonDocument>> GetReceiptsCollectionAsync()
    {
        _receiptsCollection ??= new Lazy<Task<IMongoCollection<BsonDocument>>>(async () =>
        {
            var parameter = await _ssmClient.GetParameterAsync(new GetParameterRequest
            {
                Name = _mongoConnectionStringParameterName,
                WithDecryption = true
            });

            var client = new MongoClient(parameter.Parameter.Value);
            return client.GetDatabase(_mongoDatabaseName).GetCollection<BsonDocument>(_mongoReceiptsCollectionName);
        });

        return _receiptsCollection.Value;
    }

    // Mirrors the field names the DynamoDB side already uses (receipt_id, user_id, ...) so the
    // eventual read-API migration (app/api/template.yaml) can read either store with the same shape.
    //
    // Every field here goes through ToBsonString/ToBsonDecimal rather than a bare property access:
    // BsonDocument's indexer throws ArgumentNullException on a plain C# null (the implicit
    // string -> BsonValue conversion returns null for a null string, not BsonNull.Value), and
    // most of these fields (job_id, notes, individual shop/item fields, ...) are legitimately
    // null for a manually-entered receipt.
    private static BsonDocument ToBsonDocument(SaveReceiptDetails receipt) => new()
    {
        ["_id"] = receipt.Id,
        ["user_id"] = ToBsonString(receipt.UserId),
        ["job_id"] = ToBsonString(receipt.JobId),
        ["day"] = ToBsonString(receipt.Day),
        ["shop"] = ToBsonShop(receipt.Shop),
        ["total"] = ToBsonDecimal(receipt.Total),
        ["total_vat"] = ToBsonDecimal(receipt.TotalVAT),
        ["items"] = new BsonArray((receipt.Items ?? new()).Select(ToBsonItem)),
        ["tags"] = new BsonArray(receipt.Tags ?? new()),
        ["notes"] = ToBsonString(receipt.Notes)
    };

    private static BsonValue ToBsonShop(UpdateShop shop) => shop is null
        ? BsonNull.Value
        : new BsonDocument
        {
            ["name"] = ToBsonString(shop.Name),
            ["owner"] = ToBsonString(shop.Owner),
            ["vat"] = ToBsonString(shop.Vat),
            ["phone"] = ToBsonString(shop.Phone),
            ["address"] = ToBsonString(shop.Address),
            ["city"] = ToBsonString(shop.City)
        };

    private static BsonValue ToBsonItem(UpdateReceiptItem item) => new BsonDocument
    {
        ["name"] = ToBsonString(item.Name),
        ["vat"] = ToBsonDecimal(item.VAT),
        ["price"] = ToBsonDecimal(item.Price)
    };

    private static BsonValue ToBsonString(string value) => value is null ? BsonNull.Value : new BsonString(value);

    private static BsonValue ToBsonDecimal(decimal? value) => value.HasValue ? new BsonDecimal128(value.Value) : BsonNull.Value;
}

/// <summary>
/// Writes to DynamoDB (still authoritative for reads) and, best-effort, to MongoDB Atlas - the
/// dual-write step of the DynamoDB -> MongoDB Atlas migration (see [[migration-plan]]). A Mongo
/// failure is logged but never fails the request: DynamoDB remains the system of record until
/// the read API (app/api/template.yaml) is also migrated, at which point this drops back down
/// to a single Mongo-only gateway.
/// </summary>
public class DualWriteReceiptsGateway : ISaveReceiptsGateway
{
    private readonly DynamoDBReceiptsGateway _primary;
    private readonly MongoReceiptsGateway _secondary;

    public DualWriteReceiptsGateway(DynamoDBReceiptsGateway primary, MongoReceiptsGateway secondary)
    {
        _primary = primary;
        _secondary = secondary;
    }

    public async Task SaveAsync(SaveReceiptDetails receiptDetails)
    {
        await _primary.SaveAsync(receiptDetails);

        try
        {
            await _secondary.SaveAsync(receiptDetails);
        }
        catch (Exception ex)
        {
            Console.Error.WriteLine($"Mongo dual-write failed for receipt {receiptDetails.Id}: {ex}");
        }
    }
}
