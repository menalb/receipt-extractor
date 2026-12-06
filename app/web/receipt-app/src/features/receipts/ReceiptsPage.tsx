import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { ChartColumn, CircleAlert, ReceiptText, RefreshCw, Search, SearchX, X } from 'lucide-react'
import { useNavigate, useSearchParams } from 'react-router'
import { useReceipts } from '@/api/receipts'
import { MonthStepper } from '@/components/MonthStepper'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { ReceiptEditor } from '@/features/receipt/ReceiptEditor'
import { useMediaQuery } from '@/lib/useMediaQuery'
import {
  dailyTotals,
  filterReceipts,
  formatMoney,
  lastThirtyDays,
  monthRange,
  parseDay,
  sortNewestFirst,
  sumTotals,
} from '@/lib/receipts'
import { ReceiptsList } from './ReceiptsList'

// Recharts is the heaviest dependency: load it after the list, in its own chunk.
const SpendingChart = lazy(() => import('./SpendingChart').then((m) => ({ default: m.SpendingChart })))

/** Same breakpoint as before: the editor opens beside the list from 768px up. */
const DESKTOP = '(min-width: 768px)'
const CHART_OPEN_KEY = 'receipts.chartOpen'

/** Below the app bar: the search bar sticks here, and the month headers below it. */
const SEARCH_TOP = 'top-[calc(3.5rem+env(safe-area-inset-top))]'
const MONTH_TOP = 'top-[calc(7rem+env(safe-area-inset-top))] md:top-[calc(6.75rem+env(safe-area-inset-top))]'

