using System;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using Amazon.S3;
using Amazon.S3.Model;
using Moq;
using SixLabors.ImageSharp;
using SixLabors.ImageSharp.PixelFormats;
using Xunit;

namespace ReceiptLoader.Tests
{
    public class ThumbnailGeneratorTest
    {
        private readonly Mock<IAmazonS3> _s3 = new();
        private PutObjectRequest _stored;

        public ThumbnailGeneratorTest()
        {
            _s3.Setup(s => s.PutObjectAsync(It.IsAny<PutObjectRequest>(), It.IsAny<CancellationToken>()))
                .Callback<PutObjectRequest, CancellationToken>((r, _) => _stored = r)
                .ReturnsAsync(new PutObjectResponse());
        }

        private static GetObjectResponse S3Object(string key, Stream content) =>
            new() { Key = key, ResponseStream = content };

        [Fact]
        public async Task Stores_A_200x200_Jpeg_Under_The_Dated_Thumbnail_Key()
        {
            var png = new MemoryStream();
            using (var image = new Image<Rgba32>(640, 480)) image.SaveAsPng(png);
            png.Position = 0;

            await new ThumbnailGenerator(_s3.Object).Generate(S3Object("user-1/receipt.png", png), "thumbs");

            Assert.NotNull(_stored);
            Assert.Equal("thumbs", _stored.BucketName);
            Assert.Equal(ThumbnailGenerator.GetThumbnailPath("user-1/receipt.png"), _stored.Key);

            var format = Image.DetectFormat(_stored.InputStream);
            Assert.Equal("JPEG", format.Name);
            _stored.InputStream.Position = 0;
            var info = Image.Identify(_stored.InputStream);
            Assert.Equal((200, 200), (info.Width, info.Height));
        }

        [Fact]
        public async Task Skips_Formats_Other_Than_Jpeg_And_Png_Without_Throwing()
        {
            var gif = new MemoryStream();
            using (var image = new Image<Rgba32>(10, 10)) image.SaveAsGif(gif);
            gif.Position = 0;

            await new ThumbnailGenerator(_s3.Object).Generate(S3Object("user-1/receipt.gif", gif), "thumbs");

            Assert.Null(_stored);
        }

        [Fact]
        public void The_Thumbnail_Path_Keeps_The_User_Prefix_And_Adds_Year_And_Month()
        {
            var now = DateTime.UtcNow;

            Assert.Equal($"user-1/{now.Year}/{now.Month}/receipt.jpg", ThumbnailGenerator.GetThumbnailPath("user-1/receipt.jpg"));
        }
    }
}
