using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Text.Json;
using System.Threading.Tasks;

using Xunit;
using Amazon.Lambda.APIGatewayEvents;
using Amazon.Lambda.TestUtilities;

using ReceiptQueries;
using ReceiptQueries.Handlers;
using ReceiptQueries.Model;

namespace ReceiptQueries.Tests;

public class FunctionTest
{
    private readonly FakeReceiptsReader _reader = new();
    private readonly Functions _functions;

    public FunctionTest()
    {
        _functions = new Functions(_reader);
    }

    private static APIGatewayProxyRequest AuthorizedRequest(string userId = "user_sub") => new()
    {
        RequestContext = new APIGatewayProxyRequest.ProxyRequestContext
        {
            Authorizer = new APIGatewayCustomAuthorizerContext
            {
                Claims = new Dictionary<string, string> { { "sub", userId } }
            }
        }
    };

    [Fact]
    public async Task GetReceipts_WithNoAuthorizer_ReturnsMethodNotAllowed()
    {
        var response = await _functions.GetReceipts(new APIGatewayProxyRequest(), new TestLambdaContext());

        Assert.Equal((int)HttpStatusCode.MethodNotAllowed, response.StatusCode);
    }

    [Fact]
    public async Task GetReceipts_WithMissingFromOrTo_ReturnsBadRequest()
    {
        var request = AuthorizedRequest();

        var response = await _functions.GetReceipts(request, new TestLambdaContext());

        Assert.Equal((int)HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task GetReceipts_WithValidRequest_ReturnsMappedSummaries()
    {
        var request = AuthorizedRequest("user_sub");
        request.QueryStringParameters = new Dictionary<string, string> { { "from", "2026-01-01" }, { "to", "2026-02-01" } };

        _reader.Receipts.Add(new ReceiptDocument
        {
            Id = "r1",
            UserId = "user_sub",
            JobId = "j1",
            Day = "2026-01-15",
            Shop = new ShopDocument { Name = "Test Shop" },
            Total = 12.34M,
            Tags = new List<string> { "bar" }
        });

        var response = await _functions.GetReceipts(request, new TestLambdaContext());

        Assert.Equal((int)HttpStatusCode.OK, response.StatusCode);
        Assert.Contains("\"id\":\"r1\"", response.Body);
        Assert.Contains("\"shop\":\"Test Shop\"", response.Body);
        Assert.Contains("\"job_id\":\"j1\"", response.Body);
        Assert.Equal("user_sub", _reader.LastReceiptsQueryUserId);
    }

    [Fact]
    public async Task GetReceipt_WithoutReceiptId_ReturnsMethodNotAllowed()
    {
        var response = await _functions.GetReceipt(AuthorizedRequest(), new TestLambdaContext());

        Assert.Equal((int)HttpStatusCode.MethodNotAllowed, response.StatusCode);
    }

    [Fact]
    public async Task GetReceipt_WhenNotFound_ReturnsNotFound()
    {
        var request = AuthorizedRequest();
        request.PathParameters = new Dictionary<string, string> { { "receiptid", "missing" } };

        var response = await _functions.GetReceipt(request, new TestLambdaContext());

        Assert.Equal((int)HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task GetReceipt_WhenFound_ReturnsFullDetailsIncludingJobIdAndTotalVatAndPhone()
    {
        // Regression test: the VTL response this replaces never included job_id/total_vat at
        // all, and sent the shop phone under "phone_number" instead of "phone" - so none of
        // these three ever reached the client. All three must be present now.
        var request = AuthorizedRequest("user_sub");
        request.PathParameters = new Dictionary<string, string> { { "receiptid", "r1" } };

        _reader.ReceiptsById["r1"] = new ReceiptDocument
        {
            Id = "r1",
            UserId = "user_sub",
            JobId = "j1",
            Day = "2026-01-15",
            Notes = "some notes",
            Tags = new List<string> { "bar" },
            Shop = new ShopDocument { Name = "Test Shop", Phone = "555-1234" },
            Items = new List<ReceiptItemDocument> { new() { Name = "Item 1", VAT = 0.1M, Price = 5M } },
            Total = 5M,
            TotalVAT = 0.1M
        };

        var response = await _functions.GetReceipt(request, new TestLambdaContext());

        Assert.Equal((int)HttpStatusCode.OK, response.StatusCode);
        Assert.Contains("\"job_id\":\"j1\"", response.Body);
        Assert.Contains("\"total_vat\":0.1", response.Body);
        Assert.Contains("\"phone\":\"555-1234\"", response.Body);
    }

    [Fact]
    public async Task GetReceipt_WithNullItemVatOrPrice_DefaultsToZeroRatherThanNull()
    {
        // Regression test: a stored Mongo null for an item's vat/price (Textract couldn't read
        // it) must never reach the client as JSON null - ReceiptApp.Model.ReceiptItem.VAT/Price
        // are non-nullable decimal, and deserializing null into them throws client-side with no
        // server-visible error. Surfaced live by a real receipt upload.
        var request = AuthorizedRequest("user_sub");
        request.PathParameters = new Dictionary<string, string> { { "receiptid", "r1" } };

        _reader.ReceiptsById["r1"] = new ReceiptDocument
        {
            Id = "r1",
            UserId = "user_sub",
            Items = new List<ReceiptItemDocument> { new() { Name = "unreadable item", VAT = null, Price = null } }
        };

        var response = await _functions.GetReceipt(request, new TestLambdaContext());

        Assert.Equal((int)HttpStatusCode.OK, response.StatusCode);
        Assert.Contains("\"vat\":0", response.Body);
        Assert.Contains("\"price\":0", response.Body);
        Assert.DoesNotContain("\"vat\":null", response.Body);
        Assert.DoesNotContain("\"price\":null", response.Body);
    }

    [Fact]
    public async Task GetReceipts_WithNullTotal_DefaultsToZeroRatherThanNull()
    {
        var request = AuthorizedRequest("user_sub");
        request.QueryStringParameters = new Dictionary<string, string> { { "from", "2026-01-01" }, { "to", "2026-02-01" } };

        _reader.Receipts.Add(new ReceiptDocument { Id = "r1", UserId = "user_sub", Total = null });

        var response = await _functions.GetReceipts(request, new TestLambdaContext());

        Assert.Equal((int)HttpStatusCode.OK, response.StatusCode);
        Assert.Contains("\"total\":0", response.Body);
        Assert.DoesNotContain("\"total\":null", response.Body);
    }

    [Fact]
    public async Task DeleteReceipt_WithValidRequest_CallsReaderWithUserIdAndReceiptId()
    {
        var request = AuthorizedRequest("user_sub");
        request.PathParameters = new Dictionary<string, string> { { "receiptid", "r1" } };

        var response = await _functions.DeleteReceipt(request, new TestLambdaContext());

        Assert.Equal((int)HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(("user_sub", "r1"), _reader.LastDeleteCall);
    }

    [Fact]
    public async Task GetJobs_WithValidRequest_ReturnsMappedJobs()
    {
        var request = AuthorizedRequest("user_sub");
        _reader.Jobs.Add(new JobDocument
        {
            Id = "j1",
            UserId = "user_sub",
            FilePath = "user_sub/file.jpeg",
            JobStatus = "SUCCEEDED",
            SubmissionTime = "2026-01-01T00:00:00Z",
            CompletedTime = "2026-01-01T00:01:00Z"
        });

        var response = await _functions.GetJobs(request, new TestLambdaContext());

        Assert.Equal((int)HttpStatusCode.OK, response.StatusCode);
        Assert.Contains("\"job_id\":\"j1\"", response.Body);
        Assert.Contains("\"status\":\"SUCCEEDED\"", response.Body);
    }

    // --- Price tracker -------------------------------------------------------------------

    private static ReceiptDocument ReceiptWithItems(string id, string day, string shop, params (string Name, decimal? Price)[] items) => new()
    {
        Id = id,
        UserId = "user_sub",
        Day = day,
        Shop = new ShopDocument { Name = shop },
        Items = items.Select(i => new ReceiptItemDocument { Name = i.Name, Price = i.Price }).ToList()
    };

    private void SeedCoffeeReceipts()
    {
        _reader.Receipts.Add(ReceiptWithItems("r1", "2024-03-01", "Bar Uno", ("CAFFE'", 1.20m), ("CORNETTO", 1.10m)));
        _reader.Receipts.Add(ReceiptWithItems("r2", "2024-07-01", "Bar Uno", ("2 X CAFFÈ", 2.60m)));
        _reader.Receipts.Add(ReceiptWithItems("r3", "2024-05-01", "Bar Due", ("Caffe Orzo 10%", 1.50m)));
        _reader.Receipts.Add(ReceiptWithItems("r4", "2025-01-01", "Bar Uno", ("CAFFE 1.40", 5.60m), (null, 3m)));
        _reader.Receipts.Add(new ReceiptDocument
        {
            Id = "other-user", UserId = "someone_else", Day = "2024-01-01",
            Items = new() { new ReceiptItemDocument { Name = "CAFFE", Price = 9m } }
        });
    }

    private static APIGatewayProxyRequest SearchRequest(string q)
    {
        var request = AuthorizedRequest();
        request.QueryStringParameters = new Dictionary<string, string> { { "q", q } };
        return request;
    }

    private static APIGatewayProxyRequest PricesRequest(params string[] keys)
    {
        var request = AuthorizedRequest();
        request.QueryStringParameters = new Dictionary<string, string> { { "key", keys.LastOrDefault() } };
        request.MultiValueQueryStringParameters = new Dictionary<string, IList<string>> { { "key", keys.ToList() } };
        return request;
    }

    [Fact]
    public async Task SearchItems_WithNoAuthorizer_ReturnsMethodNotAllowed()
    {
        var response = await _functions.SearchItems(new APIGatewayProxyRequest(), new TestLambdaContext());

        Assert.Equal((int)HttpStatusCode.MethodNotAllowed, response.StatusCode);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData(" c ")]
    [InlineData("'*")]
    public async Task SearchItems_WithTooShortTerm_ReturnsBadRequest(string q)
    {
        var response = await _functions.SearchItems(SearchRequest(q), new TestLambdaContext());

        Assert.Equal((int)HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task SearchItems_GroupsTheUsersSpellingsMostFrequentFirst()
    {
        SeedCoffeeReceipts();

        var response = await _functions.SearchItems(SearchRequest("caffè"), new TestLambdaContext());

        Assert.Equal((int)HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("user_sub", _reader.LastItemsQueryUserId);
        var spellings = JsonDocument.Parse(response.Body).RootElement.GetProperty("spellings").EnumerateArray().ToList();
        Assert.Equal(new[] { "CAFFE", "CAFFE ORZO" }, spellings.Select(s => s.GetProperty("key").GetString()));

        var caffe = spellings[0];
        Assert.Equal(3, caffe.GetProperty("count").GetInt32());
        Assert.Equal(1.20m, caffe.GetProperty("min_unit_price").GetDecimal());
        Assert.Equal(1.40m, caffe.GetProperty("max_unit_price").GetDecimal());
        Assert.Equal("2025-01-01", caffe.GetProperty("last_day").GetString());
    }

    [Fact]
    public async Task GetItemPrices_WithNoAuthorizer_ReturnsMethodNotAllowed()
    {
        var response = await _functions.GetItemPrices(new APIGatewayProxyRequest(), new TestLambdaContext());

        Assert.Equal((int)HttpStatusCode.MethodNotAllowed, response.StatusCode);
    }

    [Fact]
    public async Task GetItemPrices_WithNoKeys_ReturnsBadRequest()
    {
        var response = await _functions.GetItemPrices(AuthorizedRequest(), new TestLambdaContext());

        Assert.Equal((int)HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task GetItemPrices_ReturnsTheMatchingLinesOldestFirst()
    {
        SeedCoffeeReceipts();

        var response = await _functions.GetItemPrices(PricesRequest("CAFFE"), new TestLambdaContext());

        Assert.Equal((int)HttpStatusCode.OK, response.StatusCode);
        var lines = JsonDocument.Parse(response.Body).RootElement.GetProperty("lines").EnumerateArray().ToList();
        Assert.Equal(new[] { "r1", "r2", "r4" }, lines.Select(l => l.GetProperty("receipt_id").GetString()));
        Assert.Equal(new[] { 1.20m, 1.30m, 1.40m }, lines.Select(l => l.GetProperty("unit_price").GetDecimal()));
        Assert.Equal(new[] { 1, 2, 4 }, lines.Select(l => l.GetProperty("quantity").GetInt32()));

        var last = lines[2];
        Assert.Equal("Bar Uno", last.GetProperty("shop").GetString());
        Assert.Equal("CAFFE 1.40", last.GetProperty("raw_name").GetString());
        Assert.Equal(5.60m, last.GetProperty("line_price").GetDecimal());
        Assert.False(last.GetProperty("ambiguous").GetBoolean());
    }

    [Fact]
    public async Task GetItemPrices_AcceptsSeveralKeysIncludingCommas()
    {
        SeedCoffeeReceipts();
        _reader.Receipts.Add(ReceiptWithItems("r5", "2024-02-01", "Coop", ("ACQUA 1,5L", 0.50m)));

        var response = await _functions.GetItemPrices(PricesRequest("CAFFE ORZO", "ACQUA 1,5L"), new TestLambdaContext());

        var lines = JsonDocument.Parse(response.Body).RootElement.GetProperty("lines").EnumerateArray().ToList();
        Assert.Equal(new[] { "r5", "r3" }, lines.Select(l => l.GetProperty("receipt_id").GetString()));
    }

    private class FakeReceiptsReader : IReceiptsReader
    {
        public List<ReceiptDocument> Receipts { get; } = new();
        public Dictionary<string, ReceiptDocument> ReceiptsById { get; } = new();
        public List<JobDocument> Jobs { get; } = new();
        public string LastReceiptsQueryUserId { get; private set; }
        public (string UserId, string ReceiptId) LastDeleteCall { get; private set; }

        public Task<IEnumerable<ReceiptDocument>> GetReceiptsAsync(string userId, string dayFrom, string dayExclusiveUpperBound)
        {
            LastReceiptsQueryUserId = userId;
            return Task.FromResult(Receipts.Where(r => r.UserId == userId).AsEnumerable());
        }

        public Task<ReceiptDocument> GetReceiptAsync(string userId, string receiptId) =>
            Task.FromResult(ReceiptsById.TryGetValue(receiptId, out var r) && r.UserId == userId ? r : null);

        public Task<bool> DeleteReceiptAsync(string userId, string receiptId)
        {
            LastDeleteCall = (userId, receiptId);
            return Task.FromResult(true);
        }

        public Task<IEnumerable<JobDocument>> GetJobsAsync(string userId) =>
            Task.FromResult(Jobs.Where(j => j.UserId == userId).AsEnumerable());

        public string LastItemsQueryUserId { get; private set; }

        public Task<IEnumerable<ReceiptDocument>> GetReceiptsWithItemsAsync(string userId)
        {
            LastItemsQueryUserId = userId;
            return Task.FromResult(Receipts.Where(r => r.UserId == userId).AsEnumerable());
        }
    }
}
