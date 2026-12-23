import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from 'react'
import { ArrowRight, CircleAlert, Search } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { useItemPrices, useItemSearch } from '@/api/items'
import type { ItemSpelling } from '@/api/types'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import {
  formatLongDay,
  normaliseItemName,
  pointId,
  priceSteps,
  shopSeries,
  splitLines,
  type ExclusionReason,
  type ShopSeries,
} from '@/lib/prices'
import { formatMoney } from '@/lib/receipts'
import { useMediaQuery } from '@/lib/useMediaQuery'
import { usePriceTrackerPrefs } from './usePriceTrackerPrefs'

// Recharts loads in its own chunk.
const PriceChart = lazy(() => import('./PriceChart').then((m) => ({ default: m.PriceChart })))

const SEARCH_DELAY_MS = 300
const SPELLINGS_SHOWN = 8

const SWATCH: Record<string, string> = {
  s0: 'bg-series-1',
  s1: 'bg-series-2',
  s2: 'bg-series-3',
  other: 'bg-series-other',
}

const REASONS: Record<ExclusionReason, string> = {
  ambiguous: 'Price per item unclear',
  outlier: 'Far from the usual price',
  undated: 'No date on the receipt',
}

export function PricesPage() {
  const isDesktop = useMediaQuery('(min-width: 768px)')
  const [params, setParams] = useSearchParams()
  const q = params.get('q') ?? ''
  const [text, setText] = useState(q)
  const [excludedOpen, setExcludedOpen] = useState(false)
  const [allSpellings, setAllSpellings] = useState(false)

  // The URL follows the search box after a short pause, so each keystroke doesn't hit the API.
  useEffect(() => {
    if (text.trim() === q) return
    const timer = setTimeout(() => setParams(text.trim() ? { q: text.trim() } : {}, { replace: true }), SEARCH_DELAY_MS)
    return () => clearTimeout(timer)
  }, [text, q, setParams])

  const term = normaliseItemName(q)
  const prefs = usePriceTrackerPrefs(term)
  const search = useItemSearch(q)
  const prices = useItemPrices(prefs.keys)

  const spellings = useMemo(() => {
    const found = (search.data ?? []).map((info) => ({ key: info.key, info: info as ItemSpelling | null }))
    // Keep ticked spellings visible even when they fall outside the search results.
    const missing = prefs.keys.filter((key) => !found.some((s) => s.key === key)).map((key) => ({ key, info: null }))
    return [...found, ...missing]
  }, [search.data, prefs.keys])
  // A common word matches dozens of spellings: show the most frequent and the ticked ones first.
  const fewerSpellings = spellings.filter((s, i) => i < SPELLINGS_SHOWN || prefs.keys.includes(s.key))
  const canShowAll = fewerSpellings.length < spellings.length
  const shownSpellings = allSpellings ? spellings : fewerSpellings

  const result = useMemo(() => {
    const { kept, excluded } = splitLines(prices.data ?? [], new Set(prefs.included))
    const series = shopSeries(kept)
    const steps = series
      .filter((s) => !s.other)
      .flatMap(priceSteps)
      .sort((a, b) => b.day.localeCompare(a.day))
    return { kept, excluded, series, steps }
  }, [prices.data, prefs.included])

  // The desktop list needs the receipt's month to show it; an undated receipt opens on its own page.
  const receiptLink = (receiptId: string, day: string | null) =>
    isDesktop && day ? `/receipts?month=${day.slice(0, 7)}&receipt=${receiptId}` : `/receipt/${receiptId}`

  const label = q.trim() || 'this item'

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <title>Prices · Receipts</title>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Prices</h1>
        <p className="text-sm text-muted-foreground">Follow what an item costs over time, shop by shop.</p>
      </div>

      <form role="search" onSubmit={(e) => e.preventDefault()} className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          type="search"
          aria-label="Item"
          placeholder="An item, e.g. caffè"
          autoComplete="off"
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="pl-8"
        />
      </form>

      {term.length < 2 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">Type at least two letters of an item from your receipts.</p>
      ) : search.isError ? (
        <ErrorBox message="Couldn't search your items." onRetry={() => void search.refetch()} />
      ) : search.isPending ? (
        <Loading label="Searching your items…" className="h-40" />
      ) : spellings.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">No items contain “{q}”.</p>
      ) : (
        <>
          <Card title="Which of these are the same product?" detail="Receipts write the same thing in different ways. Tick the ones you mean.">
            <fieldset>
              <legend className="sr-only">Spellings of {label}</legend>
              <ul className={`-mx-4 divide-y border-t ${canShowAll ? '' : '-mb-4'}`}>
                {shownSpellings.map((s, i) => (
                  <li key={s.key}>
                    <label className="flex min-h-14 cursor-pointer items-center gap-3 px-4 py-2 hover:bg-muted/60">
                      <input
                        type="checkbox"
                        checked={prefs.keys.includes(s.key)}
                        onChange={() => prefs.toggleKey(s.key)}
                        aria-label={s.key}
                        aria-describedby={s.info ? `spelling-${i}` : undefined}
                        className="size-5 shrink-0 accent-primary"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium break-words">{s.key}</span>
                        {s.info && (
                          <span id={`spelling-${i}`} className="block text-sm text-muted-foreground">
                            {s.info.count} {s.info.count === 1 ? 'line' : 'lines'} · {formatMoney(s.info.min_unit_price)}
                            {s.info.max_unit_price !== s.info.min_unit_price && `–${formatMoney(s.info.max_unit_price)}`}
                            {s.info.last_day && ` · last ${formatLongDay(s.info.last_day)}`}
                          </span>
                        )}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>
            {canShowAll && (
              <div className="-mx-4 border-t px-4 pt-3">
                <Button size="sm" aria-expanded={allSpellings} onClick={() => setAllSpellings((all) => !all)}>
                  {allSpellings ? 'Show fewer' : `Show all ${spellings.length}`}
                </Button>
              </div>
            )}
          </Card>

          {prefs.keys.length > 0 &&
            (prices.isError ? (
              <ErrorBox message="Couldn't load the prices." onRetry={() => void prices.refetch()} />
            ) : prices.isPending ? (
              <Loading label="Loading prices…" className="h-72" />
            ) : (
              <>
                <Card title={`Price of ${label}`} detail="Price of one item on each receipt">
                  {result.kept.length ? (
                    <>
                      <Suspense fallback={<Skeleton className="h-56 w-full" aria-hidden />}>
                        <PriceChart series={result.series} label={label} />
                      </Suspense>
                      <Legend series={result.series} />
                      <PriceTable series={result.series} label={label} />
                    </>
                  ) : (
                    <p className="py-4 text-center text-sm text-muted-foreground">No prices to show: every line is excluded below.</p>
                  )}
                </Card>

                <Card title="Price changes">
                  {result.steps.length ? (
                    <ul className="-mx-4 -mb-4 divide-y border-t">
                      {result.steps.map((step) => (
                        <li key={`${step.shop}-${step.day}`}>
                          <Link
                            to={receiptLink(step.receiptId, step.day)}
                            viewTransition
                            className="flex min-h-14 items-center gap-2 px-4 py-2 outline-none hover:bg-muted/60 focus-visible:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                          >
                            <span className="min-w-0 flex-1">
                              <span className="flex items-center gap-1.5 font-semibold tabular-nums">
                                {formatMoney(step.from)} <ArrowRight className="size-4" aria-hidden />
                                <span className="sr-only">to</span> {formatMoney(step.to)}
                              </span>
                              <span className="block text-sm text-muted-foreground">
                                on {formatLongDay(step.day)} at {step.shop}
                              </span>
                            </span>
                            <PercentChange from={step.from} to={step.to} />
                          </Link>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="py-2 text-sm text-muted-foreground">No lasting price change at the same shop yet.</p>
                  )}
                </Card>

                {result.excluded.length > 0 && (
                  <Collapsible open={excludedOpen} onOpenChange={setExcludedOpen} className="rounded-xl border bg-card p-4">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <h2 className="font-semibold">Excluded ({result.excluded.length})</h2>
                        <p className="text-xs text-muted-foreground">Lines that look like misreads, or have no date. Include any that are right.</p>
                      </div>
                      <CollapsibleTrigger asChild>
                        <Button size="sm">{excludedOpen ? 'Hide' : 'Show'}</Button>
                      </CollapsibleTrigger>
                    </div>
                    <CollapsibleContent>
                      <ul className="-mx-4 mt-4 -mb-4 divide-y border-t">
                        {result.excluded.map(({ line, reason }) => (
                          <li key={`${pointId(line)}-${line.day}`} className="flex items-center gap-3 px-4 py-2.5">
                            <span className="min-w-0 flex-1">
                              <span className="block font-medium tabular-nums">
                                {formatMoney(line.unit_price)}{' '}
                                <span className="font-normal text-muted-foreground">
                                  · “{line.raw_name}” {formatMoney(line.line_price)}
                                </span>
                              </span>
                              <span className="block text-sm text-muted-foreground">
                                {REASONS[reason]} ·{' '}
                                <Link to={receiptLink(line.receipt_id, line.day)} viewTransition className="underline underline-offset-2">
                                  {line.day ? formatLongDay(line.day) : 'Open receipt'}
                                  {line.shop ? ` at ${line.shop}` : ''}
                                </Link>
                              </span>
                            </span>
                            {reason !== 'undated' && (
                              <Button size="sm" onClick={() => prefs.include(pointId(line))}>
                                Include
                              </Button>
                            )}
                          </li>
                        ))}
                      </ul>
                    </CollapsibleContent>
                  </Collapsible>
                )}
              </>
            ))}
        </>
      )}
    </div>
  )
}

function Card({ title, detail, children }: { title: string; detail?: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="space-y-3 overflow-hidden rounded-xl border bg-card p-4">
      <div>
        <h2 className="font-semibold">{title}</h2>
        {detail && <p className="text-xs text-muted-foreground">{detail}</p>}
      </div>
      {children}
    </section>
  )
}

/** Identity never by colour alone: each shop named next to its swatch, with its latest price. */
function Legend({ series }: { series: ShopSeries[] }) {
  return (
    <ul aria-label="Shops" className="flex flex-wrap gap-x-4 gap-y-1.5 text-sm">
      {series.map((s) => {
        const latest = s.points.at(-1)
        return (
          <li key={s.key} className="flex items-center gap-1.5">
            <span className={s.other ? `size-2.5 rounded-full ${SWATCH[s.key]}` : `h-0.5 w-4 rounded-full ${SWATCH[s.key]}`} aria-hidden />
            <span>{s.name}</span>
            {latest && !s.other && <span className="font-semibold tabular-nums">{formatMoney(latest.price)}</span>}
          </li>
        )
      })}
    </ul>
  )
}

function PriceTable({ series, label }: { series: ShopSeries[]; label: string }) {
  const rows = series.flatMap((s) => s.points).sort((a, b) => a.t - b.t)
  return (
    <table className="sr-only">
      <caption>Prices of {label}</caption>
      <thead>
        <tr>
          <th scope="col">Date</th>
          <th scope="col">Shop</th>
          <th scope="col">Price</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((p, i) => (
          <tr key={`${p.receiptId}-${i}`}>
            <td>{formatLongDay(p.day)}</td>
            <td>{p.shop}</td>
            <td>{formatMoney(p.price)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function PercentChange({ from, to }: { from: number; to: number }) {
  if (!from) return null
  const percent = Math.round(((to - from) / from) * 100)
  return (
    <span className="text-sm font-medium text-muted-foreground tabular-nums">
      {percent > 0 ? '+' : percent < 0 ? '−' : ''}
      {Math.abs(percent)}%
    </span>
  )
}

function Loading({ label, className }: { label: string; className: string }) {
  return (
    <div role="status">
      <span className="sr-only">{label}</span>
      <Skeleton className={`${className} rounded-xl`} />
    </div>
  )
}

function ErrorBox({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-8 text-center">
      <CircleAlert className="size-8 text-destructive" aria-hidden />
      <p className="font-medium">{message}</p>
      <Button onClick={onRetry}>Try again</Button>
    </div>
  )
}
