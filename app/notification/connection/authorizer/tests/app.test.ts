import type { APIGatewayRequestAuthorizerEvent, Context } from 'aws-lambda';

const mockVerify = jest.fn();
jest.mock('aws-jwt-verify', () => ({
    CognitoJwtVerifier: { create: jest.fn(() => ({ verify: mockVerify })) },
}));

process.env.USER_POOL_ID = 'eu-west-1_test';
process.env.APP_CLIENT_IDS = 'react-client, blazor-client';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { lambdaHandler } = require('../app');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const verifierOptions = require('aws-jwt-verify').CognitoJwtVerifier.create.mock.calls[0][0];

const methodArn = 'arn:aws:execute-api:eu-west-1:123456789012:api/prod/$connect';

const invoke = (queryStringParameters: Record<string, string> | null) =>
    lambdaHandler(
        { type: 'REQUEST', methodArn, queryStringParameters } as unknown as APIGatewayRequestAuthorizerEvent,
        {} as Context,
        () => undefined,
    );

describe('WebSocket authorizer', () => {
    let log: jest.SpyInstance;

    beforeEach(() => {
        mockVerify.mockReset();
        log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    });

    afterEach(() => log.mockRestore());

    it('allows a valid token and exposes the sub as userId', async () => {
        mockVerify.mockResolvedValue({ sub: 'user-123' });

        const result = await invoke({ idToken: 'good-token' });

        expect(mockVerify).toHaveBeenCalledWith('good-token');
        expect(result.principalId).toBe('user-123');
        expect(result.context).toEqual({ userId: 'user-123' });
        expect(result.policyDocument.Statement).toEqual([
            { Action: 'execute-api:Invoke', Effect: 'Allow', Resource: methodArn },
        ]);
    });

    it('accepts id tokens of every configured app client, and only id tokens', () => {
        expect(verifierOptions).toEqual({
            userPoolId: 'eu-west-1_test',
            tokenUse: 'id',
            clientId: ['react-client', 'blazor-client'],
        });
    });

    it.each(['', ' , '])('refuses to start without any client id (%p)', (value) => {
        const previous = process.env.APP_CLIENT_IDS;
        process.env.APP_CLIENT_IDS = value;
        try {
            jest.isolateModules(() => {
                expect(() => require('../app')).toThrow('APP_CLIENT_IDS');
            });
        } finally {
            process.env.APP_CLIENT_IDS = previous;
        }
    });

    it('denies an invalid token', async () => {
        mockVerify.mockRejectedValue(new Error('Token expired'));

        const result = await invoke({ idToken: 'bad-token' });

        expect(result.principalId).toBe('*');
        expect(result.policyDocument.Statement[0]).toMatchObject({ Effect: 'Deny' });
    });

    it.each([null, {}])('denies without calling the verifier when idToken is missing (%p)', async (qs) => {
        const result = await invoke(qs as Record<string, string> | null);

        expect(mockVerify).not.toHaveBeenCalled();
        expect(result.policyDocument.Statement[0]).toMatchObject({ Effect: 'Deny' });
    });

    it('never logs the token', async () => {
        mockVerify.mockRejectedValue(new Error('nope'));

        await invoke({ idToken: 'secret-token-value' });

        expect(JSON.stringify(log.mock.calls)).not.toContain('secret-token-value');
    });
});
