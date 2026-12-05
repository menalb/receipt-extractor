using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Amazon.Lambda.S3Events;
using Amazon.Lambda.SNSEvents;
using Amazon.Lambda.TestUtilities;
using Amazon.S3;
using Amazon.S3.Model;
using Amazon.SimpleNotificationService;
using Amazon.SimpleNotificationService.Model;
using Amazon.Textract;
using Amazon.Textract.Model;
using Moq;
using ReceiptLoader.Analyzer;
using Xunit;

namespace ReceiptLoader.Tests
{
    public class FunctionTest
    {
        private readonly Mock<IAmazonS3> _s3 = new();
        private readonly Mock<IAmazonTextract> _textract = new();
        private readonly Mock<IAmazonSimpleNotificationService> _sns = new();
        private readonly Mock<IReceiptStore> _store = new();

        private Function CreateFunction() => new(_s3.Object, _textract.Object, _sns.Object, _store.Object);

        [Fact]
        public async Task An_Upload_Starts_A_Textract_Job_And_Logs_It_For_The_Uploading_User()
        {
            _s3.Setup(s => s.GetObjectAsync("uploads", "user-1/receipt.txt", It.IsAny<CancellationToken>()))
                .ReturnsAsync(new GetObjectResponse { Key = "user-1/receipt.txt", ResponseStream = new MemoryStream(new byte[] { 1, 2, 3 }) });
            _textract.Setup(t => t.StartDocumentAnalysisAsync(It.IsAny<StartDocumentAnalysisRequest>(), It.IsAny<CancellationToken>()))
                .ReturnsAsync(new StartDocumentAnalysisResponse { JobId = "job-1" });

            var s3Event = new S3Event
            {
                Records = new List<S3Event.S3EventNotificationRecord>
                {
                    new()
                    {
                        S3 = new S3Event.S3Entity
                        {
                            Bucket = new S3Event.S3BucketEntity { Name = "uploads" },
                            Object = new S3Event.S3ObjectEntity { Key = "user-1/receipt.txt" }
                        }
                    }
                }
            };

            var jobId = await CreateFunction().FunctionHandler(s3Event, new TestLambdaContext());

            Assert.Equal("job-1", jobId);
            _textract.Verify(t => t.StartDocumentAnalysisAsync(
                It.Is<StartDocumentAnalysisRequest>(r =>
                    r.DocumentLocation.S3Object.Bucket == "uploads" &&
                    r.DocumentLocation.S3Object.Name == "user-1/receipt.txt" &&
                    r.FeatureTypes.SequenceEqual(new[] { "TABLES", "FORMS" })),
                It.IsAny<CancellationToken>()));
            _store.Verify(s => s.LogInitJobAsync("job-1", "user-1", "user-1/receipt.txt"));
        }

        [Fact]
        public async Task A_Finished_Textract_Job_Stores_The_Receipt_And_Notifies_Its_Owner()
        {
            var blocks = new TextractBlocks()
                .Line("SHOP")
                .Line("05-12-2026 18:30")
                .Line("DOCUMENTO N. 1")
                .Build();
            _textract.Setup(t => t.GetDocumentAnalysisAsync(
                    It.Is<GetDocumentAnalysisRequest>(r => r.JobId == "job-1"), It.IsAny<CancellationToken>()))
                .ReturnsAsync(new GetDocumentAnalysisResponse { Blocks = blocks });

            string storedReceiptId = null;
            _store.Setup(s => s.StoreReceiptItemsAsync(
                    It.IsAny<BlockAnalisysResult>(), It.IsAny<string>(), It.IsAny<string>(),
                    It.IsAny<string>(), It.IsAny<string>(), It.IsAny<string>()))
                .Callback<BlockAnalisysResult, string, string, string, string, string>(
                    (_, receiptId, _, _, _, _) => storedReceiptId = receiptId)
                .Returns(Task.CompletedTask);

            PublishRequest published = null;
            _sns.Setup(s => s.PublishAsync(It.IsAny<PublishRequest>(), It.IsAny<CancellationToken>()))
                .Callback<PublishRequest, CancellationToken>((r, _) => published = r)
                .ReturnsAsync(new PublishResponse());

            var message = JsonSerializer.Serialize(new Function.TextractAnalysisMessage
            {
                JobId = "job-1",
                Status = "SUCCEEDED",
                DocumentLocation = new Function.TextractAnalysisMessage.AnalyzedDocumentLocation
                {
                    S3ObjectName = "user-1/receipt.jpg",
                    S3Bucket = "uploads"
                }
            });

            await CreateFunction().SNSFunctionHandler(
                new SNSEvent { Records = new List<SNSEvent.SNSRecord> { new() { Sns = new SNSEvent.SNSMessage { Message = message } } } },
                new TestLambdaContext());

            _store.Verify(s => s.LogFinishJobAsync("job-1", "SUCCEEDED"));
            _store.Verify(s => s.LogRawReceiptAsync("job-1", storedReceiptId, "user-1", It.IsAny<string>()));
            _store.Verify(s => s.StoreReceiptItemsAsync(
                It.Is<BlockAnalisysResult>(r => r.Shop.Name == "SHOP" && r.DateTime == new System.DateTime(2026, 12, 5, 18, 30, 0)),
                It.IsAny<string>(),
                "user-1",
                "job-1",
                "user-1/receipt.jpg",
                ThumbnailGenerator.GetThumbnailPath("user-1/receipt.jpg")));

            Assert.False(string.IsNullOrEmpty(storedReceiptId));
            var notification = JsonSerializer.Deserialize<Function.NotificationMessage>(published.Message);
            Assert.Equal("user-1", notification.userId);
            Assert.Equal(storedReceiptId, notification.receiptId);
        }
    }
}
