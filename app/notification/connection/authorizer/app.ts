// WebSocket $connect authorizer: validates the Cognito id_token the SPA passes as ?idToken=
// and, on success, puts the user's sub into the authorizer context as `userId`.

import { APIGatewayAuthorizerResult, APIGatewayRequestAuthorizerHandler } from 'aws-lambda';
import { CognitoJwtVerifier } from 'aws-jwt-verify';

const requireEnv = (name: string): string => {
    const value = process.env[name];
    if (!value) {
        throw new Error(`Missing required environment variable ${name}`);
    }
    return value;
};

// Comma-separated: every web app that opens the socket signs in with its own Cognito app client.
const clientIds = requireEnv('APP_CLIENT_IDS')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);
if (clientIds.length === 0) {
    throw new Error('APP_CLIENT_IDS contains no client id');
}

// Created once per execution environment so the JWKS it downloads is cached across invocations.
const verifier = CognitoJwtVerifier.create({
    userPoolId: requireEnv('USER_POOL_ID'),
    tokenUse: 'id',
    clientId: clientIds,
});

export const lambdaHandler: APIGatewayRequestAuthorizerHandler = async (event) => {
    // Never log the event, the token or its payload: the event carries the id_token in its
    // query string (?idToken=), and a logged token can be replayed until it expires.
    console.log('Authorizing', event.methodArn);

    const encodedToken = event.queryStringParameters?.idToken;
    if (!encodedToken) {
        console.log('No idToken in query string');
        return denyAllPolicy();
    }

    try {
        const payload = await verifier.verify(encodedToken);
        console.log('Token is valid for sub:', payload.sub);
        return allowPolicy(event.methodArn, payload.sub);
    } catch (error) {
        console.log('Token invalid', error instanceof Error ? error.message : String(error));
        return denyAllPolicy();
    }
};

const denyAllPolicy = (): APIGatewayAuthorizerResult => ({
    principalId: '*',
    policyDocument: {
        Version: '2012-10-17',
        Statement: [
            {
                Action: '*',
                Effect: 'Deny',
                Resource: '*',
            },
        ],
    },
});

const allowPolicy = (methodArn: string, sub: string): APIGatewayAuthorizerResult => ({
    principalId: sub,
    policyDocument: {
        Version: '2012-10-17',
        Statement: [
            {
                Action: 'execute-api:Invoke',
                Effect: 'Allow',
                Resource: methodArn,
            },
        ],
    },
    context: {
        userId: sub,
    },
});
