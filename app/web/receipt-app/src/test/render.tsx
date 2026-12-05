import type { ReactElement } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { NotificationsContext } from '@/features/notifications/notifications'

// Signed-in user for every component test; the real OIDC flow is exercised by hand/E2E.
vi.mock('react-oidc-context', () => ({
  useAuth: () => ({
    isAuthenticated: true,
    isLoading: false,
    user: { id_token: 'test-token', profile: { 'cognito:username': 'tester' } },
    removeUser: vi.fn(),
    signinRedirect: vi.fn(),
  }),
  hasAuthParams: () => false,
}))

export const watchForProcessedReceipts = vi.fn()

/** Renders `element` at `path` inside the app's providers and a data router (needed by useBlocker). */
export function renderRoute(element: ReactElement, { path = '/', url = '/', extraRoutes = [] as { path: string; element: ReactElement }[] } = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const router = createMemoryRouter([{ path, element }, ...extraRoutes], { initialEntries: [url] })
  const utils = render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <NotificationsContext.Provider value={{ watchForProcessedReceipts }}>
          <RouterProvider router={router} />
        </NotificationsContext.Provider>
      </TooltipProvider>
    </QueryClientProvider>,
  )
  return { ...utils, router, queryClient }
}
