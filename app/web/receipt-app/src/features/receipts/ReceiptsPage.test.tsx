import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'
import { currentMonth, shiftMonth } from '@/lib/receipts'
import { details, summary } from '@/test/fixtures'
import { renderRoute } from '@/test/render'
import { API, server } from '@/test/server'
import { ReceiptsPage } from './ReceiptsPage'

const receipts = [
  summary({ id: 'coop', shop: 'Coop', tags: ['shop'], total: 42.1, day: '2026-11-03' }),
  summary({ id: 'bar', shop: 'Bar Centrale', tags: ['bar'], total: 3.5, day: '2026-11-05' }),
]

function mockApi() {
  const listRequests: URL[] = []
  server.use(
    http.get(`${API}/receipts`, ({ request }) => {
      listRequests.push(new URL(request.url))
      return HttpResponse.json({ receipts })
    }),
    http.get(`${API}/receipts/receipt/:id`, ({ params }) =>
      HttpResponse.json({ receipt: details({ id: String(params.id), shop: { ...details().shop!, name: 'Coop' } }) }),
    ),
  )
  return listRequests
}

const render = (url = '/receipts') =>
  renderRoute(<ReceiptsPage />, {
    path: '/receipts',
    url,
    extraRoutes: [{ path: '/receipt/:id', element: <p>Receipt page</p> }],
  })

describe('ReceiptsPage', () => {
  it('lists receipts newest first, grouped by month with its total', async () => {
    mockApi()
    render()
    const month = await screen.findByRole('region', { name: 'November 2026' })
    const rows = within(month).getAllByRole('button')
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringContaining('Bar Centrale'),
      expect.stringContaining('Coop'),
    ])
    expect(within(month).getByText(/45[.,]60/)).toBeInTheDocument()
  })

  it('asks the API for the last 30 days, or the chosen calendar month', async () => {
    const requests = mockApi()
    const user = userEvent.setup()
    render()
    await screen.findByText('Coop')
    expect(requests[0].searchParams.get('from')).toMatch(/^\d{4}-\d{2}-\d{2}$/)

    await user.type(screen.getByLabelText('Month'), '2026-02')
    await waitFor(() =>
      expect(requests.at(-1)?.search).toBe('?from=2026-02-01&to=2026-03-01'),
    )
  })

  it('steps back a month, and forward past the current month to the last 30 days', async () => {
    mockApi()
    const user = userEvent.setup()
    const { router } = render(`/receipts?month=${currentMonth()}`)
    await screen.findByText('Coop')

    await user.click(screen.getByRole('button', { name: 'Previous month' }))
    expect(router.state.location.search).toBe(`?month=${shiftMonth(currentMonth(), -1)}`)
    await user.click(screen.getByRole('button', { name: 'Next month' }))
    await user.click(screen.getByRole('button', { name: 'Next month' }))
    expect(router.state.location.search).toBe('')
    expect(screen.getByRole('button', { name: 'Next month' })).toBeDisabled()
  })

  it('says so when the period has no receipts', async () => {
    server.use(http.get(`${API}/receipts`, () => HttpResponse.json({ receipts: [] })))
    render()
    expect(await screen.findByText('No receipts in the last 30 days')).toBeInTheDocument()
    expect(screen.queryByLabelText('Search receipts')).not.toBeInTheDocument()
  })

  it('filters by search text', async () => {
    mockApi()
    const user = userEvent.setup()
    render()
    await screen.findByText('Coop')
    await user.type(screen.getByLabelText('Search receipts'), 'centrale')
    expect(screen.queryByText('Coop')).not.toBeInTheDocument()
    expect(screen.getByText('Bar Centrale')).toBeInTheDocument()
  })

  it('opens the selected receipt beside the list on desktop, and puts it in the URL', async () => {
    mockApi()
    const user = userEvent.setup()
    const { router } = render()
    await user.click(await screen.findByText('Coop'))
    expect(router.state.location.search).toBe('?receipt=coop')
    expect(await screen.findByLabelText('Day')).toHaveValue('2026-11-05')
  })

  it('drops a deleted receipt from the list at once, before the API answers', async () => {
    mockApi()
    let answer: (response: Response) => void = () => {}
    server.use(
      http.get(`${API}/upload-receipt/:id`, () => new HttpResponse(null, { status: 404 })),
      http.delete(`${API}/receipts/receipt/:id`, () => new Promise<Response>((resolve) => (answer = resolve))),
    )
    const user = userEvent.setup()
    const { router } = render()
    await user.click(await screen.findByText('Coop'))
    await user.click(await screen.findByRole('button', { name: 'More actions' }))
    await user.click(screen.getByRole('menuitem', { name: /Delete receipt/ }))
    await user.click(await screen.findByRole('button', { name: 'Delete' }))

    // Still waiting for the API: the row and the editor are already gone.
    const month = screen.getByRole('region', { name: 'November 2026' })
    expect(within(month).queryByText('Coop')).not.toBeInTheDocument()
    expect(router.state.location.search).toBe('')
    // The editor and its ⋯ button are gone: focus continues from the page heading, not <body>.
    await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: 'Receipts' })).toHaveFocus())
    answer(new HttpResponse(null, { status: 200 }))
  })

  it('puts the receipt back when deleting fails', async () => {
    mockApi()
    server.use(
      http.get(`${API}/upload-receipt/:id`, () => new HttpResponse(null, { status: 404 })),
      http.delete(`${API}/receipts/receipt/:id`, () => new HttpResponse(null, { status: 500 })),
    )
    const user = userEvent.setup()
    render()
    await user.click(await screen.findByText('Coop'))
    await user.click(await screen.findByRole('button', { name: 'More actions' }))
    await user.click(screen.getByRole('menuitem', { name: /Delete receipt/ }))
    await user.click(await screen.findByRole('button', { name: 'Delete' }))

    const month = await screen.findByRole('region', { name: 'November 2026' })
    expect(await within(month).findByText('Coop')).toBeInTheDocument()
  })

  it('announces loading as a status', async () => {
    mockApi()
    render()
    expect(screen.getByRole('status')).toHaveTextContent('Loading receipts…')
    await screen.findAllByText('Coop')
  })

  it('shows an error with a retry when the list fails', async () => {
    server.use(http.get(`${API}/receipts`, () => new HttpResponse(null, { status: 500 })))
    render()
    expect(await screen.findByText(/Couldn.t load receipts/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })
})
