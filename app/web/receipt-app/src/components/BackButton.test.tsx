import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { renderRoute } from '@/test/render'
import { BackButton } from './BackButton'

const routes = [
  { path: '/receipts', element: <p>List</p> },
  { path: '/', element: <p>Overview</p> },
]

describe('BackButton', () => {
  it('goes back to the previous page, keeping its query (e.g. the month)', async () => {
    const user = userEvent.setup()
    const { router } = renderRoute(<p>List</p>, { path: '/receipts', url: '/receipts?month=2026-02', extraRoutes: [{ path: '/receipt/:id', element: <BackButton /> }] })
    await router.navigate('/receipt/abc')
    await user.click(await screen.findByRole('button', { name: /Back/ }))
    expect(router.state.location.pathname + router.state.location.search).toBe('/receipts?month=2026-02')
  })

  it('goes to the receipts list when opened from a direct link', async () => {
    const user = userEvent.setup()
    const { router } = renderRoute(<BackButton />, { path: '/receipt/:id', url: '/receipt/abc', extraRoutes: routes })
    await user.click(screen.getByRole('button', { name: /Back/ }))
    expect(router.state.location.pathname).toBe('/receipts')
  })
})
