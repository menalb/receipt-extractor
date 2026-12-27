using System.Runtime.CompilerServices;
using MongoDB.Driver;
using ReceiptApp.Images.Functions;
using Xunit;

namespace ReceiptApp.Images.Functions.Tests;

public class MongoAwsAuthenticationTests
{
    [Theory]
    [InlineData("mongodb://localhost/?authSource=%24external&authMechanism=MONGODB-AWS")]
    [InlineData("mongodb://user:password@localhost/?authSource=admin")]
    public void Client_accepts_both_iam_and_password_connection_strings(string connectionString)
    {
        RuntimeHelpers.RunClassConstructor(typeof(MongoReceiptImageStore).TypeHandle);

        using var client = new MongoClient(connectionString);

        Assert.NotNull(client.Settings.Credential);
    }
}
