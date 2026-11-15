using System.Collections.Generic;

using MongoDB.Bson.Serialization.Attributes;

namespace ReceiptQueries.Model;

// Matches what MongoReceiptsGateway (backend/Commands) and MongoWriter (backend/Analyzer) write
// into the "receipts" collection, and what the one-time backfill script copied from DynamoDB.

// Only the analyzer (backend/Analyzer) writes an "image" field - deliberately not mapped here,
// the read API has no use for it. [BsonIgnoreExtraElements] so the strict driver doesn't throw
// on it (or on any other field a write path adds later that this read side doesn't need).
[BsonIgnoreExtraElements]
public class ReceiptDocument
{
    [BsonId]
    public string Id { get; set; }
    [BsonElement("user_id")]
    public string UserId { get; set; }
    [BsonElement("job_id")]
    public string JobId { get; set; }
    [BsonElement("day")]
    public string Day { get; set; }
    [BsonElement("shop")]
    public ShopDocument Shop { get; set; }
    [BsonElement("items")]
    public List<ReceiptItemDocument> Items { get; set; }
    [BsonElement("total")]
    public decimal? Total { get; set; }
    [BsonElement("total_vat")]
    public decimal? TotalVAT { get; set; }
    [BsonElement("tags")]
    public List<string> Tags { get; set; }
    [BsonElement("notes")]
    public string Notes { get; set; }
}

[BsonIgnoreExtraElements]
public class ShopDocument
{
    [BsonElement("name")]
    public string Name { get; set; }
    [BsonElement("owner")]
    public string Owner { get; set; }
    [BsonElement("vat")]
    public string Vat { get; set; }
    [BsonElement("phone")]
    public string Phone { get; set; }
    [BsonElement("address")]
    public string Address { get; set; }
    [BsonElement("city")]
    public string City { get; set; }
}

[BsonIgnoreExtraElements]
public class ReceiptItemDocument
{
    [BsonElement("name")]
    public string Name { get; set; }
    [BsonElement("vat")]
    public decimal? VAT { get; set; }
    [BsonElement("price")]
    public decimal? Price { get; set; }
}

[BsonIgnoreExtraElements]
public class JobDocument
{
    [BsonId]
    public string Id { get; set; }
    [BsonElement("user_id")]
    public string UserId { get; set; }
    [BsonElement("file_path")]
    public string FilePath { get; set; }
    [BsonElement("job_status")]
    public string JobStatus { get; set; }
    [BsonElement("submission_time")]
    public string SubmissionTime { get; set; }
    [BsonElement("completed_time")]
    public string CompletedTime { get; set; }
}