export function ReceiptsPage() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const isDesktop = useMediaQuery(DESKTOP)

  // Kept in the URL so the selection is linkable and the unsaved-changes guard sees switches.
  const month = params.get('month') // yyyy-MM, or null = last 30 days
  const selectedId = params.get('receipt')

  const [search, setSearch] = useState('')
  const [selectedDay, setSelectedDay] = useState<string | null>(null)
  const [chartOpen, setChartOpen] = useState(() => readChartOpen())
  const heading = useRef<HTMLHeadingElement>(null)
  const justDeleted = useRef(false)

  // The deleted receipt's editor (and its ⋯ button) is gone: continue from the page heading, not <body>.
  useEffect(() => {
    if (justDeleted.current && !selectedId) {
      justDeleted.current = false
      heading.current?.focus()
    }
  }, [selectedId])

  const range = useMemo(() => (month ? monthRange(month) : lastThirtyDays()), [month])
  const { data, isPending, isError, refetch, isFetching } = useReceipts(range)

  const receipts = useMemo(() => sortNewestFirst(data ?? []), [data])
  const visible = useMemo(() => filterReceipts(receipts, search, selectedDay), [receipts, search, selectedDay])
  const totals = useMemo(() => dailyTotals(receipts), [receipts])

  function updateParams(changes: Record<string, string | null>) {
    const next = new URLSearchParams(params)
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    setParams(next)
  }

  function selectReceipt(id: string) {
    if (isDesktop) updateParams({ receipt: id })
    else navigate(`/receipt/${id}`, { viewTransition: true })
  }

  function changeMonth(value: string | null) {
    setSelectedDay(null)
    updateParams({ month: value, receipt: null })
  }

  function toggleChart(open: boolean) {
    setChartOpen(open)
    try {
      localStorage.setItem(CHART_OPEN_KEY, String(open))
    } catch {
      // Storage unavailable (private mode): the choice just isn't remembered.
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <title>Receipts</title>
        <h1 ref={heading} tabIndex={-1} className="mr-auto text-2xl font-semibold tracking-tight">
          Receipts
        </h1>
        <Button
          size="icon"
          className="rounded-full"
          onClick={() => void refetch()}
          disabled={isFetching}
          aria-label="Refresh receipts"
          title="Refresh receipts"
        >
          <RefreshCw className={isFetching ? 'animate-spin' : undefined} aria-hidden />
        </Button>
      </div>

      <div className="grid grid-cols-1 items-start gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <div className="min-w-0 space-y-4">
          <MonthStepper month={month} onChange={changeMonth} recent />

          {isError ? (
            <div className="flex flex-col items-center gap-3 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-8 text-center">
              <CircleAlert className="size-8 text-destructive" aria-hidden />
              <p className="font-medium">Couldn&apos;t load receipts.</p>
              <Button onClick={() => void refetch()}>Try again</Button>
            </div>
          ) : isPending ? (
            <ListSkeleton />
          ) : (
            <>
              <Collapsible open={chartOpen} onOpenChange={toggleChart} className="rounded-xl border bg-card p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <dl>
                      <dt className="text-sm text-muted-foreground">Spent</dt>
                      <dd className="text-3xl font-semibold tracking-tight tabular-nums">
                        {formatMoney(sumTotals(receipts))}
                      </dd>
                    </dl>
                    <p className="text-sm text-muted-foreground">
                      {receipts.length} {receipts.length === 1 ? 'receipt' : 'receipts'}
                    </p>
                  </div>
                  {totals.length > 0 && (
                    <CollapsibleTrigger asChild>
                      <Button size="icon" className="rounded-full" aria-label={chartOpen ? 'Hide chart' : 'Show chart'}>
                        <ChartColumn aria-hidden />
                      </Button>
                    </CollapsibleTrigger>
                  )}
                </div>
                <CollapsibleContent className="pt-4">
                  <Suspense fallback={<Skeleton className="h-48 w-full" aria-hidden />}>
                    <SpendingChart
                      data={totals}
                      selectedDay={selectedDay}
                      onSelectDay={(day) => setSelectedDay((current) => (current === day ? null : day))}
                    />
                  </Suspense>
                </CollapsibleContent>
              </Collapsible>

              {receipts.length > 0 && (
                <div data-sticky-search className={`sticky z-10 -mx-4 space-y-2 bg-background/90 px-4 py-2 backdrop-blur ${SEARCH_TOP}`}>
                  <div className="relative">
                    <Search
                      className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                      aria-hidden
                    />
                    <Input
                      type="search"
                      placeholder="Search shop, date, tag or amount"
                      aria-label="Search receipts"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      className="rounded-full pl-9"
                    />
                  </div>
                  {selectedDay && (
                    <div className="flex items-center gap-2 text-sm">
                      <span className="text-muted-foreground">Showing</span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-primary/15 py-0.5 pr-1 pl-2.5 font-medium">
                        {parseDay(selectedDay).toLocaleDateString(undefined, { dateStyle: 'full' })}
                        <button
                          type="button"
                          onClick={() => setSelectedDay(null)}
                          aria-label="Clear day filter"
                          className="grid size-6 place-items-center rounded-full hover:bg-primary/20"
                        >
                          <X className="size-3.5" aria-hidden />
                        </button>
                      </span>
                    </div>
                  )}
                </div>
              )}

              {receipts.length === 0 ? (
                <EmptyState
                  icon={ReceiptText}
                  title={month ? 'No receipts this month' : 'No receipts in the last 30 days'}
                  detail="Add one with the + button, or pick another month."
                />
              ) : visible.length === 0 ? (
                <EmptyState icon={SearchX} title="No receipts match" detail="Try a different search, or clear the day filter." />
              ) : (
                <ReceiptsList receipts={visible} selectedId={selectedId} onSelect={selectReceipt} stickyTop={MONTH_TOP} />
              )}
            </>
          )}
        </div>

        {isDesktop && (
          <aside className="sticky top-20 max-h-[calc(100svh-6rem)] scroll-pt-4 scroll-pb-20 overflow-y-auto rounded-xl border bg-card p-4">
            {selectedId ? (
              <ReceiptEditor
                key={selectedId}
                receiptId={selectedId}
                onDeleted={() => {
                  justDeleted.current = true
                  updateParams({ receipt: null })
                }}
              />
            ) : (
              <EmptyState icon={ReceiptText} title="No receipt selected" detail="Pick one from the list to see and edit it here." />
            )}
          </aside>
        )}
      </div>
    </div>
  )
}

function readChartOpen() {
  try {
    return localStorage.getItem(CHART_OPEN_KEY) !== 'false'
  } catch {
    return true
  }
}

function EmptyState({
  icon: Icon,
  title,
  detail,
}: {
  icon: React.ComponentType<{ className?: string }>
  title: string
  detail: string
}) {
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-12 text-center">
      <span className="grid size-14 place-items-center rounded-full bg-muted">
        <Icon className="size-7 text-muted-foreground" />
      </span>
      <p className="font-medium">{title}</p>
      <p className="max-w-xs text-sm text-muted-foreground">{detail}</p>
    </div>
  )
}

function ListSkeleton() {
  return (
    <div className="space-y-4" role="status">
      <span className="sr-only">Loading receipts…</span>
      <Skeleton className="h-28 w-full rounded-xl" />
      <div className="divide-y rounded-xl border">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="flex items-center gap-3 px-3 py-3">
            <Skeleton className="size-10 rounded-full" />
            <div className="flex-1 space-y-1.5">
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-3 w-1/3" />
            </div>
            <Skeleton className="h-4 w-14" />
          </div>
        ))}
      </div>
    </div>
  )
}
