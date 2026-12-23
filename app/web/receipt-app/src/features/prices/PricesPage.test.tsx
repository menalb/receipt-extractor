import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it } from 'vitest'
import type { ItemPriceLine, ItemSpelling } from '@/api/types'
import { renderRoute } from '@/test/render'
import { API, server } from '@/test/server'
import { PricesPage } from './PricesPage'
import { PRICE_TRACKER_KEY } from './usePriceTrackerPrefs'

const spellings: ItemSpelling[] = [
  { key: 'CAFFE', count: 5, min_unit_price: 1.2, max_unit_price: 1.4, last_day: '2026-02-13' },
  { key: 'CAFFE ORZO', count: 1, min_unit_price: 1.5, max_unit_price: 1.5, last_day: '2025-03-01' },
]

const line = (receipt_id: string, day: string, unit_price: number, overrides: Partial<ItemPriceLine> = {}): ItemPriceLine => ({
  receipt_id,
  day,
  shop: 'Bar Uno',
  raw_name: 'CAFFE',
  key: 'CAFFE',
  quantity: 1,
  unit_price,
  line_price: unit_price,
  ambiguous: false,
  ...overrides,
})

const lines = [
  line('r1', '2024-01-10', 1.2),
  line('r2', '2024-03-10', 1.2),
  line('r3', '2024-06-17', 1.3),
  line('r4', '2024-09-01', 1.3),
  line('r5', '2026-02-13', 1.4, { raw_name: 'CAFFE 1.40', line_price: 5.6, quantity: 4 }),
  line('r6', '2025-01-05', 101.4, { raw_name: 'CAFFE', line_price: 101.4 }),
]

function mockApi({ searchFails = false } = {}) {
  const priceRequests: URL[] = []
  server.use(
    http.get(`${API}/items/search`, () =>
      searchFails ? new HttpResponse(null, { status: 500 }) : HttpResponse.json({ spellings }),
    ),
    http.get(`${API}/items/prices`, ({ request }) => {
      const url = new URL(request.url)
      priceRequests.push(url)
      const keys = url.searchParams.getAll('key')
      return HttpResponse.json({ lines: lines.filter((l) => keys.includes(l.key)) })
    }),
  )
  return priceRequests
}

const render = (url = '/prices?q=caff') =>
  renderRoute(<PricesPage />, { path: '/prices', url, extraRoutes: [{ path: '/receipts', element: <p>Receipts</p> }] })

