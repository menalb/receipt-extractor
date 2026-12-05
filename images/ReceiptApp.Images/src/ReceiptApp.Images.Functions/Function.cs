using System;
using System.Collections.Generic;
using System.Net;

using Amazon.Lambda.Core;
using Amazon.Lambda.APIGatewayEvents;
using Amazon.S3;
using System.Threading.Tasks;
using Amazon.SimpleSystemsManagement;

// Assembly attribute to enable the Lambda function's JSON input to be converted into a .NET class.
[assembly: LambdaSerializer(typeof(Amazon.Lambda.Serialization.SystemTextJson.DefaultLambdaJsonSerializer))]

namespace ReceiptApp.Images.Functions
{
    public class Functions
    {

        private readonly IImagePresignedURLGateway _imageGateway;

        /// <summary>
        /// Default constructor that Lambda will invoke. GetForUpload and GetImage share this class but
        /// each only gets the environment variables it needs, so settings are read leniently here;
        /// the Mongo store validates its own settings when GetImage first uses it.
        /// </summary>
        public Functions()
        {
            _imageGateway = new S3ImagePresignedURLGateway(
                new AmazonS3Client(),
                Env("BucketName"),
                Env("ThumbnailsBucketName"),
                new MongoReceiptImageStore(
                    new AmazonSimpleSystemsManagementClient(),
                    Env("MONGO_CONNECTION_STRING_PARAM"),
                    Env("MONGO_DATABASE_NAME"),
                    Env("MONGO_RECEIPTS_COLLECTION_NAME")));
        }

        public Functions(IAmazonS3 s3Client, IReceiptImageStore receiptImageStore)
        {
            _imageGateway = new S3ImagePresignedURLGateway(
                s3Client, Env("BucketName"), Env("ThumbnailsBucketName"), receiptImageStore);
        }

        private static string Env(string name) => Environment.GetEnvironmentVariable(name);

        private static string GetUserId(APIGatewayProxyRequest request) =>
            request?.RequestContext?.Authorizer?.Claims is { } claims && claims.TryGetValue("sub", out var sub)
                ? sub
                : null;

        /// <summary>
        /// Generates PreSigned URL for Image Upload
        /// </summary>
        /// <param name="request"></param>
        /// <returns>The API Gateway response.</returns>
        public APIGatewayProxyResponse GetForUpload(APIGatewayProxyRequest request, ILambdaContext context)
        {
            context.Logger.LogLine($"{nameof(GetForUpload)} Request\n");

            var prefix = GetUserId(request);
            if (string.IsNullOrEmpty(prefix))
            {
                return MethodNotAllowed;
            }

            var key = $"{prefix}/{Guid.NewGuid()}.jpeg";

            context.Logger.LogLine("key: " + key);

            var uploadURL = _imageGateway.GetUploadURL(key);

            var message = new ApiResponse(key, uploadURL);

            return OK(message);
        }

        /// <summary>
        /// Get PreSignedURL to display image
        /// </summary>
        /// <param name="request"></param>
        /// <returns>The API Gateway response.</returns>
        public async Task<APIGatewayProxyResponse> GetImage(APIGatewayProxyRequest request, ILambdaContext context)
        {
            context.Logger.LogLine($"{nameof(GetImage)} Request\n");

            var userId = GetUserId(request);
            if (string.IsNullOrEmpty(userId))
            {
                return MethodNotAllowed;
            }

            if (request.PathParameters is null ||
                !request.PathParameters.TryGetValue("receiptid", out var receiptId) ||
                string.IsNullOrEmpty(receiptId))
            {
                return NotFound;
            }

            try
            {
                var response = await _imageGateway.GetImageURL(userId, receiptId);

                if(response is null)
                {
                    context.Logger.LogLine($"File for receipt {receiptId} not found");
                    return NotFound;
                }

                context.Logger.LogLine("key: " + response.URL);

                var message = new ApiResponse(response.Key, response.URL);

                return OK(message);
            }
            catch (Exception e)
            {
                context.Logger.LogError(e.Message);
                return ServerError;
            }
        }

        private static APIGatewayProxyResponse OK(ApiResponse message) =>
            new()
            {
                StatusCode = (int)HttpStatusCode.OK,
                Body = System.Text.Json.JsonSerializer.Serialize(message),
                Headers = new Dictionary<string, string>
                 {
                     { "Content-Type", "application/json" },
                     {"Access-Control-Allow-Origin", "*"},
                     {"Access-Control-Allow-Methods", "*"},
                 }
            };

        private static APIGatewayProxyResponse MethodNotAllowed =>
            new()
            {
                StatusCode = (int)HttpStatusCode.MethodNotAllowed,
                Headers = new Dictionary<string, string>
                {
                    { "Content-Type", "application/json" },
                    {"Access-Control-Allow-Origin", "*"},
                    {"Access-Control-Allow-Methods", "*"},
                }
            };

        private static APIGatewayProxyResponse NotFound =>
            new()
            {
                StatusCode = (int)HttpStatusCode.NotFound,
                Headers = new Dictionary<string, string>
                {
                    { "Content-Type", "application/json" },
                    {"Access-Control-Allow-Origin", "*"},
                    {"Access-Control-Allow-Methods", "*"},
                }
            };

        private static APIGatewayProxyResponse ServerError =>
           new()
           {
               StatusCode = (int)HttpStatusCode.InternalServerError,
               Headers = new Dictionary<string, string>
               {
                    { "Content-Type", "application/json" },
                    {"Access-Control-Allow-Origin", "*"},
                    {"Access-Control-Allow-Methods", "*"},
               }
           };
    }

    record ApiResponse(string Key, string UploadURL);
}
