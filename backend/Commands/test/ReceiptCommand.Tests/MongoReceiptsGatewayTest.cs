using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using MongoDB.Bson;
using MongoDB.Bson.Serialization;
using MongoDB.Bson.Serialization.Serializers;
using MongoDB.Driver;
using ReceiptCommand.Model;
using ReceiptCommands.Handlers;
using Xunit;

namespace ReceiptCommand.Tests;

public class MongoReceiptsGatewayTest
{
    private static readonly RenderArgs<BsonDocument> Args =
        new(BsonDocumentSerializer.Instance, BsonSerializer.SerializerRegistry);

    private static SaveReceiptDetails Receipt() => new()
    {
        Id = "r-1",
        UserId = "user-1",
        JobId = "job-from-client",
        Day = "2026-12-05",
        Total = 12.5m,
        TotalVAT = 1.1m,
        Shop = new UpdateShop { Name = "Shop" },
        Items = new List<UpdateReceiptItem> { new() { Name = "Bread", Price = 2.5m, VAT = 4m } },
        Tags = new List<string> { "food" },
        Notes = "edited"
    };

    [Fact]
    public void An_Edit_Only_Sets_The_User_Editable_Fields()
    {
        var update = MongoReceiptsGateway.ToEditableFieldsUpdate(Receipt()).Render(Args).AsBsonDocument;

        Assert.Equal(new[] { "$set" }, update.Names);
        Assert.Equal(
            new[] { "day", "items", "notes", "shop", "tags", "total", "total_vat" },
            update["$set"].AsBsonDocument.Names.OrderBy(n => n));
    }

    [Theory]
    [InlineData("image")]
    [InlineData("job_id")]
    [InlineData("user_id")]
    [InlineData("_id")]
    public void An_Edit_Never_Touches_System_Fields(string field)
    {
        var update = MongoReceiptsGateway.ToEditableFieldsUpdate(Receipt()).Render(Args).AsBsonDocument;

        Assert.False(update["$set"].AsBsonDocument.Contains(field));
    }

    [Fact]
    public void An_Edit_Only_Matches_The_Owners_Receipt()
    {
        var filter = MongoReceiptsGateway.UpdateFilter(Receipt()).Render(Args);

        Assert.Equal(new BsonDocument { { "_id", "r-1" }, { "user_id", "user-1" } }, filter);
    }

    [Fact]
    public void A_New_Receipt_Is_Stored_In_Full()
    {
        var document = MongoReceiptsGateway.ToBsonDocument(Receipt());

        Assert.Equal("r-1", document["_id"].AsString);
        Assert.Equal("user-1", document["user_id"].AsString);
        Assert.Equal("job-from-client", document["job_id"].AsString);
        Assert.Equal("Bread", document["items"][0]["name"].AsString);
    }
}

public class UpdateReceiptCommandHandlerTest
{
    private class FakeGateway : ISaveReceiptsGateway
    {
        public bool Exists { get; set; }
        public SaveReceiptDetails Updated { get; private set; }
        public Task RegisterAsync(SaveReceiptDetails receiptDetails) => Task.CompletedTask;
        public Task<bool> UpdateAsync(SaveReceiptDetails receiptDetails)
        {
            Updated = receiptDetails;
            return Task.FromResult(Exists);
        }
    }

    [Fact]
    public async Task Updates_Are_Scoped_To_The_Caller_And_Report_A_Missing_Receipt()
    {
        var gateway = new FakeGateway { Exists = false };
        var handler = new UpdateReceiptCommandHandler(gateway);

        var result = await handler.Handle("caller", new UpdateReceiptCommand("r-1", new ReceiptDetails { Day = "2026-12-05" }));

        Assert.Null(result);
        Assert.Equal("caller", gateway.Updated.UserId);
        Assert.Equal("r-1", gateway.Updated.Id);
    }

    [Fact]
    public async Task An_Existing_Receipt_Returns_Its_Id()
    {
        var handler = new UpdateReceiptCommandHandler(new FakeGateway { Exists = true });

        var result = await handler.Handle("caller", new UpdateReceiptCommand("r-1", new ReceiptDetails()));

        Assert.Equal(new ReceiptId("r-1"), result);
    }
}
