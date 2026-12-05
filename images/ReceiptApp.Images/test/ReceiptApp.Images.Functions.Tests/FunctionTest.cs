using Xunit;
using Amazon.Lambda.TestUtilities;
using Amazon.Lambda.APIGatewayEvents;
using Moq;
using Amazon.S3;
using Amazon.S3.Model;
using System.Collections.Generic;
using System.Threading.Tasks;
using MongoDB.Bson;

namespace ReceiptApp.Images.Functions.Tests
{
    public class FunctionTest
    {
        public FunctionTest()
        {
        }

        [Fact]
        public void Whe_Authorized_Is_Missing_Fails()
        {
            var functions = new Functions(Mock.Of<IAmazonS3>(), Mock.Of<IReceiptImageStore>());
            var request = new APIGatewayProxyRequest
            {
                RequestContext = new APIGatewayProxyRequest.ProxyRequestContext
                {

                }
            };
            var context = new TestLambdaContext();

            var response = functions.GetForUpload(request, context);

            Assert.Equal((int)System.Net.HttpStatusCode.MethodNotAllowed, response.StatusCode);
        }

        [Fact]
        public void Whe_Caller_NotAuthorized_Fails()
        {
            var authorizer = new APIGatewayCustomAuthorizerContext
            {
                Claims = new System.Collections.Generic.Dictionary<string, string> { { "sub", "" } }
            };
            var functions = new Functions(Mock.Of<IAmazonS3>(), Mock.Of<IReceiptImageStore>());
            var request = new APIGatewayProxyRequest
            {
                RequestContext = new APIGatewayProxyRequest.ProxyRequestContext
                {
                    Authorizer = authorizer
                }
            };
            var context = new TestLambdaContext();

            var response = functions.GetForUpload(request, context);

            Assert.Equal((int)System.Net.HttpStatusCode.MethodNotAllowed, response.StatusCode);
        }


        [Fact]
        public void Whe_Is_Authorized_Returns_OK()
        {
            var expectedURL = "url";
            var s3Client = new Mock<IAmazonS3>();

            s3Client
                .Setup(c => c.GetPreSignedURL(It.IsAny<GetPreSignedUrlRequest>()))
                .Returns(expectedURL);


            var authorizer = new APIGatewayCustomAuthorizerContext
            {
                Claims = new System.Collections.Generic.Dictionary<string, string> { { "sub", "123" } }
            };

            var functions = new Functions(s3Client.Object, Mock.Of<IReceiptImageStore>());

            var request = new APIGatewayProxyRequest
            {
                RequestContext = new APIGatewayProxyRequest.ProxyRequestContext
                {
                    Authorizer = authorizer
                }
            };
            var context = new TestLambdaContext();

            var response = functions.GetForUpload(request, context);

            Assert.Equal((int)System.Net.HttpStatusCode.OK, response.StatusCode);
        }

        private static APIGatewayProxyRequest ImageRequest(string sub, string receiptId) => new()
        {
            RequestContext = new APIGatewayProxyRequest.ProxyRequestContext
            {
                Authorizer = new APIGatewayCustomAuthorizerContext
                {
                    Claims = new Dictionary<string, string> { { "sub", sub } }
                }
            },
            PathParameters = receiptId is null ? null : new Dictionary<string, string> { { "receiptid", receiptId } }
        };

        [Fact]
        public async Task GetImage_Returns_A_Presigned_Url_For_The_Users_Thumbnail()
        {
            var s3Client = new Mock<IAmazonS3>();
            GetPreSignedUrlRequest signed = null;
            s3Client
                .Setup(c => c.GetPreSignedURL(It.IsAny<GetPreSignedUrlRequest>()))
                .Callback<GetPreSignedUrlRequest>(r => signed = r)
                .Returns("https://signed");
            var store = new Mock<IReceiptImageStore>();
            store.Setup(s => s.GetThumbnailPathAsync("user-1", "r-1")).ReturnsAsync("user-1/2026/12/r.jpeg");

            var response = await new Functions(s3Client.Object, store.Object)
                .GetImage(ImageRequest("user-1", "r-1"), new TestLambdaContext());

            Assert.Equal(200, response.StatusCode);
            Assert.Equal("user-1/2026/12/r.jpeg", signed.Key);
            Assert.Equal(HttpVerb.GET, signed.Verb);
            Assert.Contains("https://signed", response.Body);
        }

        [Fact]
        public async Task GetImage_Returns_NotFound_When_The_Receipt_Has_No_Thumbnail()
        {
            var store = new Mock<IReceiptImageStore>();
            store.Setup(s => s.GetThumbnailPathAsync(It.IsAny<string>(), It.IsAny<string>())).ReturnsAsync((string)null);

            var response = await new Functions(Mock.Of<IAmazonS3>(), store.Object)
                .GetImage(ImageRequest("user-1", "r-1"), new TestLambdaContext());

            Assert.Equal(404, response.StatusCode);
        }

        [Fact]
        public async Task GetImage_Looks_Up_Only_The_Callers_Own_Receipts()
        {
            var store = new Mock<IReceiptImageStore>();

            await new Functions(Mock.Of<IAmazonS3>(), store.Object)
                .GetImage(ImageRequest("caller", "r-1"), new TestLambdaContext());

            store.Verify(s => s.GetThumbnailPathAsync("caller", "r-1"), Times.Once);
        }

        [Theory]
        [InlineData("")]
        [InlineData(null)]
        public async Task GetImage_Without_A_User_Is_Rejected(string sub)
        {
            var request = sub is null
                ? new APIGatewayProxyRequest { RequestContext = new APIGatewayProxyRequest.ProxyRequestContext() }
                : ImageRequest(sub, "r-1");

            var response = await new Functions(Mock.Of<IAmazonS3>(), Mock.Of<IReceiptImageStore>())
                .GetImage(request, new TestLambdaContext());

            Assert.Equal(405, response.StatusCode);
        }

        [Fact]
        public async Task GetImage_Without_A_Receipt_Id_Is_NotFound_Not_A_Crash()
        {
            var response = await new Functions(Mock.Of<IAmazonS3>(), Mock.Of<IReceiptImageStore>())
                .GetImage(ImageRequest("user-1", null), new TestLambdaContext());

            Assert.Equal(404, response.StatusCode);
        }

        public static IEnumerable<object[]> ReceiptDocuments => new[]
        {
            new object[] { null, null },
            new object[] { new BsonDocument("_id", "r"), null },
            new object[] { new BsonDocument("image", BsonNull.Value), null },
            new object[] { new BsonDocument("image", new BsonDocument("thumbnail", BsonNull.Value)), null },
            new object[] { new BsonDocument("image", new BsonDocument("thumbnail", "")), null },
            new object[] { new BsonDocument("image", new BsonDocument { { "path", "p" }, { "thumbnail", "t/k.jpeg" } }), "t/k.jpeg" },
        };

        [Theory]
        [MemberData(nameof(ReceiptDocuments))]
        public void ThumbnailPathOf_Tolerates_Missing_Or_Null_Image_Fields(BsonDocument receipt, string expected)
        {
            Assert.Equal(expected, MongoReceiptImageStore.ThumbnailPathOf(receipt));
        }
    }

}
