using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Amazon.DynamoDBv2;
using Amazon.DynamoDBv2.Model;
using Amazon.Lambda.Core;
using Amazon.Lambda.S3Events;
using Amazon.S3;
using Amazon.Textract;
using Amazon.Textract.Model;

using Amazon.Lambda.SNSEvents;
using Amazon.SimpleNotificationService.Model;
using Amazon.SimpleNotificationService;
using Amazon.SimpleSystemsManagement;

// Assembly attribute to enable the Lambda function's JSON input to be converted into a .NET class.
[assembly: LambdaSerializer(typeof(Amazon.Lambda.Serialization.SystemTextJson.DefaultLambdaJsonSerializer))]

namespace ReceiptLoader
{
    public class Function
    {
        private readonly IAmazonS3 _S3Client;
        private readonly IAmazonDynamoDB _dynamoDBClient;
        private readonly IAmazonTextract _textractClient;
        private readonly IAmazonSimpleNotificationService _snsClient;
        private readonly ThumbnailGenerator _thumbnailGenerator;
        private readonly MongoWriter _mongoWriter;

        private const string JOB_STATUS_SUBMITTED = "SUBMITTED";

        private string TableName = Environment.GetEnvironmentVariable("JOBS_TABLE_NAME");
        private string AnalyzeNotificationTopicArn = Environment.GetEnvironmentVariable("ANALYZE_NOTIFICATION_TOPIC_ARN");
        private string NotificationTableName = Environment.GetEnvironmentVariable("NOTIFICATION_TABLE_NAME");
        private string StartAnalyzeRoleARN = Environment.GetEnvironmentVariable("START_ANALYZE_ROLE_ARN");
        private string StartAnalyzeNotificationTopicARN = Environment.GetEnvironmentVariable("START_ANALYZE_NOTIFICATION_TOPIC_ARN");

        private string ReceiptItemsTableName = Environment.GetEnvironmentVariable("RECEIPT_ITEMS_TABLE_NAME");

        private string ReceiptRawItemsTableName = Environment.GetEnvironmentVariable("RECEIPT_RAW_ITEMS_TABLE_NAME");

        private string ThumbnailBucketName = Environment.GetEnvironmentVariable("THUMBNAIL_BUCKET_NAME");

        private string[] features = new string[] { "TABLES", "FORMS" };

        /// <summary>
        /// Default constructor. This constructor is used by Lambda to construct the instance. When invoked in a Lambda environment
        /// the AWS credentials will come from the IAM role associated with the function and the AWS region will be set to the
        /// region the Lambda function is executed in.
        /// </summary>
        public Function()
        {
            _S3Client = new AmazonS3Client();
            _dynamoDBClient = new AmazonDynamoDBClient();
            _textractClient = new AmazonTextractClient();
            _snsClient = new AmazonSimpleNotificationServiceClient();
            _thumbnailGenerator = new ThumbnailGenerator(_S3Client);
            _mongoWriter = new MongoWriter(new AmazonSimpleSystemsManagementClient());
        }

        /// <summary>
        /// Constructs an instance with a preconfigured S3 client. This can be used for testing the outside of the Lambda environment.
        /// </summary>
        /// <param name="s3Client"></param>
        public Function(IAmazonS3 s3Client, IAmazonDynamoDB dynamoDBClient, IAmazonTextract textractClient, IAmazonSimpleNotificationService snsClient, MongoWriter mongoWriter = null)
        {
            _S3Client = s3Client;
            _dynamoDBClient = dynamoDBClient;
            _textractClient = textractClient;
            _snsClient = snsClient;
            _thumbnailGenerator = new ThumbnailGenerator(_S3Client);
            _mongoWriter = mongoWriter;
        }

        /// <summary>
        /// This method is called for every Lambda invocation. This method takes in an S3 event object and can be used 
        /// to respond to S3 notifications.
        /// </summary>
        /// <param name="evnt"></param>
        /// <param name="context"></param>
        /// <returns></returns>
        public async Task<string> FunctionHandler(S3Event ev, ILambdaContext context)
        {
            var s3Event = ev.Records?[0].S3;
            if (s3Event == null)
            {
                return null;
            }

            try
            {
                context.Logger.LogLine($"Bucket: {s3Event.Bucket.Name}, Key: {s3Event.Object.Key}");
                var tokens = s3Event.Object.Key.Split("/");
                if (!tokens.Any() && tokens.Count() != 2) return string.Empty;

                var userId = tokens.First();

                using var s3ObjectResponse = await _S3Client.GetObjectAsync(s3Event.Bucket.Name, s3Event.Object.Key);

                var startAnalyzeResult = await StartAnalyzeDocument(s3Event.Bucket.Name, s3Event.Object.Key);

                await LogInitJob(startAnalyzeResult.JobId, userId, s3Event.Object.Key);

                await DualWrite(context, "init job", () => _mongoWriter?.LogInitJobAsync(startAnalyzeResult.JobId, userId, s3Event.Object.Key));

                context.Logger.LogLine($"JobId: {startAnalyzeResult.JobId}, status: {startAnalyzeResult.Status}");

                await _thumbnailGenerator.Generate(s3ObjectResponse, ThumbnailBucketName);

                return startAnalyzeResult.JobId;
            }
            catch (Exception e)
            {
                context.Logger.LogLine(e.Message);
                context.Logger.LogLine(e.StackTrace);
                throw;
            }
        }

