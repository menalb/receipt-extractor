using Amazon.Lambda.Core;
using Amazon.S3;
using Amazon.S3.Model;
using SixLabors.ImageSharp;
using SixLabors.ImageSharp.Formats;
using SixLabors.ImageSharp.Formats.Jpeg;
using SixLabors.ImageSharp.Formats.Png;
using SixLabors.ImageSharp.Processing;
using System;
using System.IO;
using System.Threading.Tasks;

namespace ReceiptLoader
{
    public class ThumbnailGenerator
    {
        private readonly IAmazonS3 _S3Client;

        public ThumbnailGenerator(IAmazonS3 s3Client)
        {
            _S3Client = s3Client;
        }

        // Decode only JPEG/PNG and skip metadata (EXIF/ICC/XMP). ImageSharp 3.1.x has unpatched advisories in
        // TIFF decoding/encoding and ICC profile parsing (fixed only in 3.2.0+, which needs a commercial licence
        // key to build); restricting formats and skipping metadata keeps those code paths unreachable from an upload.
        private static readonly DecoderOptions SafeDecoderOptions = new()
        {
            Configuration = new Configuration(new JpegConfigurationModule(), new PngConfigurationModule()),
            SkipMetadata = true
        };

        public async Task Generate(GetObjectResponse s3Object, string destinationBucketName)
        {
            using (var s3ObjectStream = s3Object.ResponseStream)
            {
                Stream thumbnail;
                try
                {
                    thumbnail = BuildThumbnail(s3ObjectStream);
                }
                catch (UnknownImageFormatException)
                {
                    // Don't fail the invocation: Textract has already been started for this upload, and a
                    // throw here makes S3's async retries start duplicate analysis jobs.
                    LambdaLogger.Log($"----> Thumbnail skipped, not a JPEG/PNG: {s3Object.Key}");
                    return;
                }
                await StoreThumbnail(destinationBucketName, s3Object.Key, thumbnail);
            }
        }

        private static Stream BuildThumbnail(Stream s3ObjectStream)
        {
            var imageStream = new MemoryStream();

            using var image = Image.Load(SafeDecoderOptions, s3ObjectStream);
            // Create B&W thumbnail
            image.Mutate(ctx => ctx.Grayscale().Resize(200, 200));
            image.Save(imageStream, new JpegEncoder());
            imageStream.Seek(0, SeekOrigin.Begin);
            return imageStream;
        }

        public static string GetThumbnailPath(string objectPath)
        {
            string sub;
            if (objectPath.EndsWith("/"))
            {
                sub = objectPath.Substring(0, objectPath.Length - 1);
            }
            else
            {
                sub = objectPath;
            }
            var lastSlashIndex = sub.LastIndexOf("/");
            var prefix = sub.Substring(0, lastSlashIndex);
            var fileName = sub.Substring(lastSlashIndex + 1);
            var date = DateTime.UtcNow;
            // Creating a new S3 ObjectKey for the thumbnails
            return $"{prefix}/{date.Year}/{date.Month}/{fileName}";
        }

        private async Task StoreThumbnail(string bucketName, string objectPath, Stream imageStream)
        {
            var thumbnailObjectKey = GetThumbnailPath(objectPath);

            LambdaLogger.Log("----> Thumbnail file Key: " + thumbnailObjectKey);

            await _S3Client.PutObjectAsync(new PutObjectRequest
            {
                BucketName = bucketName,
                Key = thumbnailObjectKey,
                InputStream = imageStream
            });
        }
    }
}
