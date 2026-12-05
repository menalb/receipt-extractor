import { useRef } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { currentMonth, monthLabel, shiftMonth } from '@/lib/receipts'

/**
 * ‹ Month › stepper. Tapping the label opens the browser's month picker to jump further.
 * With `recent`, `null` means "the last 30 days", reached by stepping forward past the current month.
 */
export function MonthStepper({
  month,
  onChange,
  recent = false,
}: {
  month: string | null
  onChange: (month: string | null) => void
  recent?: boolean
}) {
  const picker = useRef<HTMLInputElement>(null)
  const latest = currentMonth()
  const shown = month ?? latest

  const previous = () => onChange(month ? shiftMonth(month, -1) : latest)
  const next = () => {
    if (month && month < latest) onChange(shiftMonth(month, 1))
    else if (recent) onChange(null)
  }
  const canGoNext = month !== null && (month < latest || recent)

  return (
    <div className="flex items-center gap-2">
      <Button size="icon" className="rounded-full" onClick={previous} aria-label="Previous month">
        <ChevronLeft aria-hidden />
      </Button>
      <div className="relative min-w-0 flex-1 text-center">
        <button
          type="button"
          aria-label={`Choose month (showing ${month ? monthLabel(month) : 'last 30 days'})`}
          onClick={() => {
            const input = picker.current
            if (!input) return
            try {
              input.showPicker()
            } catch {
              input.focus()
            }
          }}
          className="inline-flex max-w-full items-center gap-1 rounded-md px-2 py-1 text-base font-semibold outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <span className="truncate">{month ? monthLabel(month) : 'Last 30 days'}</span>
          <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        </button>
        <input
          ref={picker}
          type="month"
          aria-label="Month"
          tabIndex={-1}
          max={latest}
          value={month ?? ''}
          onChange={(e) => onChange(e.target.value || (recent ? null : shown))}
          className="pointer-events-none absolute inset-0 opacity-0"
        />
      </div>
      <Button size="icon" className="rounded-full" onClick={next} disabled={!canGoNext} aria-label="Next month">
        <ChevronRight aria-hidden />
      </Button>
    </div>
  )
}
