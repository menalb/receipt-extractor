// One-off repair: links old receipts to their uploaded photo and creates the missing thumbnail.
//
// Early receipts were stored without an `image { path, thumbnail }` record (and no thumbnail was
// ever generated), so the app can't show their photo even though it is in S3. The link survives
// only indirectly: receipt -> job_id (on the receipt, or in DynamoDB receipt-analyzer-raw)
// -> Mongo jobs.file_path -> the original in the uploads bucket.
//
// Dry run by default: resolves everything and test-builds every thumbnail in memory, writes nothing.
// --apply: uploads new thumbnails (never overwrites an existing object) and sets `image` on receipts
// that still have none. Safe to re-run.
//
// Usage: dotnet run -- [--apply] [--limit N] [--report path.csv]

using System.Collections.Concurrent;
using System.Globalization;
using Amazon;
using Amazon.DynamoDBv2;
using Amazon.DynamoDBv2.Model;
using Amazon.Runtime;
using Amazon.S3;
using Amazon.S3.Model;
using Amazon.SimpleSystemsManagement;
using Amazon.SimpleSystemsManagement.Model;
using MongoDB.Bson;
using MongoDB.Driver;
using ReceiptLoader;

var apply = args.Contains("--apply");
var limit = ArgValue("--limit") is { } l ? int.Parse(l, CultureInfo.InvariantCulture) : int.MaxValue;
var reportPath = ArgValue("--report") ?? $"image-backfill-{(apply ? "apply" : "dry-run")}-{DateTime.UtcNow:yyyyMMdd-HHmmss}.csv";

var region = RegionEndpoint.GetBySystemName(Env("AWS_REGION", "eu-west-1"));
var uploadsBucket = Env("UPLOADS_BUCKET", "receipts-load-bucket-2021");
var thumbnailsBucket = Env("THUMBNAILS_BUCKET", "receipts-thumbnail-bucket-2021");
var rawTable = Env("RAW_TABLE_NAME", "receipt-analyzer-raw");
var connectionStringParam = Env("MONGO_CONNECTION_STRING_PARAM", "/receipt-extractor/mongo/connection-string");
var databaseName = Env("MONGO_DATABASE_NAME", "receipt-extractor");

var s3 = new AmazonS3Client(region);
var dynamo = new AmazonDynamoDBClient(new AmazonDynamoDBConfig { RegionEndpoint = region });
var rawTableGate = new SemaphoreSlim(2);

// The connection string never leaves memory: fetched from SSM, never printed or written.
var connectionString = (await new AmazonSimpleSystemsManagementClient(region).GetParameterAsync(
    new GetParameterRequest { Name = connectionStringParam, WithDecryption = true })).Parameter.Value;
var db = new MongoClient(connectionString).GetDatabase(databaseName);
var receipts = db.GetCollection<BsonDocument>(Env("MONGO_RECEIPTS_COLLECTION_NAME", "receipts"));
var jobs = db.GetCollection<BsonDocument>(Env("MONGO_JOBS_COLLECTION_NAME", "jobs"));

var missingImage = Builders<BsonDocument>.Filter.Or(
    Builders<BsonDocument>.Filter.Exists("image", false),
    Builders<BsonDocument>.Filter.Type("image", BsonType.Null),
    Builders<BsonDocument>.Filter.Eq("image.thumbnail", BsonNull.Value)); // also matches a missing field

var candidates = await receipts
    .Find(missingImage)
    .Project(Builders<BsonDocument>.Projection.Include("user_id").Include("job_id"))
    .Limit(limit)
    .ToListAsync();

Console.WriteLine($"{(apply ? "APPLY" : "DRY RUN")}: {candidates.Count} receipts without an image link");

var existingThumbnails = new ConcurrentDictionary<string, Task<Dictionary<string, List<string>>>>();
var results = new ConcurrentBag<Result>();
var done = 0;

await Parallel.ForEachAsync(candidates, new ParallelOptions { MaxDegreeOfParallelism = 4 }, async (doc, ct) =>
{
    var result = await Process(doc, ct);
    results.Add(result);
    var n = Interlocked.Increment(ref done);
    if (n % 50 == 0) Console.WriteLine($"  {n}/{candidates.Count}");
});

