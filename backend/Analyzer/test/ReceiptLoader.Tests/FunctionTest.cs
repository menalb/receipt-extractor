using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;

using Xunit;
using Amazon.Lambda;
using Amazon.Lambda.Core;
using Amazon.Lambda.TestUtilities;
using Amazon.Lambda.S3Events;

using Amazon;
using Amazon.S3;
using Amazon.S3.Model;
using Amazon.S3.Util;

using ReceiptLoader;

namespace ReceiptLoader.Tests
{
    public class FunctionTest
    {
        // Stale SAM starter-template test: predates the real Function implementation
        // (Textract/DynamoDB/SNS) and no longer compiles against its current constructor/signature
        // (it also hits live AWS S3 in us-west-2 rather than mocking anything). Commented out rather
        // than deleted so the original shape is still here for reference. Needs a real rewrite with
        // mocked IAmazonS3/IAmazonDynamoDB/IAmazonTextract/IAmazonSimpleNotificationService.
        //
        // [Fact]
        // public async Task TestS3EventLambdaFunction()
        // {
        //     IAmazonS3 s3Client = new AmazonS3Client(RegionEndpoint.USWest2);
        //
        //     var bucketName = "lambda-ReceiptLoader-".ToLower() + DateTime.Now.Ticks;
        //     var key = "text.txt";
        //
        //     // Create a bucket an object to setup a test data.
        //     await s3Client.PutBucketAsync(bucketName);
        //     try
        //     {
        //         await s3Client.PutObjectAsync(new PutObjectRequest
        //         {
        //             BucketName = bucketName,
        //             Key = key,
        //             ContentBody = "sample data"
        //         });
        //
        //         // Setup the S3 event object that S3 notifications would create with the fields used by the Lambda function.
        //         var s3Event = new S3Event
        //         {
        //             Records = new List<S3EventNotification.S3EventNotificationRecord>
        //             {
        //                 new S3EventNotification.S3EventNotificationRecord
        //                 {
        //                     S3 = new S3EventNotification.S3Entity
        //                     {
        //                         Bucket = new S3EventNotification.S3BucketEntity {Name = bucketName },
        //                         Object = new S3EventNotification.S3ObjectEntity {Key = key }
        //                     }
        //                 }
        //             }
        //         };
        //
        //         // Invoke the lambda function and confirm the content type was returned.
        //         var function = new Function(s3Client);
        //         var contentType = await function.FunctionHandler(s3Event, null);
        //
        //         Assert.Equal("text/plain", contentType);
        //
        //     }
        //     finally
        //     {
        //         // Clean up the test data
        //         await AmazonS3Util.DeleteS3BucketWithObjectsAsync(s3Client, bucketName);
        //     }
        // }
    }
}
