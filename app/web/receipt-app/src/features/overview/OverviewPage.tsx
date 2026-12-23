import { lazy, Suspense, useMemo, type ComponentType, type ReactNode } from 'react'
import { ChevronRight, CircleAlert, LineChart, Store, TrendingDown, TrendingUp } from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useReceipts } from '@/api/receipts'
import type { ReceiptSummary } from '@/api/types'
import { MonthStepper } from '@/components/MonthStepper'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { TagIcon } from '@/features/receipts/TagIcon'
import {
  currentMonth,
  formatMoney,
  formatShortDay,
  monthLabel,
  shiftMonth,
  sortNewestFirst,
  sumTotals,
} from '@/lib/receipts'
import { change, inMonth, monthTotals, spendByTag, topShops, trailingMonths, trailingRange } from '@/lib/stats'
import { TAG_ICONS } from '@/lib/tagIcons'
import { useMediaQuery } from '@/lib/useMediaQuery'
import { cn } from '@/lib/utils'

// Recharts loads in its own chunk, after the figures.
const TrendChart = lazy(() => import('./TrendChart').then((m) => ({ default: m.TrendChart })))

export function OverviewPage() {
  const navigate = useNavigate()
  const isDesktop = useMediaQuery('(min-width: 768px)')
  const [params, setParams] = useSearchParams()
  const month = params.get('month') ?? currentMonth()

  const range = useMemo(() => trailingRange(month), [month])
  const { data, isPending, isError, refetch } = useReceipts(range, { keepPrevious: true })

  const stats = useMemo(() => {
    const all = data ?? []
    const these = sortNewestFirst(inMonth(all, month))
    const spent = sumTotals(these)
    const previousSpent = sumTotals(inMonth(all, shiftMonth(month, -1)))
    return {
      these,
      spent,
      previousSpent,
      change: change(spent, previousSpent),
      average: these.length ? spent / these.length : 0,
      trend: monthTotals(all, trailingMonths(month)),
      byTag: spendByTag(these),
      shops: topShops(these),
    }
  }, [data, month])

  const openReceipt = (r: ReceiptSummary) =>
    navigate(isDesktop ? `/receipts?month=${r.day.slice(0, 7)}&receipt=${r.id}` : `/receipt/${r.id}`, {
      viewTransition: true,
    })
  const openMonth = (m: string) => navigate(`/receipts?month=${m}`, { viewTransition: true })

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <title>Overview · Receipts</title>
      <h1 className="text-2xl font-semibold tracking-tight">Overview</h1>
      <MonthStepper
        month={month}
        onChange={(m) => setParams(m && m !== currentMonth() ? { month: m } : {}, { replace: true })}
      />

      {isError ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-8 text-center">
          <CircleAlert className="size-8 text-destructive" aria-hidden />
          <p className="font-medium">Couldn&apos;t load your spending.</p>
          <Button onClick={() => void refetch()}>Try again</Button>
        </div>
      ) : isPending ? (
        <OverviewSkeleton />
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <div className="col-span-2 rounded-xl border bg-card p-4">
              <dt className="text-sm text-muted-foreground">Spent in {monthLabel(month)}</dt>
              <dd className="text-4xl font-semibold tracking-tight tabular-nums">{formatMoney(stats.spent)}</dd>
              <Delta change={stats.change} previousMonth={monthLabel(shiftMonth(month, -1)).split(' ')[0]} />
            </div>
            <StatTile label="Receipts" value={String(stats.these.length)} />
            <StatTile label="Average receipt" value={formatMoney(stats.average)} />
          </dl>

          <Card title="Last 12 months" detail="Tap a month to see its receipts">
            <Suspense fallback={<Skeleton className="h-44 w-full" aria-hidden />}>
              <TrendChart data={stats.trend} selected={month} onSelectMonth={openMonth} />
            </Suspense>
            <table className="sr-only">
              <caption>Spent per month</caption>
              <tbody>
                {stats.trend.map((m) => (
                  <tr key={m.month}>
                    <th scope="row">{monthLabel(m.month)}</th>
                    <td>{formatMoney(m.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>

          <div className="grid gap-4 md:grid-cols-2">
            <Card title="By tag">
              {stats.byTag.length ? (
                <BarList
                  label="Spent by tag"
                  rows={stats.byTag.map((t) => ({
                    key: t.tag,
                    name: t.tag === 'other' ? 'Other' : t.tag[0].toUpperCase() + t.tag.slice(1),
                    icon: t.tag === 'other' ? undefined : TAG_ICONS[t.tag],
                    total: t.total,
                    count: t.count,
                  }))}
                />
              ) : (
                <Empty />
              )}
            </Card>
            <Card title="Top shops">
              {stats.shops.length ? (
                <BarList
                  label="Top shops"
                  rows={stats.shops.map((s) => ({ key: s.shop, name: s.shop, icon: Store, total: s.total, count: s.count }))}
                />
              ) : (
                <Empty />
              )}
            </Card>
          </div>

          <Card
            title="Latest receipts"
            action={
              <Link
                to={`/receipts?month=${month}`}
                viewTransition
                className="-my-1 inline-flex min-h-8 items-center gap-0.5 rounded-md px-1 text-sm font-medium text-muted-foreground hover:text-foreground"
              >
                See all <ChevronRight className="size-4" aria-hidden />
              </Link>
            }
          >
            {stats.these.length ? (
              <ul className="-mx-4 -mb-4 divide-y border-t">
                {stats.these.slice(0, 5).map((r) => (
                  <li key={r.id}>
                    <button
                      type="button"
                      onClick={() => openReceipt(r)}
                      className="flex min-h-16 w-full items-center gap-3 px-4 py-2.5 text-left transition-colors outline-none hover:bg-muted/60 focus-visible:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset active:bg-muted"
                    >
                      <TagIcon tags={r.tags} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{r.shop || 'Unknown shop'}</span>
                        <span className="block text-sm text-muted-foreground">{formatShortDay(r.day)}</span>
                      </span>
                      <span className="font-semibold tabular-nums">{formatMoney(r.total)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty />
            )}
          </Card>
        </>
      )}

      <Link
        to="/prices"
        viewTransition
        className="flex min-h-16 items-center gap-3 rounded-xl border bg-card px-4 py-3 outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring"
      >
        <LineChart className="size-5 shrink-0 text-muted-foreground" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">Price tracker</span>
          <span className="block text-sm text-muted-foreground">Follow what an item costs over time</span>
        </span>
        <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
      </Link>
    </div>
  )
}

function Card({
  title,
  detail,
  action,
  children,
}: {
  title: string
  detail?: string
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <section aria-label={title} className="space-y-3 overflow-hidden rounded-xl border bg-card p-4">
      <div className="flex items-baseline justify-between gap-2">
        <div>
          <h2 className="font-semibold">{title}</h2>
          {detail && <p className="text-xs text-muted-foreground">{detail}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  )
}

function StatTile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-2xl font-semibold tracking-tight tabular-nums">{value}</dd>
    </div>
  )
}

/** Change vs the previous month. Spending more is the unwelcome direction, so up is amber and down is green. */
function Delta({ change, previousMonth }: { change: { delta: number; percent: number | null }; previousMonth: string }) {
  if (change.delta === 0) return <dd className="mt-1 text-sm text-muted-foreground">Same as {previousMonth}</dd>
  const up = change.delta > 0
  const Icon = up ? TrendingUp : TrendingDown
  return (
    <dd
      className={cn(
        'mt-1 flex items-center gap-1.5 text-sm font-medium',
        up ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400',
      )}
    >
      <Icon className="size-4" aria-hidden />
      {up ? '+' : '−'}
      {formatMoney(Math.abs(change.delta))}
      {change.percent !== null && ` (${up ? '+' : '−'}${Math.abs(change.percent)}%)`}
      <span className="font-normal text-muted-foreground">vs {previousMonth}</span>
    </dd>
  )
}

interface BarRow {
  key: string
  name: string
  icon?: ComponentType<{ className?: string }>
  total: number
  count: number
}

/** Ranked horizontal bars: name and value as text, the bar beneath scaled to the largest. */
function BarList({ label, rows }: { label: string; rows: BarRow[] }) {
  const max = Math.max(...rows.map((r) => r.total), 0)
  return (
    <ul aria-label={label} className="space-y-3">
      {rows.map((row) => {
        const Icon = row.icon
        return (
          <li key={row.key} className="space-y-1.5">
            <div className="flex items-baseline gap-2 text-sm">
              {Icon && <Icon className="size-4 shrink-0 self-center text-muted-foreground" aria-hidden />}
              <span className="min-w-0 flex-1 truncate font-medium">{row.name}</span>
              <span className="text-xs text-muted-foreground">
                {row.count} {row.count === 1 ? 'receipt' : 'receipts'}
              </span>
              <span className="font-semibold tabular-nums">{formatMoney(row.total)}</span>
            </div>
            <div
              className="h-2.5 rounded-r-[4px] bg-chart-1"
              style={{ width: `${max ? Math.max((row.total / max) * 100, 2) : 0}%` }}
              aria-hidden
            />
          </li>
        )
      })}
    </ul>
  )
}

function Empty() {
  return <p className="py-4 text-center text-sm text-muted-foreground">No receipts this month.</p>
}

function OverviewSkeleton() {
  return (
    <div className="space-y-4" role="status">
      <span className="sr-only">Loading overview…</span>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Skeleton className="col-span-2 h-28 rounded-xl" />
        <Skeleton className="h-20 rounded-xl md:h-28" />
        <Skeleton className="h-20 rounded-xl md:h-28" />
      </div>
      <Skeleton className="h-60 rounded-xl" />
      <div className="grid gap-4 md:grid-cols-2">
        <Skeleton className="h-40 rounded-xl" />
        <Skeleton className="h-40 rounded-xl" />
      </div>
    </div>
  )
}