        // Best-effort: a Mongo failure is logged but must never fail the analyzer pipeline -
        // DynamoDB (written just before each call site below) remains the system of record
        // until the read API also migrates. See backend/Commands' DualWriteReceiptsGateway for
        // the same pattern.
        private static async Task DualWrite(ILambdaContext context, string label, Func<Task> action)
        {
            try
            {
                var task = action();
                if (task is not null)
                {
                    await task;
                }
            }
            catch (Exception ex)
            {
                context.Logger.LogLine($"Mongo dual-write failed ({label}): {ex}");
            }
        }

        private async Task<AnalyzeResponse> StartAnalyzeDocument(string bucketName, string fileName)
        {
            var request = new StartDocumentAnalysisRequest
            {
                ClientRequestToken = Guid.NewGuid().ToString(),
                DocumentLocation = new DocumentLocation
                {
                    S3Object = new S3Object
                    {
                        Bucket = bucketName,
                        Name = fileName
                    }
                },
                NotificationChannel = new NotificationChannel
                {
                    RoleArn = StartAnalyzeRoleARN,
                    SNSTopicArn = StartAnalyzeNotificationTopicARN
                },
                JobTag = "Receipts",
                FeatureTypes = features.ToList()
            };

            var response = await _textractClient.StartDocumentAnalysisAsync(request);

            return new AnalyzeResponse(response.JobId, response.HttpStatusCode.ToString());
        }

        private async Task LogRawReceipt(string jobId, string receiptId, string userId, IEnumerable<Block> blocks)
        {
            var blocksJson = System.Text.Json.JsonSerializer.Serialize(blocks);
            var request = new PutItemRequest
            {
                TableName = ReceiptRawItemsTableName,
                Item = new Dictionary<string, AttributeValue>
                        {
                            { "user_id", new AttributeValue { S = userId }},
                            { "job_id", new AttributeValue { S = jobId }},
                            { "receipt_id", new AttributeValue { S = receiptId }},
                            { "blocks", new AttributeValue { S = blocksJson }},
                        }
            };

            await _dynamoDBClient.PutItemAsync(request);
        }

        private async Task LogInitJob(string jobId, string userId, string fileName)
        {
            var request = new PutItemRequest
            {
                TableName = TableName,
                Item = new Dictionary<string, AttributeValue>
                        {
                            { "user_id", new AttributeValue { S = userId }},
                            { "job_id", new AttributeValue { S = jobId }},
                            { "file_path", new AttributeValue { S = fileName }},
                            { "job_status", new AttributeValue { S = JOB_STATUS_SUBMITTED }},
                            { "submission_time", new AttributeValue { S = DateTime.UtcNow.ToString("o",System.Globalization.CultureInfo.InvariantCulture) }},
                        }
            };

            await _dynamoDBClient.PutItemAsync(request);
        }

        public class AnalyzeResponse
        {
            public AnalyzeResponse(string jobId, string status)
            {
                JobId = jobId;
                Status = status;
            }
            public string JobId { get; }
            public string Status { get; }
        }


        public async Task SNSFunctionHandler(SNSEvent evnt, ILambdaContext context)
        {
            foreach (var record in evnt.Records)
            {
                await ProcessRecordAsync(record, context);
            }
        }

        private async Task ProcessRecordAsync(SNSEvent.SNSRecord record, ILambdaContext context)
        {
            context.Logger.LogLine($"Processed record {record.Sns.Message}");


            var message = System.Text.Json.JsonSerializer.Deserialize<TextractAnalysisMessage>(record.Sns.Message);

            var request = new GetDocumentAnalysisRequest
            {
                JobId = message.JobId
            };

            var response = await _textractClient.GetDocumentAnalysisAsync(request);

            var receiptId = Guid.NewGuid().ToString();

            var tokens = message.DocumentLocation.S3ObjectName.Split("/");
            if (tokens.Any())
            {
                var userId = tokens.First();

                var s3key = message.DocumentLocation.S3ObjectName;

                await LogFinishJob(message.JobId, userId, s3key, message.Status);

                await DualWrite(context, "finish job", () => _mongoWriter?.LogFinishJobAsync(message.JobId, message.Status));

                await LogRawReceipt(message.JobId, receiptId, userId, response.Blocks);

                await DualWrite(context, "raw receipt", () => _mongoWriter?.LogRawReceiptAsync(
                    message.JobId, receiptId, userId, System.Text.Json.JsonSerializer.Serialize(response.Blocks)));

                var analyzer = new Analyzer.TextAnalyzer();
                var result = analyzer.AnalyzeDocument(response.Blocks);

                var imageInfo = new ImageInfo(s3key, ThumbnailGenerator.GetThumbnailPath(s3key));

                await StoreReceiptItems(result, receiptId, userId, message.JobId,
                    imageInfo,
                    context);

                await DualWrite(context, "receipt items", () => _mongoWriter?.StoreReceiptItemsAsync(
                    result, receiptId, userId, message.JobId, imageInfo.Path, imageInfo.ThumbnailPath));

                await Notify(userId, receiptId);
            }
            await Task.CompletedTask;
        }