describe('PricesPage', () => {
  beforeEach(() => localStorage.clear())

  it('asks for at least two letters before searching', () => {
    mockApi()
    render('/prices')
    expect(screen.getByRole('heading', { level: 1, name: 'Prices' })).toBeInTheDocument()
    expect(screen.getByText(/at least two letters/)).toBeInTheDocument()
  })

  it('searches from the box and lists the spellings', async () => {
    mockApi()
    render('/prices')

    await userEvent.type(screen.getByRole('searchbox', { name: 'Item' }), 'caff')

    const caffe = await screen.findByRole('checkbox', { name: 'CAFFE' })
    expect(caffe).not.toBeChecked()
    expect(caffe).toHaveAccessibleDescription(/5 lines · €1[.,]20–€1[.,]40 · last 13 Feb 2026/)
    expect(screen.getByRole('checkbox', { name: 'CAFFE ORZO' })).toBeInTheDocument()
  })

  it('shows price changes and excluded lines for the ticked spellings', async () => {
    const priceRequests = mockApi()
    render()

    await userEvent.click(await screen.findByRole('checkbox', { name: 'CAFFE' }))

    expect(priceRequests.at(-1)?.searchParams.getAll('key')).toEqual(['CAFFE'])
    const changes = await screen.findByRole('region', { name: 'Price changes' })
    const items = within(changes).getAllByRole('link')
    expect(items.map((i) => i.textContent)).toEqual([
      expect.stringMatching(/1[.,]30.*to.*1[.,]40.*on 13 Feb 2026 at Bar Uno\+8%/),
      expect.stringMatching(/1[.,]20.*to.*1[.,]30.*on 17 Jun 2024 at Bar Uno\+8%/),
    ])
    expect(items[0]).toHaveAttribute('href', '/receipts?month=2026-02&receipt=r5')

    // The €101.40 misread is left out, and can be included.
    expect(screen.getByRole('heading', { name: 'Excluded (1)' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Show' }))
    expect(screen.getByText(/Far from the usual price/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Hide' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Include' }))
    expect(screen.queryByRole('heading', { name: /Excluded/ })).not.toBeInTheDocument()
  })

  it('remembers the ticked spellings and included lines for the next visit', async () => {
    mockApi()
    const first = render()
    await userEvent.click(await screen.findByRole('checkbox', { name: 'CAFFE' }))
    first.unmount()

    expect(JSON.parse(localStorage.getItem(PRICE_TRACKER_KEY)!)).toEqual({ CAFF: { keys: ['CAFFE'], included: [] } })

    render()
    expect(await screen.findByRole('checkbox', { name: 'CAFFE' })).toBeChecked()
    expect(await screen.findByRole('region', { name: 'Price changes' })).toBeInTheDocument()
  })

  it('lists lines from undated receipts as excluded instead of crashing', async () => {
    const cappuccino: ItemSpelling = { key: 'CAPPUCCINO', count: 3, min_unit_price: 1.5, max_unit_price: 1.6, last_day: null }
    server.use(
      http.get(`${API}/items/search`, () => HttpResponse.json({ spellings: [cappuccino] })),
      http.get(`${API}/items/prices`, () =>
        HttpResponse.json({
          lines: [
            line('c0', null as unknown as string, 1.5, { key: 'CAPPUCCINO', raw_name: 'CAPPUCCINO', shop: null }),
            line('c1', '2025-01-10', 1.5, { key: 'CAPPUCCINO', raw_name: 'CAPPUCCINO' }),
            line('c2', '2025-06-10', 1.6, { key: 'CAPPUCCINO', raw_name: 'CAPPUCCINO' }),
          ],
        }),
      ),
    )
    render('/prices?q=capp')

    const checkbox = await screen.findByRole('checkbox', { name: 'CAPPUCCINO' })
    expect(checkbox).toHaveAccessibleDescription(/^3 lines · €1[.,]50–€1[.,]60$/)
    await userEvent.click(checkbox)

    expect(await screen.findByRole('heading', { name: 'Excluded (1)' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Show' }))
    expect(screen.getByText(/No date on the receipt/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open receipt' })).toHaveAttribute('href', '/receipt/c0')
    expect(screen.queryByRole('button', { name: 'Include' })).not.toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Price changes' })).toHaveTextContent(/1[.,]50.*1[.,]60.*10 Jun 2025/)
  })

  it('shows the most frequent spellings first, the rest on request', async () => {
    const many: ItemSpelling[] = Array.from({ length: 12 }, (_, i) => ({ ...spellings[0], key: `CAFFE ${i}`, count: 12 - i }))
    server.use(http.get(`${API}/items/search`, () => HttpResponse.json({ spellings: many })))
    localStorage.setItem(PRICE_TRACKER_KEY, JSON.stringify({ CAFF: { keys: ['CAFFE 11'], included: [] } }))
    server.use(http.get(`${API}/items/prices`, () => HttpResponse.json({ lines: [] })))
    render()

    await screen.findByRole('checkbox', { name: 'CAFFE 0' })
    expect(screen.getAllByRole('checkbox')).toHaveLength(9) // top 8 + the ticked one
    await userEvent.click(screen.getByRole('button', { name: 'Show all 12' }))
    expect(screen.getAllByRole('checkbox')).toHaveLength(12)
    expect(screen.getByRole('button', { name: 'Show fewer' })).toHaveAttribute('aria-expanded', 'true')
  })

  it('announces loading as a status', async () => {
    mockApi()
    render()
    expect(screen.getByRole('status')).toHaveTextContent('Searching your items…')
    await screen.findByRole('checkbox', { name: 'CAFFE' })
  })

  it('offers a retry when the search fails', async () => {
    mockApi({ searchFails: true })
    render()

    expect(await screen.findByText("Couldn't search your items.")).toBeInTheDocument()
    mockApi()
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'CAFFE' })).toBeInTheDocument())
  })
})
