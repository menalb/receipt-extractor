import { lazy, Suspense, useMemo, useState } from 'react'
import { RefreshCw, Search, X } from 'lucide-react'
import { useNavigate, useSearchParams } from 'react-router'
import { useReceipts } from '@/api/receipts'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { ReceiptEditor } from '@/features/receipt/ReceiptEditor'
import { AddReceiptDialog } from '@/features/upload/AddReceiptDialog'
import { useMediaQuery } from '@/lib/useMediaQuery'
import {
  dailyTotals,
  filterReceipts,
  lastThirtyDays,
  monthRange,
  parseDay,
  sortNewestFirst,
} from '@/lib/receipts'
import { ReceiptsList } from './ReceiptsList'

// Recharts is the heaviest dependency: load it after the list, in its own chunk.
const SpendingChart = lazy(() => import('./SpendingChart').then((m) => ({ default: m.SpendingChart })))

/** Same breakpoint as before: the editor opens beside the list from 768px up. */
const DESKTOP = '(min-width: 768px)'

export function ReceiptsPage() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const isDesktop = useMediaQuery(DESKTOP)

  // Kept in the URL so the selection is linkable and the unsaved-changes guard sees switches.
  const month = params.get('month') // yyyy-MM, or null = last 30 days
  const selectedId = params.get('receipt')

  const [search, setSearch] = useState('')
  const [selectedDay, setSelectedDay] = useState<string | null>(null)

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
    else navigate(`/receipt/${id}`)
  }

  function changeMonth(value: string) {
    setSelectedDay(null)
    updateParams({ month: value || null, receipt: null })
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-2xl font-semibold">Receipts</h1>
        <AddReceiptDialog />
        <Button
          variant="ghost"
          size="icon"
          onClick={() => void refetch()}
          disabled={isFetching}
          aria-label="Refresh receipts"
          title="Refresh receipts"
        >
          <RefreshCw className={isFetching ? 'animate-spin' : undefined} aria-hidden />
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Input
          type="month"
          aria-label="Month"
          value={month ?? ''}
          onChange={(e) => changeMonth(e.target.value)}
          className="w-44"
        />
        {month ? (
          <Button variant="ghost" size="sm" onClick={() => changeMonth('')}>
            Show last 30 days
          </Button>
        ) : (
          <span className="text-sm text-muted-foreground">Last 30 days</span>
        )}
      </div>

      {isError ? (
        <div className="rounded-md border border-destructive/40 p-4 text-sm">
          Couldn&apos;t load receipts.{' '}
          <Button variant="link" className="h-auto p-0" onClick={() => void refetch()}>
            Try again
          </Button>
        </div>
      ) : isPending ? (
        <div className="space-y-3" aria-label="Loading receipts">
          <Skeleton className="h-48 w-full" />
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-full" />
        </div>
      ) : (
        <>
          <Suspense fallback={<Skeleton className="h-48 w-full" />}>
            <SpendingChart
              data={totals}
              selectedDay={selectedDay}
              onSelectDay={(day) => setSelectedDay((current) => (current === day ? null : day))}
            />
          </Suspense>

          {selectedDay && (
            <Badge variant="secondary" className="gap-1">
              {parseDay(selectedDay).toLocaleDateString(undefined, { dateStyle: 'full' })}
              <button type="button" onClick={() => setSelectedDay(null)} aria-label="Clear day filter">
                <X className="size-3" aria-hidden />
              </button>
            </Badge>
          )}

          <div className="grid gap-6 md:grid-cols-2">
            <div className="space-y-3">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden
                />
                <Input
                  type="search"
                  placeholder="Search shop, date, tag or amount"
                  aria-label="Search receipts"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="pl-8"
                />
              </div>
              <ReceiptsList receipts={visible} selectedId={selectedId} onSelect={selectReceipt} />
            </div>

            {isDesktop && (
              <aside className="md:sticky md:top-20 md:max-h-[calc(100svh-6rem)] md:overflow-y-auto">
                {selectedId ? (
                  <ReceiptEditor
                    key={selectedId}
                    receiptId={selectedId}
                    onDeleted={() => updateParams({ receipt: null })}
                  />
                ) : (
                  <p className="py-12 text-center text-sm text-muted-foreground">Select a receipt to see it here.</p>
                )}
              </aside>
            )}
          </div>
        </>
      )}
    </div>
  )
}