        public class NotificationMessage
        {
            public string userId { get; set; } = "";
            public string receiptId { get; set; } = "";
        }

        private async Task Notify(string userId, string receiptId)
        {
            var message = new NotificationMessage
            {
                userId = userId,
                receiptId = receiptId
            };

            var request = new PublishRequest
            {
                Message = System.Text.Json.JsonSerializer.Serialize(message),
                TopicArn = AnalyzeNotificationTopicArn
            };

            var response = await _snsClient.PublishAsync(request);
        }

        record ImageInfo(string Path, string ThumbnailPath);

        private async Task StoreReceiptItems(Analyzer.BlockAnalisysResult result, string receiptId, string userId, string jobId, ImageInfo image, ILambdaContext context)
        {
            var day = result.DateTime.HasValue ? result.DateTime.Value : DateTime.UtcNow;

            //DynamoDBContext context = new DynamoDBContext(_dynamoDBClient);
            var shop = result.Shop;
            var mappedShop = new AttributeValue
            {
                M = new Dictionary<string, AttributeValue>
                {
                    { "name", new AttributeValue { S = shop.Name } },
                    { "owner", new AttributeValue { S = shop.Owner } },
                    { "address", new AttributeValue { S = shop.Address } },
                    { "phone_number", new AttributeValue { S = shop.PhoneNumber } },
                    { "city", new AttributeValue { S = shop.City } },
                    { "vat", new AttributeValue { S = shop.VAT } }
                }
            };

            var mappedImageInfo = new AttributeValue
            {
                M = new Dictionary<string, AttributeValue>
                {
                    { "path", new AttributeValue { S = image.Path } },
                    { "thumbnail", new AttributeValue { S = image.ThumbnailPath } },
                }
            };

            var items = result.Items;

            var mappedItems = items.Items.Any() ? new AttributeValue
            {
                L = items.Items
                .Select(item => new AttributeValue
                {
                    M = new Dictionary<string, AttributeValue>
                    {
                        {"name" , new AttributeValue{ S = item.Name}},
                        {"price" , item.Price.HasValue ? new AttributeValue{ N = item.Price.Value.ToString()}:  new AttributeValue{ N = "0"}},
                        {"vat" , item.VAT.HasValue ? new AttributeValue{ N = item.VAT.Value.ToString()}:  new AttributeValue{ N = "0"}},
                    }
                })
                .ToList()
            } : new AttributeValue { IsLSet = false, L = new List<AttributeValue>() };

            var request = new PutItemRequest
            {
                TableName = ReceiptItemsTableName,
                Item = new Dictionary<string, AttributeValue>
                        {
                            { "user_id", new AttributeValue { S = userId }},
                            { "receipt_id", new AttributeValue { S = receiptId, }},
                            { "job_id", new AttributeValue { S = jobId }},
                            { "image", mappedImageInfo },
                            { "day", new AttributeValue { S = day.ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture) }},
                            { "shop", mappedShop },
                            { "items", mappedItems },
                            { "total", items.Total.HasValue ? new AttributeValue{ N = items.Total.Value.ToString()}: new AttributeValue{ N = "0"}},
                            { "total_vat",items.TotalVAT.HasValue ? new AttributeValue{ N = items.TotalVAT.Value.ToString()}:  new AttributeValue{ N = "0"}},
                            { "timestamp", new AttributeValue { S = DateTime.UtcNow.ToString("o",System.Globalization.CultureInfo.InvariantCulture) }},
                        }
            };

            context.Logger.LogLine($"Item: {System.Text.Json.JsonSerializer.Serialize(request.Item)}");

            await _dynamoDBClient.PutItemAsync(request);
        }

        private async Task LogFinishJob(string jobId, string userId, string fileName, string status)
        {
            var request = new UpdateItemRequest
            {
                TableName = TableName,
                Key = new Dictionary<string, AttributeValue>
                {
                    { "job_id", new AttributeValue { S = jobId } },
                    { "user_id", new AttributeValue { S = userId } }
                },
                ExpressionAttributeValues = new Dictionary<string, AttributeValue>()
                    {
                        {":stat",new AttributeValue { S = status}},
                        {":timestamp",new AttributeValue { S = DateTime.UtcNow.ToString("o",System.Globalization.CultureInfo.InvariantCulture) }},
                    },
                UpdateExpression = "SET job_status = :stat, completed_time = :timestamp"
            };

            await _dynamoDBClient.UpdateItemAsync(request);
        }

        public class TextractAnalysisMessage
        {
            public string JobId { get; set; }
            public string Status { get; set; }
            public string JobTag { get; set; }
            public AnalyzedDocumentLocation DocumentLocation { get; set; }

            public class AnalyzedDocumentLocation
            {
                public string S3ObjectName { get; set; }
                public string S3Bucket { get; set; }
            }
        }
    }
}