WriteReport(reportPath, results);
Console.WriteLine();
foreach (var group in results.GroupBy(r => r.Outcome).OrderBy(g => g.Key))
{
    Console.WriteLine($"  {group.Key,-34} {group.Count(),5}");
}
Console.WriteLine($"\nPer-receipt report: {Path.GetFullPath(reportPath)}");
if (!apply) Console.WriteLine("Nothing was written. Re-run with --apply to make these changes.");
return;

async Task<Result> Process(BsonDocument doc, CancellationToken ct)
{
    var receiptId = doc["_id"].AsString;
    var userId = doc.GetValue("user_id", BsonNull.Value) is { IsString: true } u ? u.AsString : null;
    Result R(string outcome, string? jobId = null, string? path = null, string? thumbnail = null, string? detail = null) =>
        new(userId ?? "", receiptId, jobId ?? "", path ?? "", thumbnail ?? "", outcome, detail ?? "");

    if (userId is null) return R("skip: receipt has no user_id");

    try
    {
        var jobId = doc.GetValue("job_id", BsonNull.Value) is { IsString: true } j && j.AsString.Length > 0
            ? j.AsString
            : await JobIdFromRawTable(userId, receiptId, ct);
        if (jobId is null) return R("skip: no job (manual entry)");

        var job = await jobs.Find(Builders<BsonDocument>.Filter.Eq("_id", jobId)).FirstOrDefaultAsync(ct);
        var path = job?.GetValue("file_path", BsonNull.Value) is { IsString: true } p ? p.AsString : null;
        if (path is null) return R("skip: job has no file", jobId);
        if (!path.StartsWith(userId + "/", StringComparison.Ordinal))
            return R("skip: file belongs to another user", jobId, path);

        var original = await HeadOrNull(uploadsBucket, path, ct);
        if (original is null) return R("skip: original not in S3", jobId, path);

        var fileName = path[(path.LastIndexOf('/') + 1)..];
        var existing = (await ThumbnailsFor(userId, ct)).GetValueOrDefault(fileName) ?? new List<string>();
        if (existing.Count > 1) return R("skip: several thumbnails match", jobId, path, detail: string.Join(" ", existing));

        string thumbnailKey;
        string outcome;
        if (existing.Count == 1)
        {
            thumbnailKey = existing[0];
            outcome = "link existing thumbnail";
        }
        else
        {
            // Same layout the analyzer uses ({user}/{year}/{month}/{file}), dated by the original upload.
            var uploaded = original.LastModified.ToUniversalTime();
            thumbnailKey = $"{userId}/{uploaded.Year}/{uploaded.Month}/{fileName}";

            using var download = await s3.GetObjectAsync(uploadsBucket, path, ct);
            using var buffer = new MemoryStream();
            await download.ResponseStream.CopyToAsync(buffer, ct);
            var (jpeg, reason) = ThumbnailGenerator.BuildThumbnail(buffer.ToArray());
            if (jpeg is null) return R("skip: thumbnail failed", jobId, path, detail: reason);

            outcome = "create thumbnail + link";
            if (apply)
            {
                // Never overwrite: a key that exists by now was written by someone else.
                if (await HeadOrNull(thumbnailsBucket, thumbnailKey, ct) is not null)
                    return R("skip: thumbnail key already taken", jobId, path, thumbnailKey);

                await s3.PutObjectAsync(new PutObjectRequest
                {
                    BucketName = thumbnailsBucket,
                    Key = thumbnailKey,
                    InputStream = new MemoryStream(jpeg),
                    ContentType = "image/jpeg"
                }, ct);
            }
        }

        if (apply)
        {
            // Only receipts that still have no image link, and only the owner's.
            var filter = Builders<BsonDocument>.Filter.And(
                Builders<BsonDocument>.Filter.Eq("_id", receiptId),
                Builders<BsonDocument>.Filter.Eq("user_id", userId),
                missingImage);
            var update = Builders<BsonDocument>.Update.Set("image",
                new BsonDocument { ["path"] = path, ["thumbnail"] = thumbnailKey });
            var updated = await receipts.UpdateOneAsync(filter, update, cancellationToken: ct);
            if (updated.ModifiedCount != 1) return R("skip: receipt changed meanwhile", jobId, path, thumbnailKey);
        }

        return R(outcome, jobId, path, thumbnailKey);
    }
    catch (Exception e)
    {
        return R("error", detail: e.GetType().Name + ": " + e.Message.Split('\n')[0]);
    }
}

