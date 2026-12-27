using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;

using Amazon.SimpleSystemsManagement;
using Amazon.SimpleSystemsManagement.Model;

using MongoDB.Driver;
using MongoDB.Driver.Authentication.AWS;

using ReceiptQueries.Model;

namespace ReceiptQueries.Handlers;

/// <summary>
/// Read-only access to the MongoDB Atlas collections that backend/Commands'
/// MongoReceiptsGateway and backend/Analyzer's MongoWriter dual-write into (plus the one-time
/// backfill of everything that predates both). Replaces the VTL-direct-to-DynamoDB integrations
/// previously in app/api/template.yaml for GET /receipts, GET/DELETE /receipts/receipt/{id} and
/// GET /jobs.
/// </summary>
public interface IReceiptsReader
{
    Task<IEnumerable<ReceiptDocument>> GetReceiptsAsync(string userId, string dayFrom, string dayExclusiveUpperBound);
    Task<ReceiptDocument> GetReceiptAsync(string userId, string receiptId);
    Task<bool> DeleteReceiptAsync(string userId, string receiptId);
    Task<IEnumerable<JobDocument>> GetJobsAsync(string userId);
    /// <summary>All the user's receipts with only id, day, shop name and items - for the price tracker.</summary>
    Task<IEnumerable<ReceiptDocument>> GetReceiptsWithItemsAsync(string userId);
}

public class MongoReceiptsReader : IReceiptsReader
{
    private readonly IAmazonSimpleSystemsManagement _ssmClient;

    // Settings come from AWS Systems Manager Parameter Store, never from a committed file:
    // MONGO_CONNECTION_STRING_PARAM only names the SSM parameter that holds the real
    // connection string (a SecureString), it is not the secret itself.
    private readonly string _mongoConnectionStringParameterName = Environment.GetEnvironmentVariable("MONGO_CONNECTION_STRING_PARAM") ?? throw new ArgumentNullException("MONGO_CONNECTION_STRING_PARAM");
    private readonly string _mongoDatabaseName = Environment.GetEnvironmentVariable("MONGO_DATABASE_NAME") ?? throw new ArgumentNullException("MONGO_DATABASE_NAME");
    private readonly string _mongoReceiptsCollectionName = Environment.GetEnvironmentVariable("MONGO_RECEIPTS_COLLECTION_NAME") ?? throw new ArgumentNullException("MONGO_RECEIPTS_COLLECTION_NAME");
    private readonly string _mongoJobsCollectionName = Environment.GetEnvironmentVariable("MONGO_JOBS_COLLECTION_NAME") ?? throw new ArgumentNullException("MONGO_JOBS_COLLECTION_NAME");

    // Cached across warm invocations of the same Lambda execution environment, so we only hit
    // SSM / open a Mongo connection once per cold start rather than on every invocation.
    private static Lazy<Task<IMongoDatabase>> _database;

    // Lets the connection string use authMechanism=MONGODB-AWS (sign in to Atlas with the Lambda's
    // IAM role, no password). Must run once, before any MongoClient is created. Connection strings
    // with a username and password keep working.
    static MongoReceiptsReader()
    {
        MongoClientSettings.Extensions.AddAWSAuthentication();
    }

    public MongoReceiptsReader(IAmazonSimpleSystemsManagement ssmClient)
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

    private async Task<IMongoCollection<ReceiptDocument>> GetReceiptsCollectionAsync()
    {
        var db = await GetDatabaseAsync();
        return db.GetCollection<ReceiptDocument>(_mongoReceiptsCollectionName);
    }

    private async Task<IMongoCollection<JobDocument>> GetJobsCollectionAsync()
    {
        var db = await GetDatabaseAsync();
        return db.GetCollection<JobDocument>(_mongoJobsCollectionName);
    }

    /// <summary>day is an inclusive lower bound, dayExclusiveUpperBound an exclusive upper bound - same semantics as the VTL this replaces ("day >= from and day < to"), both "yyyy-MM-dd" strings.</summary>
    public async Task<IEnumerable<ReceiptDocument>> GetReceiptsAsync(string userId, string dayFrom, string dayExclusiveUpperBound)
    {
        var collection = await GetReceiptsCollectionAsync();

        var filter = Builders<ReceiptDocument>.Filter.And(
            Builders<ReceiptDocument>.Filter.Eq(r => r.UserId, userId),
            Builders<ReceiptDocument>.Filter.Gte(r => r.Day, dayFrom),
            Builders<ReceiptDocument>.Filter.Lt(r => r.Day, dayExclusiveUpperBound));

        return await collection.Find(filter).ToListAsync();
    }

    /// <summary>Scoped to userId too, same ownership enforcement the VTL's composite-key Query had (a user can't fetch someone else's receipt by guessing an id).</summary>
    public async Task<ReceiptDocument> GetReceiptAsync(string userId, string receiptId)
    {
        var collection = await GetReceiptsCollectionAsync();

        var filter = Builders<ReceiptDocument>.Filter.And(
            Builders<ReceiptDocument>.Filter.Eq(r => r.Id, receiptId),
            Builders<ReceiptDocument>.Filter.Eq(r => r.UserId, userId));

        return await collection.Find(filter).FirstOrDefaultAsync();
    }

    public async Task<bool> DeleteReceiptAsync(string userId, string receiptId)
    {
        var collection = await GetReceiptsCollectionAsync();

        var filter = Builders<ReceiptDocument>.Filter.And(
            Builders<ReceiptDocument>.Filter.Eq(r => r.Id, receiptId),
            Builders<ReceiptDocument>.Filter.Eq(r => r.UserId, userId));

        var result = await collection.DeleteOneAsync(filter);
        return result.DeletedCount > 0;
    }

    /// <summary>
    /// Scans every receipt of the user (a few thousand at most), projected down to what price
    /// matching needs. Matching runs on normalised names in code, so there is no name filter here.
    /// </summary>
    public async Task<IEnumerable<ReceiptDocument>> GetReceiptsWithItemsAsync(string userId)
    {
        var collection = await GetReceiptsCollectionAsync();

        var filter = Builders<ReceiptDocument>.Filter.Eq(r => r.UserId, userId);
        var projection = Builders<ReceiptDocument>.Projection
            .Include(r => r.Id)
            .Include(r => r.Day)
            .Include("shop.name")
            .Include(r => r.Items);

        return await collection.Find(filter).Project<ReceiptDocument>(projection).ToListAsync();
    }

    public async Task<IEnumerable<JobDocument>> GetJobsAsync(string userId)
    {
        var collection = await GetJobsCollectionAsync();

        var filter = Builders<JobDocument>.Filter.Eq(j => j.UserId, userId);

        return await collection.Find(filter).ToListAsync();
    }
}
