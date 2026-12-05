using System.Net;
using System.Text.Json;

using Amazon.ApiGatewayManagementApi;
using Amazon.ApiGatewayManagementApi.Model;
using Amazon.Lambda.SNSEvents;
using Amazon.Lambda.TestUtilities;
using Moq;
using Xunit;

namespace notifier.Tests;

public class FunctionTest
{
    private readonly Mock<IAmazonApiGatewayManagementApi> _apiGW = new();
    private readonly Mock<IConnectionStore> _connections = new();
    private readonly List<(string ConnectionId, string Body)> _posted = new();
    private readonly TestLambdaLogger _logger = new();

    public FunctionTest()
    {
        _apiGW
            .Setup(c => c.PostToConnectionAsync(It.IsAny<PostToConnectionRequest>(), It.IsAny<CancellationToken>()))
            .Callback<PostToConnectionRequest, CancellationToken>((r, _) =>
                _posted.Add((r.ConnectionId, new StreamReader(r.Data).ReadToEnd())))
            .ReturnsAsync(new PostToConnectionResponse { HttpStatusCode = HttpStatusCode.OK });
    }

    private Task Invoke(params string[] messages) =>
        new Function(_apiGW.Object, _connections.Object).FunctionHandler(
            new SNSEvent
            {
                Records = messages
                    .Select(m => new SNSEvent.SNSRecord { Sns = new SNSEvent.SNSMessage { Message = m } })
                    .ToList()
            },
            new TestLambdaContext { Logger = _logger });

    private void UserHasConnections(string userId, params string[] connectionIds) =>
        _connections
            .Setup(s => s.GetConnectionIdsForUserAsync(userId))
            .ReturnsAsync(connectionIds);

    [Fact]
    public async Task Pushes_The_Message_To_Every_Open_Connection_Of_The_User()
    {
        UserHasConnections("user-1", "conn-a", "conn-b");

        await Invoke("{\"userId\":\"user-1\",\"receiptId\":\"r-1\"}");

        Assert.Equal(new[] { "conn-a", "conn-b" }, _posted.Select(p => p.ConnectionId));
        foreach (var (_, body) in _posted)
        {
            var sent = JsonSerializer.Deserialize<Function.NotificationMessage>(body)!;
            Assert.Equal("user-1", sent.userId);
            Assert.Equal("r-1", sent.receiptId);
        }
    }

    [Fact]
    public async Task A_Gone_Connection_Does_Not_Stop_The_Others()
    {
        UserHasConnections("user-1", "gone", "alive");
        _apiGW
            .Setup(c => c.PostToConnectionAsync(
                It.Is<PostToConnectionRequest>(r => r.ConnectionId == "gone"), It.IsAny<CancellationToken>()))
            .ThrowsAsync(new GoneException("gone"));

        await Invoke("{\"userId\":\"user-1\",\"receiptId\":\"r-1\"}");

        Assert.Equal(new[] { "alive" }, _posted.Select(p => p.ConnectionId));
    }

    [Fact]
    public async Task Posts_Nothing_When_The_User_Has_No_Open_Connections()
    {
        UserHasConnections("user-1");

        await Invoke("{\"userId\":\"user-1\",\"receiptId\":\"r-1\"}");

        Assert.Empty(_posted);
    }

    [Theory]
    [InlineData("{\"userId\":\"\",\"receiptId\":\"r-1\"}")]
    [InlineData("{\"receiptId\":\"r-1\"}")]
    [InlineData("null")]
    [InlineData("not json")]
    public async Task Skips_Messages_Without_A_Usable_UserId(string message)
    {
        await Invoke(message);

        _connections.Verify(s => s.GetConnectionIdsForUserAsync(It.IsAny<string>()), Times.Never);
        Assert.Empty(_posted);
    }

    [Fact]
    public async Task A_Bad_Record_Does_Not_Block_The_Rest_Of_The_Batch()
    {
        UserHasConnections("user-2", "conn-c");

        await Invoke("not json", "{\"userId\":\"user-2\",\"receiptId\":\"r-2\"}");

        Assert.Equal(new[] { "conn-c" }, _posted.Select(p => p.ConnectionId));
    }
}
