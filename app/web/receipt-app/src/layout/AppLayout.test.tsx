import { screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderRoute } from '@/test/render'
import { AppLayout } from './AppLayout'

/** Phone width: the desktop media query stops matching. */
function onPhone() {
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query: string) =>
      ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }) as unknown as MediaQueryList,
  )
}

const render = (url: string) =>
  renderRoute(<AppLayout />, {
    path: '/receipts',
    url,
    extraRoutes: [
      { path: '/receipt/:receiptId', element: <AppLayout /> },
      { path: '/register-receipt', element: <AppLayout /> },
    ],
  })

/** The bottom tab bar: the navigation holding the round add button. */
const tabBar = () =>
  screen.queryAllByRole('navigation').find((nav) => within(nav).queryByRole('button', { name: 'Add receipt' }))

afterEach(() => vi.restoreAllMocks())

describe('AppLayout on the phone', () => {
  it('shows the bottom tab bar with the add button on the list', () => {
    onPhone()
    render('/receipts')
    expect(tabBar()).toBeDefined()
  })

  it.each(['/receipt/abc', '/register-receipt'])('hides the bottom tab bar on %s, where the Save bar sits', (url) => {
    onPhone()
    render(url)
    expect(tabBar()).toBeUndefined()
  })
})
