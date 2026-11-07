using Amazon.Lambda.APIGatewayEvents;
using System.Collections.Generic;
using System.Net;

namespace ReceiptQueries.HttpUtils
{
    internal class ApiGatewayResponse
    {
        public static APIGatewayProxyResponse OK(string body = null) => BuildResponse(HttpStatusCode.OK, body);
        public static APIGatewayProxyResponse NotFound() => BuildResponse(HttpStatusCode.NotFound);
        public static APIGatewayProxyResponse MethodNotAllowed() => BuildResponse(HttpStatusCode.MethodNotAllowed);
        public static APIGatewayProxyResponse BadRequest() => BuildResponse(HttpStatusCode.BadRequest);
        public static APIGatewayProxyResponse BuildResponse(HttpStatusCode statusCode, string body = null) => new()
        {
            StatusCode = (int)statusCode,
            Body = body,
            Headers = new Dictionary<string, string>
            {
                { "Content-Type", "application/json" },
                { "Access-Control-Allow-Origin", "*" },
                { "Access-Control-Allow-Methods", "*" },
            }
        };
    }
}
