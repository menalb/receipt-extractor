using System;
using System.Linq;
using System.Threading.Tasks;

using Amazon.SimpleSystemsManagement;
using Amazon.SimpleSystemsManagement.Model;

using MongoDB.Bson;
using MongoDB.Driver;
using MongoDB.Driver.Authentication.AWS;

using ReceiptCommand.Model;

namespace ReceiptCommands.Handlers;

/// <summary>
/// Writes receipts to MongoDB Atlas - the sole system of record now that the read API
/// (app/api/template.yaml, backed by backend/Queries) also reads from Mongo and the historical
/// backfill has run. Previously used behind a DualWriteReceiptsGateway alongside a
/// DynamoDBReceiptsGateway while DynamoDB was still authoritative for reads.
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

    // Lets the connection string use authMechanism=MONGODB-AWS (sign in to Atlas with the Lambda's
    // IAM role, no password). Must run once, before any MongoClient is created. Connection strings
    // with a username and password keep working.
    static MongoReceiptsGateway()
    {
        MongoClientSettings.Extensions.AddAWSAuthentication();
    }

    public MongoReceiptsGateway(IAmazonSimpleSystemsManagement ssmClient)
    {
        _ssmClient = ssmClient;
    }

    public async Task RegisterAsync(SaveReceiptDetails receiptDetails)
    {
        var collection = await GetReceiptsCollectionAsync();
        await collection.InsertOneAsync(ToBsonDocument(receiptDetails));
    }

    public async Task<bool> UpdateAsync(SaveReceiptDetails receiptDetails)
    {
        var collection = await GetReceiptsCollectionAsync();

        // A partial $set, never a replace: receipts also carry fields the client never sends
        // (image written by the analyzer, job_id), and a replace silently dropped them on every
        // edit. Matching on user_id too means an id belonging to another user is "not found"
        // rather than overwritten.
        var result = await collection.UpdateOneAsync(
            UpdateFilter(receiptDetails),
            ToEditableFieldsUpdate(receiptDetails),
            new UpdateOptions { IsUpsert = false });

        return result.MatchedCount == 1;
    }

    public static FilterDefinition<BsonDocument> UpdateFilter(SaveReceiptDetails receipt) =>
        Builders<BsonDocument>.Filter.And(
            Builders<BsonDocument>.Filter.Eq("_id", receipt.Id),
            Builders<BsonDocument>.Filter.Eq("user_id", receipt.UserId));

    /// <summary>The fields a user may change through PUT; everything else on the document is kept.</summary>
    public static readonly string[] EditableFields = { "day", "shop", "total", "total_vat", "items", "tags", "notes" };

    public static UpdateDefinition<BsonDocument> ToEditableFieldsUpdate(SaveReceiptDetails receipt)
    {
        var full = ToBsonDocument(receipt);
        return Builders<BsonDocument>.Update.Combine(
            EditableFields.Select(field => Builders<BsonDocument>.Update.Set(field, full[field])));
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
    public static BsonDocument ToBsonDocument(SaveReceiptDetails receipt) => new()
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
