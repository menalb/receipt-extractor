import type { ReceiptSummary } from '@/api/types'
import { formatMoney, formatShortDay, groupByMonth } from '@/lib/receipts'
import { cn } from '@/lib/utils'
import { TagIcon } from './TagIcon'

/** Receipts grouped by month (newest first) with sticky month headers and each month's total. */
export function ReceiptsList({
  receipts,
  selectedId,
  onSelect,
  stickyTop,
}: {
  receipts: ReceiptSummary[]
  selectedId: string | null
  onSelect: (id: string) => void
  /** Tailwind `top-*` class for the sticky month headers (below whatever else is sticky). */
  stickyTop: string
}) {
  return (
    <div className="space-y-5">
      {groupByMonth(receipts).map((month) => (
        <section key={month.key} aria-label={month.label}>
          <h2
            className={cn(
              'sticky z-[5] -mx-1 mb-1.5 flex items-baseline justify-between bg-background/90 px-2 py-1.5 text-sm font-semibold backdrop-blur',
              stickyTop,
            )}
          >
            <span>{month.label}</span>
            <span className="font-medium text-muted-foreground tabular-nums">{formatMoney(month.total)}</span>
          </h2>
          <ul className="divide-y overflow-hidden rounded-xl border bg-card">
            {month.receipts.map((r) => {
              const selected = selectedId === r.id
              return (
                <li key={r.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(r.id)}
                    aria-current={selected ? 'true' : undefined}
                    className={cn(
                      'flex min-h-16 w-full items-center gap-3 px-3 py-2.5 text-left transition-colors outline-none hover:bg-muted/60 focus-visible:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset active:bg-muted',
                      selected && 'bg-primary/10 hover:bg-primary/15',
                    )}
                  >
                    <TagIcon tags={r.tags} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{r.shop || 'Unknown shop'}</span>
                      <span className="block truncate text-sm text-muted-foreground">
                        {formatShortDay(r.day)}
                        {r.tags.length > 0 && ` · ${r.tags.join(', ')}`}
                      </span>
                    </span>
                    <span className="font-semibold tabular-nums">{formatMoney(r.total)}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </div>
  )
}
