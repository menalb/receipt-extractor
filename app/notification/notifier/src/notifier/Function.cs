using Amazon.Lambda.Core;
using Amazon.Lambda.SNSEvents;

using Amazon.ApiGatewayManagementApi;
using Amazon.ApiGatewayManagementApi.Model;

using Amazon.SimpleSystemsManagement;

// Assembly attribute to enable the Lambda function's JSON input to be converted into a .NET class.
[assembly: LambdaSerializer(typeof(Amazon.Lambda.Serialization.SystemTextJson.DefaultLambdaJsonSerializer))]

namespace notifier;

/// <summary>
/// Subscribed to the analyzer's SNS topic: pushes each "receipt processed" message to every
/// WebSocket connection the receipt's owner currently has open.
/// </summary>
public class Function
{
    private readonly IAmazonApiGatewayManagementApi _apiGWClient;
    private readonly IConnectionStore _connectionStore;

    /// <summary>
    /// Used by Lambda. Settings come from environment variables set by the SAM template; the
    /// Mongo connection string itself is read from SSM Parameter Store, never from config.
    /// </summary>
    public Function()
    {
        var region = RequiredEnv("AWS_REGION");

        _apiGWClient = new AmazonApiGatewayManagementApiClient(new AmazonApiGatewayManagementApiConfig
        {
            AuthenticationRegion = region,
            RegionEndpoint = Amazon.RegionEndpoint.GetBySystemName(region),
            ServiceURL = RequiredEnv("NOTIFICATION_API_URL")
        });

        _connectionStore = new MongoConnectionStore(
            new AmazonSimpleSystemsManagementClient(),
            RequiredEnv("MONGO_CONNECTION_STRING_PARAM"),
            RequiredEnv("MONGO_DATABASE_NAME"),
            RequiredEnv("MONGO_COLLECTION_NAME"));
    }

    public Function(IAmazonApiGatewayManagementApi apiGWClient, IConnectionStore connectionStore)
    {
        _apiGWClient = apiGWClient;
        _connectionStore = connectionStore;
    }

    public async Task FunctionHandler(SNSEvent evnt, ILambdaContext context)
    {
        foreach (var record in evnt.Records)
        {
            await ProcessRecordAsync(record, context);
        }
    }

    private async Task ProcessRecordAsync(SNSEvent.SNSRecord record, ILambdaContext context)
    {
        context.Logger.LogInformation($"Processing record {record.Sns.Message}");

        NotificationMessage? message;
        try
        {
            message = System.Text.Json.JsonSerializer.Deserialize<NotificationMessage>(record.Sns.Message);
        }
        catch (System.Text.Json.JsonException e)
        {
            // A malformed message will never succeed, so don't fail the batch and make SNS retry it.
            context.Logger.LogError($"Skipping malformed message: {e.Message}");
            return;
        }

        if (message is null || string.IsNullOrEmpty(message.userId))
        {
            context.Logger.LogWarning("Skipping message without a userId");
            return;
        }

        var connections = await _connectionStore.GetConnectionIdsForUserAsync(message.userId);

        foreach (var connectionId in connections)
        {
            try
            {
                var response = await _apiGWClient.PostToConnectionAsync(new PostToConnectionRequest
                {
                    ConnectionId = connectionId,
                    Data = BuildNotificationMessage(message)
                });

                context.Logger.LogInformation($"connection: {connectionId} : {response.HttpStatusCode}");
            }
            catch (GoneException e)
            {
                context.Logger.LogWarning($"connection: {connectionId} is gone {e.StatusCode}");
            }
            catch (Exception e)
            {
                context.Logger.LogError(e.Message);
            }
        }
    }

    private static MemoryStream BuildNotificationMessage(NotificationMessage message) =>
        new(System.Text.Encoding.UTF8.GetBytes(System.Text.Json.JsonSerializer.Serialize(message)));

    private static string RequiredEnv(string name) =>
        Environment.GetEnvironmentVariable(name) ?? throw new ArgumentNullException(name);

    public class NotificationMessage
    {
        public string userId { get; set; } = "";
        public string receiptId { get; set; } = "";
    }
}
