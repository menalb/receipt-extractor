import { config } from '@/config'

export class ApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

export type TokenProvider = () => string | undefined

/**
 * Thin fetch wrapper for the REST API: adds the Cognito id_token as Bearer (that's what the
 * API Gateway Cognito authorizer validates), parses JSON and turns non-2xx into ApiError.
 */
export function createApiClient(getIdToken: TokenProvider, baseUrl: string = config.apiUrl) {
  async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const token = getIdToken()
    if (!token) {
      throw new ApiError(401, 'Not signed in')
    }

    const response = await fetch(`${baseUrl}/${path.replace(/^\//, '')}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })

    if (!response.ok) {
      throw new ApiError(response.status, `${method} ${path} failed (${response.status})`)
    }

    const text = await response.text()
    return (text ? JSON.parse(text) : undefined) as T
  }

  return {
    get: <T>(path: string) => request<T>('GET', path),
    post: (path: string, body: unknown) => request<void>('POST', path, body),
    put: (path: string, body: unknown) => request<void>('PUT', path, body),
    delete: (path: string) => request<void>('DELETE', path),
  }
}

export type ApiClient = ReturnType<typeof createApiClient>
