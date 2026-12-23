using System.Collections.Generic;
using System.Text.Json.Serialization;

namespace ReceiptQueries.Model;

// Shapes mirror app/web/ReceiptApp/Model/Receipt.cs exactly - these are the JSON contracts the
// SPA already deserializes into, previously produced by VTL in app/api/template.yaml.

public class ReceiptsResultDto
{
    [JsonPropertyName("receipts")]
    public IEnumerable<ReceiptSummaryDto> Receipts { get; set; } = new List<ReceiptSummaryDto>();
}

public class ReceiptSummaryDto
{
    [JsonPropertyName("id")]
    public string Id { get; set; }
    [JsonPropertyName("job_id")]
    public string JobId { get; set; }
    [JsonPropertyName("day")]
    public string Day { get; set; }
    [JsonPropertyName("shop")]
    public string Shop { get; set; }
    // Non-nullable: matches ReceiptApp.Model.ReceiptSummary.Total exactly, which is a non-nullable
    // decimal - a JSON null here throws client-side on deserialization (see ReceiptItemDto.VAT/Price).
    [JsonPropertyName("total")]
    public decimal Total { get; set; }
    [JsonPropertyName("tags")]
    public IEnumerable<string> Tags { get; set; } = new List<string>();
}

public class ReceiptDetailsResultDto
{
    [JsonPropertyName("receipt")]
    public ReceiptDetailsDto Receipt { get; set; }
}

public class ReceiptDetailsDto
{
    [JsonPropertyName("id")]
    public string Id { get; set; }
    // Fixes two pre-existing gaps in the VTL response this replaces: job_id and total_vat were
    // never included in the detail response at all (always null on the client).
    [JsonPropertyName("job_id")]
    public string JobId { get; set; }
    [JsonPropertyName("day")]
    public string Day { get; set; }
    [JsonPropertyName("shop")]
    public ShopDto Shop { get; set; }
    [JsonPropertyName("total")]
    public decimal? Total { get; set; }
    [JsonPropertyName("total_vat")]
    public decimal? TotalVAT { get; set; }
    [JsonPropertyName("items")]
    public IEnumerable<ReceiptItemDto> Items { get; set; } = new List<ReceiptItemDto>();
    [JsonPropertyName("tags")]
    public IEnumerable<string> Tags { get; set; } = new List<string>();
    [JsonPropertyName("notes")]
    public string Notes { get; set; }
}

public class ShopDto
{
    [JsonPropertyName("name")]
    public string Name { get; set; }
    [JsonPropertyName("owner")]
    public string Owner { get; set; }
    [JsonPropertyName("vat")]
    public string Vat { get; set; }
    // Fixes a pre-existing bug in the VTL response this replaces: it sent "phone_number", but
    // the client model (ReceiptApp.Model.Shop) expects "phone" - so the phone number never
    // actually displayed. The Mongo documents already normalize to "phone" (see
    // MongoReceiptsGateway/MongoWriter on the write side), this just passes it through correctly.
    [JsonPropertyName("phone")]
    public string Phone { get; set; }
    [JsonPropertyName("address")]
    public string Address { get; set; }
    [JsonPropertyName("city")]
    public string City { get; set; }
}

public class ReceiptItemDto
{
    [JsonPropertyName("name")]
    public string Name { get; set; }
    // Non-nullable: matches ReceiptApp.Model.ReceiptItem.VAT/Price exactly. Deserializing a JSON
    // null into a non-nullable decimal throws client-side (no server error) - this is exactly
    // what surfaced live: an item Textract couldn't read a price/vat for had a stored Mongo null,
    // which flowed straight through to a nullable DTO and broke the receipt detail page.
    [JsonPropertyName("vat")]
    public decimal VAT { get; set; }
    [JsonPropertyName("price")]
    public decimal Price { get; set; }
}

// Price tracker (GET /items/search, GET /items/prices).

public class ItemSearchResultDto
{
    [JsonPropertyName("spellings")]
    public IEnumerable<ItemSpellingDto> Spellings { get; set; } = new List<ItemSpellingDto>();
}

public class ItemSpellingDto
{
    [JsonPropertyName("key")]
    public string Key { get; set; }
    [JsonPropertyName("count")]
    public int Count { get; set; }
    [JsonPropertyName("min_unit_price")]
    public decimal MinUnitPrice { get; set; }
    [JsonPropertyName("max_unit_price")]
    public decimal MaxUnitPrice { get; set; }
    [JsonPropertyName("last_day")]
    public string LastDay { get; set; }
}

public class ItemPricesResultDto
{
    [JsonPropertyName("lines")]
    public IEnumerable<ItemPriceLineDto> Lines { get; set; } = new List<ItemPriceLineDto>();
}

public class ItemPriceLineDto
{
    [JsonPropertyName("receipt_id")]
    public string ReceiptId { get; set; }
    [JsonPropertyName("day")]
    public string Day { get; set; }
    [JsonPropertyName("shop")]
    public string Shop { get; set; }
    [JsonPropertyName("raw_name")]
    public string RawName { get; set; }
    [JsonPropertyName("key")]
    public string Key { get; set; }
    [JsonPropertyName("quantity")]
    public int Quantity { get; set; }
    [JsonPropertyName("unit_price")]
    public decimal UnitPrice { get; set; }
    [JsonPropertyName("line_price")]
    public decimal LinePrice { get; set; }
    [JsonPropertyName("ambiguous")]
    public bool Ambiguous { get; set; }
}

public class JobsResultDto
{
    [JsonPropertyName("jobs")]
    public IEnumerable<JobDto> Jobs { get; set; } = new List<JobDto>();
}

public class JobDto
{
    [JsonPropertyName("job_id")]
    public string JobId { get; set; }
    [JsonPropertyName("status")]
    public string Status { get; set; }
    [JsonPropertyName("submission_time")]
    public string SubmissionTime { get; set; }
    [JsonPropertyName("completed_time")]
    public string CompletedTime { get; set; }
    [JsonPropertyName("file_path")]
    public string FilePath { get; set; }
}
