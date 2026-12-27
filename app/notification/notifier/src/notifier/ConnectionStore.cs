using Amazon.SimpleSystemsManagement;
using Amazon.SimpleSystemsManagement.Model;

using MongoDB.Bson;
using MongoDB.Driver;
using MongoDB.Driver.Authentication.AWS;

namespace notifier;

/// <summary>Looks up the open WebSocket connection ids for a user.</summary>
public interface IConnectionStore
{
    Task<IReadOnlyList<string>> GetConnectionIdsForUserAsync(string userId);
}

/// <summary>
/// Reads the connections collection written by the connections stack's onconnect/ondisconnect,
/// where each document's <c>_id</c> is the WebSocket connectionId.
/// </summary>
public class MongoConnectionStore : IConnectionStore
{
    private readonly IAmazonSimpleSystemsManagement _ssmClient;
    private readonly string _connectionStringParameterName;
    private readonly string _databaseName;
    private readonly string _collectionName;

    // Lambda constructs Function (and so this store) once per execution environment, so this
    // fetches the SSM parameter / opens the Mongo client once per cold start, not per invocation.
    private Lazy<Task<IMongoCollection<BsonDocument>>> _collection;

    // Lets the connection string use authMechanism=MONGODB-AWS (sign in to Atlas with the Lambda's
    // IAM role, no password). Must run once, before any MongoClient is created. Connection strings
    // with a username and password keep working.
    static MongoConnectionStore()
    {
        MongoClientSettings.Extensions.AddAWSAuthentication();
    }

    public MongoConnectionStore(
        IAmazonSimpleSystemsManagement ssmClient,
        string connectionStringParameterName,
        string databaseName,
        string collectionName)
    {
        _ssmClient = ssmClient;
        _connectionStringParameterName = connectionStringParameterName;
        _databaseName = databaseName;
        _collectionName = collectionName;
        _collection = new Lazy<Task<IMongoCollection<BsonDocument>>>(ConnectAsync);
    }

    public async Task<IReadOnlyList<string>> GetConnectionIdsForUserAsync(string userId)
    {
        IMongoCollection<BsonDocument> collection;
        try
        {
            collection = await _collection.Value;
        }
        catch
        {
            // Don't cache a failed SSM fetch / connection for the rest of this environment's life.
            _collection = new Lazy<Task<IMongoCollection<BsonDocument>>>(ConnectAsync);
            throw;
        }

        var filter = Builders<BsonDocument>.Filter.Eq("userId", userId);
        var documents = await collection.Find(filter).ToListAsync();
        return documents.Select(d => d["_id"].AsString).ToList();
    }

    private async Task<IMongoCollection<BsonDocument>> ConnectAsync()
    {
        // The env var only names the SSM SecureString holding the connection string; the secret
        // itself is never in config or source.
        var parameter = await _ssmClient.GetParameterAsync(new GetParameterRequest
        {
            Name = _connectionStringParameterName,
            WithDecryption = true
        });

        var client = new MongoClient(parameter.Parameter.Value);
        return client.GetDatabase(_databaseName).GetCollection<BsonDocument>(_collectionName);
    }
}
