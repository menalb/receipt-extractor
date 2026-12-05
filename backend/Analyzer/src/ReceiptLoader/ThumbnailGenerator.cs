using Amazon.Lambda.Core;
using Amazon.S3;
using Amazon.S3.Model;
using NetVips;
using System;
using System.IO;
using System.Threading.Tasks;

namespace ReceiptLoader
{
    /// <summary>
    /// Writes a 200x200 grayscale JPEG thumbnail of an uploaded receipt photo to the thumbnail bucket,
    /// using libvips (NetVips): it shrinks while decoding, so a large phone photo stays cheap in memory.
    /// </summary>
    public class ThumbnailGenerator
    {
        public const int ThumbnailSize = 200;

        // Uploads are user-supplied. Bound the work before decoding pixels: S3 object size, then the
        // pixel count from the header (a small PNG can declare huge dimensions).
        public const long MaxUploadBytes = 20 * 1024 * 1024;
        public const long MaxPixels = 50_000_000;

        private readonly IAmazonS3 _S3Client;

        static ThumbnailGenerator()
        {
            // Disable every libvips loader/saver flagged as untrusted (e.g. ImageMagick, MATLAB, FITS)
            // for the whole process, on top of the JPEG/PNG-only allowlist below.
            NetVips.NetVips.BlockUntrusted = true;
        }

        public ThumbnailGenerator(IAmazonS3 s3Client)
        {
            _S3Client = s3Client;
        }

        public async Task Generate(GetObjectResponse s3Object, string destinationBucketName)
        {
            byte[] thumbnail;
            using (var s3ObjectStream = s3Object.ResponseStream)
            {
                if (s3Object.ContentLength > MaxUploadBytes)
                {
                    Skip(s3Object.Key, $"{s3Object.ContentLength} bytes is over the {MaxUploadBytes} byte limit");
                    return;
                }

                using var buffer = new MemoryStream();
                await s3ObjectStream.CopyToAsync(buffer);
                if (buffer.Length > MaxUploadBytes)
                {
                    Skip(s3Object.Key, $"{buffer.Length} bytes is over the {MaxUploadBytes} byte limit");
                    return;
                }

                // Don't fail the invocation for a bad image: Textract has already been started for this
                // upload, and a throw here makes S3's async retries start duplicate analysis jobs.
                var (result, reason) = BuildThumbnail(buffer.ToArray());
                if (result is null)
                {
                    Skip(s3Object.Key, reason);
                    return;
                }
                thumbnail = result;
            }

            await StoreThumbnail(destinationBucketName, s3Object.Key, new MemoryStream(thumbnail));
        }

        /// <summary>Returns the JPEG bytes, or null and the reason the image was rejected.</summary>
        public static (byte[] Jpeg, string Reason) BuildThumbnail(byte[] image)
        {
            if (!IsJpegOrPng(image))
            {
                return (null, "not a JPEG/PNG");
            }

            try
            {
                // Header-only: libvips reads pixels lazily, so this doesn't decode the image.
                using (var header = Image.NewFromBuffer(image, access: Enums.Access.Sequential))
                {
                    if ((long)header.Width * header.Height > MaxPixels)
                    {
                        return (null, $"{header.Width}x{header.Height} is over the {MaxPixels} pixel limit");
                    }
                }

                // Fill the square and centre-crop (no stretching), honouring the EXIF orientation.
                using var thumbnail = Image.ThumbnailBuffer(
                    image, ThumbnailSize, height: ThumbnailSize, crop: Enums.Interesting.Centre);
                using var gray = thumbnail.Colourspace(Enums.Interpretation.Bw);

                return (gray.JpegsaveBuffer(q: 80, keep: Enums.ForeignKeep.None), null);
            }
            catch (VipsException e)
            {
                return (null, $"unreadable image ({e.Message.Split('\n')[0]})");
            }
        }

        // Explicit allowlist by magic bytes rather than trusting the key's extension or Content-Type.
        private static bool IsJpegOrPng(byte[] image)
        {
            if (image.Length < 8)
            {
                return false;
            }

            var isJpeg = image[0] == 0xFF && image[1] == 0xD8 && image[2] == 0xFF;
            var isPng = image[0] == 0x89 && image[1] == 0x50 && image[2] == 0x4E && image[3] == 0x47 &&
                        image[4] == 0x0D && image[5] == 0x0A && image[6] == 0x1A && image[7] == 0x0A;
            return isJpeg || isPng;
        }

        private static void Skip(string key, string reason) =>
            LambdaLogger.Log($"----> Thumbnail skipped for {key}: {reason}");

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
