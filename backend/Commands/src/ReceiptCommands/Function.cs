using System.Threading.Tasks;

using Amazon.Lambda.Core;
using Amazon.Lambda.APIGatewayEvents;
using Amazon.SimpleSystemsManagement;
using ReceiptCommand.Model;
using ReceiptCommands.Handlers;
using Microsoft.Extensions.DependencyInjection;
using ReceiptCommands.HttpUtils;

// Assembly attribute to enable the Lambda function's JSON input to be converted into a .NET class.
[assembly: LambdaSerializer(typeof(Amazon.Lambda.Serialization.SystemTextJson.DefaultLambdaJsonSerializer))]

namespace ReceiptCommands;

public class Functions
{
    private readonly ServiceProvider _serviceProvider;

    /// <summary>
    /// Default constructor that Lambda will invoke.
    /// </summary>
    public Functions()
    {
        _serviceProvider = ConfigureServices();
    }

    public Functions(ServiceProvider serviceProvider)
    {
        _serviceProvider = serviceProvider;
    }

    /// <summary>
    /// A Lambda function to respond to HTTP Get methods from API Gateway
    /// </summary>
    /// <param name="request"></param>
    /// <returns>The API Gateway response.</returns>
    public async Task<APIGatewayProxyResponse> Put(APIGatewayProxyRequest request, ILambdaContext context)
    {
        context.Logger.LogLine($"{nameof(Put)} Request\n");

        if (!IsAuthorized(request))
        {
            return ApiGatewayResponse.MethodNotAllowed();
        }

        (bool isValid, ParsedPutRequest parsed) = ParsePutRequest(request);

        if (!isValid)
        {
            return ApiGatewayResponse.BadRequest();
        }

        using (var scope = _serviceProvider.CreateScope())
        {
            var updateCommandHandler = scope
                .ServiceProvider
                .GetRequiredService<ICommandHandler<UpdateReceiptCommand, ReceiptId>>();
            var updated = await updateCommandHandler.Handle(parsed.UserId, parsed.Command);
            if (updated is null)
            {
                return ApiGatewayResponse.NotFound();
            }
        }
        return ApiGatewayResponse.OK();
    }

    /// <summary>
    /// A Lambda function to respond to HTTP Get methods from API Gateway
    /// </summary>
    /// <param name="request"></param>
    /// <returns>The API Gateway response.</returns>
    public async Task<APIGatewayProxyResponse> Post(APIGatewayProxyRequest request, ILambdaContext context)
    {
        context.Logger.LogLine($"{nameof(Post)} Request\n");

        if (!IsAuthorized(request))
        {
            return ApiGatewayResponse.MethodNotAllowed();
        }

        (bool isValid, ParsedPostRequest parsed) = ParsePostRequest(request);

        context.Logger.LogLine("is valid: " + isValid);

        if (!isValid)
        {
            return ApiGatewayResponse.BadRequest();
        }

        using (var scope = _serviceProvider.CreateScope())
        {
            var registerCommandHandler = scope
                .ServiceProvider
                .GetRequiredService<ICommandHandler<RegisterReceiptCommand, ReceiptId>>();

            var id = await registerCommandHandler.Handle(parsed.UserId, parsed.Command);

            context.Logger.LogLine("id: " + id);
        }

        return ApiGatewayResponse.OK();
    }

    private static bool IsAuthorized(APIGatewayProxyRequest request) =>
        !string.IsNullOrEmpty(GetUserId(request));

    private static string GetUserId(APIGatewayProxyRequest request) =>
        request?.RequestContext?.Authorizer?.Claims is { } claims &&
        claims.TryGetValue("sub", out var sub)
            ? sub
            : null;

    /// <summary>
    /// Deserializes the request body, treating malformed JSON (or a literal <c>null</c>)
    /// as a client error rather than letting the exception surface as a 500.
    /// </summary>
    private static ReceiptDetails DeserializeReceipt(string body)
    {
        if (string.IsNullOrEmpty(body))
        {
            return null;
        }

        try
        {
            return System.Text.Json.JsonSerializer.Deserialize<ReceiptDetails>(body);
        }
        catch (System.Text.Json.JsonException)
        {
            return null;
        }
    }

    private static (bool isValid, ParsedPutRequest parsed) ParsePutRequest(APIGatewayProxyRequest request)
    {
        var userId = GetUserId(request);

        if (request.PathParameters is null ||
            !request.PathParameters.TryGetValue("receiptid", out var receiptId) ||
            string.IsNullOrEmpty(receiptId))
        {
            return (false, null);
        }

        var receipt = DeserializeReceipt(request.Body);

        if (string.IsNullOrEmpty(userId) || receipt is null)
        {
            return (false, null);
        }

        return (true, new ParsedPutRequest(userId, new UpdateReceiptCommand(receiptId, receipt)));
    }

    private static (bool isValid, ParsedPostRequest parsed) ParsePostRequest(APIGatewayProxyRequest request)
    {
        var userId = GetUserId(request);
        var receipt = DeserializeReceipt(request.Body);

        if (string.IsNullOrEmpty(userId) || receipt is null || string.IsNullOrEmpty(receipt.Day))
        {
            return (false, null);
        }

        return (true, new ParsedPostRequest(userId, new RegisterReceiptCommand(receipt)));
    }

    record ParsedPostRequest(string UserId, RegisterReceiptCommand Command);
    record ParsedPutRequest(string UserId, UpdateReceiptCommand Command);

    private static ServiceProvider ConfigureServices()
    {
        var serviceCollection = new ServiceCollection();

        serviceCollection.AddScoped<IAmazonSimpleSystemsManagement, AmazonSimpleSystemsManagementClient>();
        // Mongo is the sole system of record for receipts (DynamoDB retired in the Track B migration).
        serviceCollection.AddScoped<ISaveReceiptsGateway, MongoReceiptsGateway>();
        serviceCollection.AddScoped<IReceiptIdGenerator>(ctx => new ReceiptIdGenerator());

        serviceCollection.AddScoped<ICommandHandler<RegisterReceiptCommand, ReceiptId>, RegisterReceiptCommandHandler>();

        serviceCollection.AddScoped<ICommandHandler<UpdateReceiptCommand, ReceiptId>, UpdateReceiptCommandHandler>();

        return serviceCollection.BuildServiceProvider();
    }
}
