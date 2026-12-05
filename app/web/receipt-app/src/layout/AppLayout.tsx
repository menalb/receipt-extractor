import { CircleUserRound, LogOut, ReceiptText } from 'lucide-react'
import { useAuth } from 'react-oidc-context'
import { Link, NavLink, Outlet } from 'react-router'
import { cognitoLogoutUrl } from '@/auth/cognito'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'

export function AppLayout() {
  const auth = useAuth()
  const username =
    (auth.user?.profile['cognito:username'] as string | undefined) ?? auth.user?.profile.email ?? ''

  async function signOut() {
    await auth.removeUser()
    window.location.assign(cognitoLogoutUrl())
  }

  return (
    <div className="min-h-svh bg-background">
      <header className="sticky top-0 z-10 border-b bg-background/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-7xl items-center gap-4 px-4">
          <Link to="/receipts" className="flex items-center gap-2 font-semibold">
            <ReceiptText className="size-5" aria-hidden />
            <span>Receipts</span>
          </Link>
          <nav className="flex items-center gap-1 text-sm">
            <NavLink
              to="/receipts"
              className={({ isActive }) =>
                cn('rounded-md px-2 py-1 text-muted-foreground hover:text-foreground', isActive && 'text-foreground')
              }
            >
              All receipts
            </NavLink>
          </nav>
          <div className="ml-auto flex items-center gap-1">
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="flex items-center gap-1 text-sm text-muted-foreground">
                  <CircleUserRound className="size-5" aria-hidden />
                  <span className="sr-only">Signed in as {username}</span>
                </span>
              </TooltipTrigger>
              <TooltipContent>{username}</TooltipContent>
            </Tooltip>
            <Button variant="ghost" size="sm" onClick={() => void signOut()}>
              <LogOut aria-hidden />
              <span className="hidden sm:inline">Log out</span>
            </Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-6">
        <Outlet />
      </main>
    </div>
  )
}
