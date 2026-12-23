import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createBrowserRouter, Outlet, RouterProvider } from 'react-router'
import { AuthProvider } from '@/auth/AuthProvider'
import { CALLBACK_PATH } from '@/auth/cognito'
import { RequireAuth } from '@/auth/RequireAuth'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ReceiptNotificationsProvider } from '@/features/notifications/ReceiptNotifications'
import { AppLayout } from '@/layout/AppLayout'
import { FullPageMessage } from '@/layout/FullPageMessage'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, refetchOnWindowFocus: false, retry: 1 },
  },
})

function Root() {
  return (
    <AuthProvider>
      <Outlet />
    </AuthProvider>
  )
}

function SignedInApp() {
  return (
    <RequireAuth>
      <ReceiptNotificationsProvider>
        <AppLayout />
      </ReceiptNotificationsProvider>
    </RequireAuth>
  )
}

const routes = [
  {
    element: <Root />,
    children: [
      { path: CALLBACK_PATH, element: <FullPageMessage title="Signing in…" busy /> },
      {
        element: <SignedInApp />,
        children: [
          // Each page is its own chunk, loaded when first visited.
          { index: true, lazy: () => import('@/features/overview/OverviewPage').then((m) => ({ Component: m.OverviewPage })) },
          { path: 'receipts', lazy: () => import('@/features/receipts/ReceiptsPage').then((m) => ({ Component: m.ReceiptsPage })) },
          {
            path: 'receipt/:receiptId',
            lazy: () => import('@/features/receipt/ReceiptPage').then((m) => ({ Component: m.ReceiptPage })),
          },
          { path: 'prices', lazy: () => import('@/features/prices/PricesPage').then((m) => ({ Component: m.PricesPage })) },
          {
            path: 'register-receipt',
            lazy: () => import('@/features/receipt/RegisterReceiptPage').then((m) => ({ Component: m.RegisterReceiptPage })),
          },
          { path: '*', element: <FullPageMessage title="Page not found" /> },
        ],
      },
    ],
  },
]

const router = createBrowserRouter(routes)

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <RouterProvider router={router} />
        <Toaster richColors position="top-center" />
      </TooltipProvider>
    </QueryClientProvider>
  )
}
