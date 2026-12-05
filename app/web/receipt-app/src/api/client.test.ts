import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'
import { API, server } from '@/test/server'
import { ApiError, createApiClient } from './client'

describe('api client', () => {
  it('sends the id_token as Bearer and parses JSON', async () => {
    let auth: string | null = null
    server.use(
      http.get(`${API}/receipts`, ({ request }) => {
        auth = request.headers.get('Authorization')
        return HttpResponse.json({ receipts: [] })
      }),
    )

    const result = await createApiClient(() => 'tok', API).get('receipts')

    expect(auth).toBe('Bearer tok')
    expect(result).toEqual({ receipts: [] })
  })

  it('sends JSON bodies and tolerates empty responses', async () => {
    let body: unknown
    server.use(
      http.put(`${API}/receipts/receipt/r-1`, async ({ request }) => {
        body = await request.json()
        return new HttpResponse(null, { status: 200 })
      }),
    )

    await createApiClient(() => 'tok', API).put('receipts/receipt/r-1', { day: '2026-11-05' })

    expect(body).toEqual({ day: '2026-11-05' })
  })

  it('turns non-2xx into ApiError with the status', async () => {
    server.use(http.get(`${API}/receipts/receipt/x`, () => new HttpResponse(null, { status: 404 })))

    await expect(createApiClient(() => 'tok', API).get('receipts/receipt/x')).rejects.toMatchObject({
      name: 'ApiError',
      status: 404,
    })
  })

  it('refuses to call the API without a token', async () => {
    await expect(createApiClient(() => undefined, API).get('receipts')).rejects.toBeInstanceOf(ApiError)
  })
})
