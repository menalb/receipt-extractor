import { screen, waitFor, within } from '@testing-library/react'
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

describe('AppLayout accessibility', () => {
  it('names the brand link apart from the Receipts nav link (WCAG 2.4.4)', () => {
    render('/receipts')
    expect(screen.getByRole('link', { name: 'Receipts home' })).toHaveAttribute('href', '/')
  })

  it('names the account button with the initial it shows (WCAG 2.5.3)', () => {
    render('/receipts')
    expect(screen.getByRole('button', { name: 'Account tester' })).toHaveTextContent('t')
  })

  it('moves focus to the new page heading on navigation, but not on the first load', async () => {
    const { router } = renderRoute(<AppLayout />, {
      path: '/',
      url: '/',
      extraRoutes: [{ path: '/receipts', element: <AppLayout /> }],
    })
    expect(document.body).toHaveFocus()

    // The outlet is empty in this test, so focus falls back to <main>.
    await router.navigate('/receipts')
    await waitFor(() => expect(screen.getByRole('main')).toHaveFocus())

    // Only the query changing (selecting a receipt, a month) keeps focus where it is.
    screen.getByRole('link', { name: 'Receipts home' }).focus()
    await router.navigate('/receipts?receipt=abc')
    expect(screen.getByRole('link', { name: 'Receipts home' })).toHaveFocus()
  })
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
