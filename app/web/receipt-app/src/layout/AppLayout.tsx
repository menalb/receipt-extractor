import { useEffect, useRef, type ComponentType } from 'react'
import { LayoutDashboard, LogOut, Plus, ReceiptText } from 'lucide-react'
import { useAuth } from 'react-oidc-context'
import { Link, NavLink, Outlet, useLocation, useMatch } from 'react-router'
import { signOut } from '@/auth/cognito'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { AddReceipt } from '@/features/upload/AddReceipt'
import { cn } from '@/lib/utils'

interface Destination {
  to: string
  label: string
  icon: ComponentType<{ className?: string }>
}

/** Main destinations; on the phone the add button sits in the middle of the bottom bar. */
const LEFT: Destination[] = [{ to: '/', label: 'Overview', icon: LayoutDashboard }]
const RIGHT: Destination[] = [{ to: '/receipts', label: 'Receipts', icon: ReceiptText }]
const DESTINATIONS = [...LEFT, ...RIGHT]

export function AppLayout() {
  // Editor pages have their own bottom Save bar and a back link: no tab bar there.
  const onReceipt = useMatch('/receipt/:receiptId')
  const onRegister = useMatch('/register-receipt')
  const showBottomNav = !onReceipt && !onRegister
  useFocusHeadingOnNavigation()

  return (
    <div className="min-h-svh bg-background">
      <a
        href="#main"
        className="sr-only z-50 rounded-full bg-primary px-4 py-2 font-medium text-primary-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>
      <header className="sticky top-0 z-20 border-b bg-background/80 pt-[env(safe-area-inset-top)] backdrop-blur-lg">
        <div className="mx-auto flex h-14 max-w-7xl items-center gap-6 px-4">
          <Link
            to="/"
            viewTransition
            aria-label="Receipts home"
            className="flex items-center gap-2 font-semibold tracking-tight"
          >
            <BrandMark />
            Receipts
          </Link>
          <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
            {DESTINATIONS.map((d) => (
              <NavLink
                key={d.to}
                to={d.to}
                end
                viewTransition
                className={({ isActive }) =>
                  cn(
                    'rounded-full px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground',
                    isActive && 'bg-muted font-medium text-foreground',
                  )
                }
              >
                {d.label}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <div className="hidden md:block">
              <AddReceipt />
            </div>
            <AccountMenu />
          </div>
        </div>
      </header>

      <main
        id="main"
        tabIndex={-1}
        className={cn(
          'outline-none',
          'mx-auto max-w-7xl px-4 pt-4 md:pt-6 md:pb-10',
          showBottomNav && 'pb-[calc(6rem+env(safe-area-inset-bottom))]',
        )}
      >
        <Outlet />
      </main>

      {showBottomNav && <BottomNav />}
    </div>
  )
}

/**
 * After a page change, move focus to the new page's <h1> (or to <main>) so keyboard and screen-reader
 * users start at the top of the new content. Not on the first load, and not when only the query changes.
 */
function useFocusHeadingOnNavigation() {
  const { pathname } = useLocation()
  const first = useRef(true)
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    const main = document.getElementById('main')
    const heading = main?.querySelector<HTMLElement>('h1')
    const target = heading ?? main
    if (!target) return
    if (heading && !heading.hasAttribute('tabindex')) heading.tabIndex = -1
    target.focus()
  }, [pathname])
}

function BrandMark() {
  return (
    <span className="grid size-8 place-items-center rounded-lg bg-primary text-primary-foreground">
      <ReceiptText className="size-4.5" aria-hidden />
    </span>
  )
}

function AccountMenu() {
  const auth = useAuth()
  const username =
    (auth.user?.profile['cognito:username'] as string | undefined) ?? auth.user?.profile.email ?? ''

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="rounded-full" aria-label={username ? `Account ${username}` : 'Account'}>
          <span className="grid size-8 place-items-center rounded-full bg-brand-soft/40 text-sm font-semibold uppercase">
            {username.slice(0, 1) || '?'}
          </span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-48">
        <DropdownMenuLabel className="truncate font-normal text-muted-foreground">
          Signed in as <span className="font-medium text-foreground">{username}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void signOut(() => auth.removeUser())}>
          <LogOut aria-hidden />
          Log out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Phone navigation: destinations either side of a raised add button. */
function BottomNav() {
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-20 border-t bg-background/85 pb-[env(safe-area-inset-bottom)] backdrop-blur-lg md:hidden"
    >
      <div className="mx-auto grid h-16 max-w-md grid-cols-3 items-center">
        <div className="flex justify-around">{LEFT.map(TabLink)}</div>
        <div className="flex justify-center">
          <AddReceipt
            trigger={
              <button
                type="button"
                aria-label="Add receipt"
                className="-mt-7 grid size-14 place-items-center rounded-full bg-primary text-primary-foreground shadow-lg ring-4 shadow-primary/30 ring-background transition-transform outline-none focus-visible:ring-ring/50 active:scale-95"
              >
                <Plus className="size-7" aria-hidden />
              </button>
            }
          />
        </div>
        <div className="flex justify-around">{RIGHT.map(TabLink)}</div>
      </div>
    </nav>
  )
}

function TabLink(d: Destination) {
  const Icon = d.icon
  return (
    <NavLink
      key={d.to}
      to={d.to}
      end
      viewTransition
      className={({ isActive }) =>
        cn(
          'group flex min-w-16 flex-col items-center gap-1 text-[11px] text-muted-foreground',
          isActive && 'font-medium text-foreground',
        )
      }
    >
      <span className="grid h-8 w-14 place-items-center rounded-full transition-colors group-aria-[current=page]:bg-primary/15">
        <Icon className="size-5.5" />
      </span>
      {d.label}
    </NavLink>
  )
}