async Task<string?> JobIdFromRawTable(string userId, string receiptId, CancellationToken ct)
{
    var request = new GetItemRequest
    {
        TableName = rawTable,
        Key = new Dictionary<string, AttributeValue>
        {
            ["user_id"] = new() { S = userId },
            ["receipt_id"] = new() { S = receiptId }
        },
        ProjectionExpression = "job_id"
    };

    // The table has very little provisioned read capacity: a couple of calls at a time, and our own
    // patient backoff (the SDK's retry budget runs out long before the table recovers).
    await rawTableGate.WaitAsync(ct);
    try
    {
        for (var attempt = 1; ; attempt++)
        {
            try
            {
                var item = await dynamo.GetItemAsync(request, ct);
                return item.Item is { Count: > 0 } && item.Item.TryGetValue("job_id", out var v) && !string.IsNullOrEmpty(v.S) ? v.S : null;
            }
            catch (Exception e) when (attempt < 30 && (e is ProvisionedThroughputExceededException ||
                                                       e is AmazonClientException && e.Message.Contains("capacity")))
            {
                await Task.Delay(TimeSpan.FromMilliseconds(Math.Min(10_000, 250 * Math.Pow(2, Math.Min(attempt, 6)))), ct);
            }
        }
    }
    finally
    {
        rawTableGate.Release();
    }
}

async Task<GetObjectMetadataResponse?> HeadOrNull(string bucket, string key, CancellationToken ct)
{
    try
    {
        return await s3.GetObjectMetadataAsync(bucket, key, ct);
    }
    catch (AmazonS3Exception e) when (e.StatusCode == System.Net.HttpStatusCode.NotFound)
    {
        return null;
    }
}

// All thumbnails under a user's prefix, by file name (listed once per user).
Task<Dictionary<string, List<string>>> ThumbnailsFor(string userId, CancellationToken ct) =>
    existingThumbnails.GetOrAdd(userId, async _ =>
    {
        var byName = new Dictionary<string, List<string>>();
        var request = new ListObjectsV2Request { BucketName = thumbnailsBucket, Prefix = userId + "/" };
        ListObjectsV2Response page;
        do
        {
            page = await s3.ListObjectsV2Async(request, ct);
            foreach (var o in page.S3Objects ?? new List<S3Object>())
            {
                var name = o.Key[(o.Key.LastIndexOf('/') + 1)..];
                if (!byName.TryGetValue(name, out var keys)) byName[name] = keys = new List<string>();
                keys.Add(o.Key);
            }
            request.ContinuationToken = page.NextContinuationToken;
        } while (page.IsTruncated == true);
        return byName;
    });

static void WriteReport(string path, IEnumerable<Result> results)
{
    static string Csv(string s) => s.Contains(',') || s.Contains('"') ? $"\"{s.Replace("\"", "\"\"")}\"" : s;
    var lines = results
        .OrderBy(r => r.Outcome).ThenBy(r => r.ReceiptId)
        .Select(r => string.Join(",", new[] { r.UserId, r.ReceiptId, r.JobId, r.Path, r.Thumbnail, r.Outcome, r.Detail }.Select(Csv)));
    File.WriteAllLines(path, lines.Prepend("user_id,receipt_id,job_id,path,thumbnail,outcome,detail"));
}

static string Env(string name, string fallback) => Environment.GetEnvironmentVariable(name) is { Length: > 0 } v ? v : fallback;

string? ArgValue(string name)
{
    var i = Array.IndexOf(args, name);
    return i >= 0 && i + 1 < args.Length ? args[i + 1] : null;
}

record Result(string UserId, string ReceiptId, string JobId, string Path, string Thumbnail, string Outcome, string Detail);
