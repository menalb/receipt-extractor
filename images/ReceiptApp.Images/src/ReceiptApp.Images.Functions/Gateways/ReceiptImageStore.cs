using System;
using System.Threading.Tasks;

using Amazon.SimpleSystemsManagement;
using Amazon.SimpleSystemsManagement.Model;

using MongoDB.Bson;
using MongoDB.Driver;
using MongoDB.Driver.Authentication.AWS;

namespace ReceiptApp.Images.Functions;

/// <summary>Finds where a receipt's images live in S3.</summary>
public interface IReceiptImageStore
{
    /// <summary>
    /// The thumbnail's S3 key for the receipt, or null when the receipt doesn't exist, belongs to
    /// another user, or has no image (e.g. a manually entered receipt).
    /// </summary>
    Task<string> GetThumbnailPathAsync(string userId, string receiptId);
}

/// <summary>
/// Reads the <c>image.thumbnail</c> field of the receipts collection written by backend/Analyzer
/// (and backfilled from DynamoDB with the same shape).
/// </summary>
public class MongoReceiptImageStore : IReceiptImageStore
{
    private readonly IAmazonSimpleSystemsManagement _ssmClient;
    private readonly string _connectionStringParameterName;
    private readonly string _databaseName;
    private readonly string _receiptsCollectionName;

    // Lambda builds Functions (and so this store) once per execution environment: the SSM fetch
    // and Mongo client happen once per cold start. A failed attempt isn't cached.
    private Lazy<Task<IMongoCollection<BsonDocument>>> _receipts;

    // Lets the connection string use authMechanism=MONGODB-AWS (sign in to Atlas with the Lambda's
    // IAM role, no password). Must run once, before any MongoClient is created. Connection strings
    // with a username and password keep working.
    static MongoReceiptImageStore()
    {
        MongoClientSettings.Extensions.AddAWSAuthentication();
    }

    public MongoReceiptImageStore(
        IAmazonSimpleSystemsManagement ssmClient,
        string connectionStringParameterName,
        string databaseName,
        string receiptsCollectionName)
    {
        _ssmClient = ssmClient;
        _connectionStringParameterName = connectionStringParameterName;
        _databaseName = databaseName;
        _receiptsCollectionName = receiptsCollectionName;
        _receipts = new Lazy<Task<IMongoCollection<BsonDocument>>>(ConnectAsync);
    }

    public async Task<string> GetThumbnailPathAsync(string userId, string receiptId)
    {
        IMongoCollection<BsonDocument> receipts;
        try
        {
            receipts = await _receipts.Value;
        }
        catch
        {
            _receipts = new Lazy<Task<IMongoCollection<BsonDocument>>>(ConnectAsync);
            throw;
        }

        // Scoped by user as well as id: a receipt id from another user must look like "not found".
        var filter = Builders<BsonDocument>.Filter.And(
            Builders<BsonDocument>.Filter.Eq("_id", receiptId),
            Builders<BsonDocument>.Filter.Eq("user_id", userId));

        var document = await receipts
            .Find(filter)
            .Project(Builders<BsonDocument>.Projection.Include("image.thumbnail"))
            .FirstOrDefaultAsync();

        return ThumbnailPathOf(document);
    }

    /// <summary>Extracts image.thumbnail, tolerating a missing/null image or thumbnail.</summary>
    public static string ThumbnailPathOf(BsonDocument receipt)
    {
        if (receipt is null ||
            !receipt.TryGetValue("image", out var image) || !image.IsBsonDocument ||
            !image.AsBsonDocument.TryGetValue("thumbnail", out var thumbnail) || !thumbnail.IsString)
        {
            return null;
        }

        return string.IsNullOrEmpty(thumbnail.AsString) ? null : thumbnail.AsString;
    }

    private async Task<IMongoCollection<BsonDocument>> ConnectAsync()
    {
        if (string.IsNullOrEmpty(_connectionStringParameterName) ||
            string.IsNullOrEmpty(_databaseName) ||
            string.IsNullOrEmpty(_receiptsCollectionName))
        {
            throw new InvalidOperationException(
                "MONGO_CONNECTION_STRING_PARAM, MONGO_DATABASE_NAME and MONGO_RECEIPTS_COLLECTION_NAME must be set");
        }

        // The env var only names the SSM SecureString holding the connection string.
        var parameter = await _ssmClient.GetParameterAsync(new GetParameterRequest
        {
            Name = _connectionStringParameterName,
            WithDecryption = true
        });

        var client = new MongoClient(parameter.Parameter.Value);
        return client.GetDatabase(_databaseName).GetCollection<BsonDocument>(_receiptsCollectionName);
    }
}
