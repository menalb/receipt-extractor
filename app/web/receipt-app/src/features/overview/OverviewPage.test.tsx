import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'
import { summary } from '@/test/fixtures'
import { renderRoute } from '@/test/render'
import { API, server } from '@/test/server'
import { OverviewPage } from './OverviewPage'

const receipts = [
  summary({ id: 'coop-1', shop: 'Coop', tags: ['shop'], total: 40, day: '2026-11-03' }),
  summary({ id: 'coop-2', shop: 'coop', tags: ['shop'], total: 20, day: '2026-11-20' }),
  summary({ id: 'bar', shop: 'Bar Centrale', tags: ['bar'], total: 3.5, day: '2026-11-05' }),
  summary({ id: 'pharma', shop: 'Farmacia', tags: ['pharmacy'], total: 50, day: '2026-10-10' }),
]

function mockApi() {
  const requests: URL[] = []
  server.use(
    http.get(`${API}/receipts`, ({ request }) => {
      requests.push(new URL(request.url))
      return HttpResponse.json({ receipts })
    }),
  )
  return requests
}

const render = (url = '/?month=2026-11') =>
  renderRoute(<OverviewPage />, { path: '/', url, extraRoutes: [{ path: '/receipts', element: <p>Receipts</p> }] })

const money = (text: string) => new RegExp(text.replace('.', '[.,]'))

describe('OverviewPage', () => {
  it('announces loading as a status', async () => {
    mockApi()
    render()
    expect(screen.getByRole('status')).toHaveTextContent('Loading overview…')
    await screen.findByText(/Spent in November 2026/)
  })


  it('asks once for the 12 months ending with the selected month', async () => {
    const requests = mockApi()
    render()
    await screen.findByText(/Spent in November 2026/)
    expect(requests.map((r) => r.search)).toEqual(['?from=2025-12-01&to=2026-12-01'])
  })

  it("shows the month's total, its change vs the previous month, count and average", async () => {
    mockApi()
    render()
    const hero = (await screen.findByText(/Spent in November 2026/)).parentElement!
    expect(hero).toHaveTextContent(money('63.50'))
    expect(hero).toHaveTextContent(money('13.50'))
    expect(hero).toHaveTextContent('(+27%)')
    expect(hero).toHaveTextContent('vs October')
    expect(screen.getByText('Receipts').nextSibling).toHaveTextContent('3')
    expect(screen.getByText('Average receipt').nextSibling).toHaveTextContent(money('21.17'))
    // Label and value are associated as a description list (WCAG 1.3.1).
    expect(screen.getAllByRole('term').map((t) => t.textContent)).toEqual([
      'Spent in November 2026',
      'Receipts',
      'Average receipt',
    ])
    expect(screen.getByText('Receipts').nextSibling).toHaveRole('definition')
  })

  it('breaks the month down by tag and by shop, merging the same shop', async () => {
    mockApi()
    render()
    const byTag = within(await screen.findByRole('list', { name: 'Spent by tag' }))
    expect(byTag.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      expect.stringMatching(/^Shop2 receipts.*60/),
      expect.stringMatching(/^Bar1 receipt.*3[.,]50/),
    ])
    const shops = within(screen.getByRole('list', { name: 'Top shops' }))
    expect(shops.getAllByRole('listitem')[0]).toHaveTextContent(/Coop2 receipts.*60/)
  })

  it('lists the latest receipts of the month and links to all of them', async () => {
    mockApi()
    render()
    const latest = within(await screen.findByRole('region', { name: 'Latest receipts' }))
    expect(latest.getAllByRole('button').map((b) => b.textContent)).toEqual([
      expect.stringContaining('coop'),
      expect.stringContaining('Bar Centrale'),
      expect.stringContaining('Coop'),
    ])
    expect(latest.getByRole('link', { name: /See all/ })).toHaveAttribute('href', '/receipts?month=2026-11')
  })

  it('steps to the previous month', async () => {
    const requests = mockApi()
    const user = userEvent.setup()
    render()
    await screen.findByText(/Spent in November 2026/)
    await user.click(screen.getByRole('button', { name: 'Previous month' }))
    expect(await screen.findByText(/Spent in October 2026/)).toBeInTheDocument()
    await waitFor(() => expect(requests.at(-1)?.search).toBe('?from=2025-11-01&to=2026-11-01'))
    expect(screen.getByText('Receipts').nextSibling).toHaveTextContent('1')
  })

  it('has the monthly totals as a table for screen readers', async () => {
    mockApi()
    render()
    const table = within(await screen.findByRole('table', { name: 'Spent per month' }))
    expect(table.getAllByRole('row')).toHaveLength(12)
    expect(table.getByRole('row', { name: /October 2026/ })).toHaveTextContent(money('50.00'))
  })
})
