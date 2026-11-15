using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;

using Amazon.Lambda.Core;
using Amazon.Lambda.APIGatewayEvents;
using Amazon.SimpleSystemsManagement;

using ReceiptQueries.Handlers;
using ReceiptQueries.HttpUtils;
using ReceiptQueries.Model;

// Assembly attribute to enable the Lambda function's JSON input to be converted into a .NET class.
[assembly: LambdaSerializer(typeof(Amazon.Lambda.Serialization.SystemTextJson.DefaultLambdaJsonSerializer))]

namespace ReceiptQueries;

/// <summary>
/// Replaces the four VTL-direct-to-DynamoDB integrations in app/api/template.yaml
/// (GET /receipts, GET/DELETE /receipts/receipt/{receiptid}, GET /jobs) with real Lambda code
/// reading from MongoDB Atlas - the read side of the DynamoDB -> MongoDB Atlas migration, now
/// that both write paths (backend/Commands, backend/Analyzer) dual-write there and a one-time
/// backfill has copied everything that predates them.
/// </summary>
public class Functions
{
    private readonly IReceiptsReader _reader;

    public Functions()
    {
        _reader = new MongoReceiptsReader(new AmazonSimpleSystemsManagementClient());
    }

    public Functions(IReceiptsReader reader)
    {
        _reader = reader;
    }

    public async Task<APIGatewayProxyResponse> GetReceipts(APIGatewayProxyRequest request, ILambdaContext context)
    {
        var userId = GetUserId(request);
        if (string.IsNullOrEmpty(userId))
        {
            return ApiGatewayResponse.MethodNotAllowed();
        }

        var from = GetValue(request.QueryStringParameters, "from");
        var to = GetValue(request.QueryStringParameters, "to");
        if (string.IsNullOrEmpty(from) || string.IsNullOrEmpty(to))
        {
            return ApiGatewayResponse.BadRequest();
        }

        var receipts = await _reader.GetReceiptsAsync(userId, from, to);

        var result = new ReceiptsResultDto
        {
            Receipts = receipts.Select(r => new ReceiptSummaryDto
            {
                Id = r.Id,
                JobId = r.JobId,
                Day = r.Day,
                Shop = r.Shop?.Name,
                Total = r.Total ?? 0,
                Tags = r.Tags ?? Enumerable.Empty<string>()
            })
        };

        return ApiGatewayResponse.OK(System.Text.Json.JsonSerializer.Serialize(result));
    }

    public async Task<APIGatewayProxyResponse> GetReceipt(APIGatewayProxyRequest request, ILambdaContext context)
    {
        var userId = GetUserId(request);
        var receiptId = GetValue(request.PathParameters, "receiptid");
        if (string.IsNullOrEmpty(userId) || string.IsNullOrEmpty(receiptId))
        {
            return ApiGatewayResponse.MethodNotAllowed();
        }

        var receipt = await _reader.GetReceiptAsync(userId, receiptId);
        if (receipt is null)
        {
            return ApiGatewayResponse.NotFound();
        }

        var result = new ReceiptDetailsResultDto
        {
            Receipt = new ReceiptDetailsDto
            {
                Id = receipt.Id,
                JobId = receipt.JobId,
                Day = receipt.Day,
                Notes = receipt.Notes,
                Tags = receipt.Tags ?? Enumerable.Empty<string>(),
                Shop = receipt.Shop is null ? null : new ShopDto
                {
                    Name = receipt.Shop.Name,
                    Owner = receipt.Shop.Owner,
                    Vat = receipt.Shop.Vat,
                    Phone = receipt.Shop.Phone,
                    Address = receipt.Shop.Address,
                    City = receipt.Shop.City
                },
                Items = (receipt.Items ?? new()).Select(i => new ReceiptItemDto
                {
                    Name = i.Name,
                    VAT = i.VAT ?? 0,
                    Price = i.Price ?? 0
                }),
                Total = receipt.Total,
                TotalVAT = receipt.TotalVAT
            }
        };

        return ApiGatewayResponse.OK(System.Text.Json.JsonSerializer.Serialize(result));
    }

    public async Task<APIGatewayProxyResponse> DeleteReceipt(APIGatewayProxyRequest request, ILambdaContext context)
    {
        var userId = GetUserId(request);
        var receiptId = GetValue(request.PathParameters, "receiptid");
        if (string.IsNullOrEmpty(userId) || string.IsNullOrEmpty(receiptId))
        {
            return ApiGatewayResponse.MethodNotAllowed();
        }

        await _reader.DeleteReceiptAsync(userId, receiptId);

        return ApiGatewayResponse.OK("{}");
    }

    public async Task<APIGatewayProxyResponse> GetJobs(APIGatewayProxyRequest request, ILambdaContext context)
    {
        var userId = GetUserId(request);
        if (string.IsNullOrEmpty(userId))
        {
            return ApiGatewayResponse.MethodNotAllowed();
        }

        var jobs = await _reader.GetJobsAsync(userId);

        var result = new JobsResultDto
        {
            Jobs = jobs.Select(j => new JobDto
            {
                JobId = j.Id,
                Status = j.JobStatus,
                SubmissionTime = j.SubmissionTime,
                CompletedTime = j.CompletedTime,
                FilePath = j.FilePath
            })
        };

        return ApiGatewayResponse.OK(System.Text.Json.JsonSerializer.Serialize(result));
    }

    private static string GetUserId(APIGatewayProxyRequest request) =>
        GetValue(request?.RequestContext?.Authorizer?.Claims, "sub");

    private static string GetValue(IDictionary<string, string> dictionary, string key) =>
        dictionary is not null && dictionary.TryGetValue(key, out var value) ? value : null;
}
