import type { ReceiptSummary } from '@/api/types'
import { formatDay, formatMoney, groupByMonth } from '@/lib/receipts'
import { cn } from '@/lib/utils'
import { TagIcon } from './TagIcon'

/** Receipts grouped by month, newest first, with each month's total. */
export function ReceiptsList({
  receipts,
  selectedId,
  onSelect,
}: {
  receipts: ReceiptSummary[]
  selectedId: string | null
  onSelect: (id: string) => void
}) {
  if (receipts.length === 0) {
    return <p className="py-8 text-center text-sm text-muted-foreground">No receipts match.</p>
  }

  return (
    <div className="space-y-6">
      {groupByMonth(receipts).map((month) => (
        <section key={month.key} aria-label={month.label}>
          <h2 className="mb-2 flex items-baseline justify-between border-b pb-1 text-sm font-semibold">
            <span>{month.label}</span>
            <span className="font-normal text-muted-foreground">{formatMoney(month.total)}</span>
          </h2>
          <ul className="divide-y">
            {month.receipts.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  onClick={() => onSelect(r.id)}
                  aria-current={selectedId === r.id ? 'true' : undefined}
                  title={[r.tags.join(' '), r.shop].filter(Boolean).join(' ')}
                  className={cn(
                    'grid w-full grid-cols-[6.5rem_1fr_auto] items-center gap-3 rounded-md px-2 py-2 text-left text-sm hover:bg-muted',
                    selectedId === r.id && 'bg-muted',
                  )}
                >
                  <span className="text-muted-foreground tabular-nums">{formatDay(r.day)}</span>
                  <span className="flex min-w-0 items-center gap-2">
                    <TagIcon tags={r.tags} />
                    <span className="truncate">{r.shop || 'Unknown shop'}</span>
                  </span>
                  <span className="tabular-nums">{formatMoney(r.total)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
