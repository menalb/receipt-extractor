using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Amazon.S3;
using Amazon.S3.Model;
using Moq;
using NetVips;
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

        private Task Generate(string key, byte[] content, long? contentLength = null) =>
            new ThumbnailGenerator(_s3.Object).Generate(
                new GetObjectResponse
                {
                    Key = key,
                    ResponseStream = new MemoryStream(content),
                    ContentLength = contentLength ?? content.Length
                },
                "thumbs");

        // A colourful landscape photo stand-in, with EXIF-style metadata attached.
        private static byte[] Photo(int width, int height, Func<Image, byte[]> save)
        {
            using var red = Image.Black(width, height) + new[] { 200, 30, 30 };
            using var withMeta = red.Mutate(m =>
            {
                m.Set(GValue.GStrType, "exif-ifd0-Artist", "someone");
                m.Set(GValue.GIntType, "orientation", 1);
            });
            return save(withMeta);
        }

        [Fact]
        public async Task Stores_A_Square_Grayscale_Jpeg_Under_The_Dated_Thumbnail_Key()
        {
            await Generate("user-1/receipt.jpeg", Photo(640, 480, i => i.JpegsaveBuffer()));

            Assert.NotNull(_stored);
            Assert.Equal("thumbs", _stored.BucketName);
            Assert.Equal(ThumbnailGenerator.GetThumbnailPath("user-1/receipt.jpeg"), _stored.Key);

            var bytes = ((MemoryStream)_stored.InputStream).ToArray();
            using var thumbnail = Image.NewFromBuffer(bytes);
            Assert.Equal("jpegload_buffer", thumbnail.Get("vips-loader"));
            Assert.Equal((200, 200), (thumbnail.Width, thumbnail.Height));
            Assert.Equal(1, thumbnail.Bands);
        }

        [Fact]
        public async Task Accepts_Png_Too()
        {
            await Generate("user-1/receipt.png", Photo(300, 900, i => i.PngsaveBuffer()));

            Assert.NotNull(_stored);
        }

        [Fact]
        public void Strips_All_Metadata_From_The_Thumbnail()
        {
            var input = Photo(640, 480, i => i.JpegsaveBuffer());
            using (var original = Image.NewFromBuffer(input))
            {
                Assert.Contains(original.GetFields(), f => f.StartsWith("exif"));
            }

            var (jpeg, _) = ThumbnailGenerator.BuildThumbnail(input);

            using var thumbnail = Image.NewFromBuffer(jpeg);
            Assert.DoesNotContain(thumbnail.GetFields(), f => f.StartsWith("exif") || f == "icc-profile-data" || f == "xmp-data");
        }

        [Theory]
        [InlineData("GIF89a\u0001\u0000\u0001\u0000\u0000\u0000\u0000")]
        [InlineData("II*\u0000\u0008\u0000\u0000\u0000")]          // TIFF
        [InlineData("<svg xmlns=\"http://www.w3.org/2000/svg\"/>")]
        [InlineData("")]
        public async Task Skips_Anything_That_Is_Not_A_Jpeg_Or_Png_Without_Throwing(string content)
        {
            await Generate("user-1/receipt.bin", Encoding.Latin1.GetBytes(content));

            Assert.Null(_stored);
        }

        [Fact]
        public async Task Skips_A_Corrupt_Jpeg_Without_Throwing()
        {
            var corrupt = new byte[] { 0xFF, 0xD8, 0xFF, 0xE0 }.Concat(Enumerable.Repeat((byte)0x42, 500)).ToArray();

            await Generate("user-1/receipt.jpeg", corrupt);

            Assert.Null(_stored);
        }

        [Fact]
        public void Rejects_An_Image_Declaring_Too_Many_Pixels_Before_Decoding_It()
        {
            // ~56 MP of flat black compresses to a tiny PNG: the classic decompression-bomb shape.
            using var huge = Image.Black(8000, 7000);
            var png = huge.PngsaveBuffer(compression: 9);

            var (jpeg, reason) = ThumbnailGenerator.BuildThumbnail(png);

            Assert.Null(jpeg);
            Assert.Contains("pixel limit", reason);
        }

        [Fact]
        public async Task Skips_Uploads_Over_The_Size_Limit_Without_Reading_Them()
        {
            await Generate("user-1/receipt.jpeg", Photo(10, 10, i => i.JpegsaveBuffer()),
                contentLength: ThumbnailGenerator.MaxUploadBytes + 1);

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
