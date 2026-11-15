using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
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
        private readonly IAmazonTextract _textractClient;
        private readonly IAmazonSimpleNotificationService _snsClient;
        private readonly ThumbnailGenerator _thumbnailGenerator;
        private readonly MongoWriter _mongoWriter;

        private string AnalyzeNotificationTopicArn = Environment.GetEnvironmentVariable("ANALYZE_NOTIFICATION_TOPIC_ARN");
        private string NotificationTableName = Environment.GetEnvironmentVariable("NOTIFICATION_TABLE_NAME");
        private string StartAnalyzeRoleARN = Environment.GetEnvironmentVariable("START_ANALYZE_ROLE_ARN");
        private string StartAnalyzeNotificationTopicARN = Environment.GetEnvironmentVariable("START_ANALYZE_NOTIFICATION_TOPIC_ARN");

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
            _textractClient = new AmazonTextractClient();
            _snsClient = new AmazonSimpleNotificationServiceClient();
            _thumbnailGenerator = new ThumbnailGenerator(_S3Client);
            _mongoWriter = new MongoWriter(new AmazonSimpleSystemsManagementClient());
        }

        /// <summary>
        /// Constructs an instance with preconfigured clients. This can be used for testing outside of the Lambda environment.
        /// </summary>
        public Function(IAmazonS3 s3Client, IAmazonTextract textractClient, IAmazonSimpleNotificationService snsClient, MongoWriter mongoWriter)
        {
            _S3Client = s3Client;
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

                await _mongoWriter.LogInitJobAsync(startAnalyzeResult.JobId, userId, s3Event.Object.Key);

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

                await _mongoWriter.LogFinishJobAsync(message.JobId, message.Status);

                var blocksJson = System.Text.Json.JsonSerializer.Serialize(response.Blocks);
                await _mongoWriter.LogRawReceiptAsync(message.JobId, receiptId, userId, blocksJson);

                var analyzer = new Analyzer.TextAnalyzer();
                var result = analyzer.AnalyzeDocument(response.Blocks);

                var imageInfo = new ImageInfo(s3key, ThumbnailGenerator.GetThumbnailPath(s3key));

                await _mongoWriter.StoreReceiptItemsAsync(result, receiptId, userId, message.JobId, imageInfo.Path, imageInfo.ThumbnailPath);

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
