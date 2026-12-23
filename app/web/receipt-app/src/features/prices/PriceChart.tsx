import { format } from 'date-fns'
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from 'recharts'
import { ChartContainer, ChartTooltip, type ChartConfig } from '@/components/ui/chart'
import { formatMoney } from '@/lib/receipts'
import { formatLongDay, type PricePoint, type ShopSeries } from '@/lib/prices'

/** Fixed colour per series slot (never by rank of what's left after a filter): s0…s2 by shop rank, then Other. */
const SERIES_COLORS: Record<string, string> = {
  s0: 'var(--series-1)',
  s1: 'var(--series-2)',
  s2: 'var(--series-3)',
  other: 'var(--series-other)',
}

const DOTS_UP_TO = 24

function PointTooltip({ active, payload }: { active?: boolean; payload?: { payload?: PricePoint }[] }) {
  const point = payload?.[0]?.payload
  if (!active || !point) return null
  return (
    <div className="grid gap-0.5 rounded-lg border bg-background px-2.5 py-1.5 text-xs shadow-xl">
      <span className="font-medium">{formatMoney(point.price)}</span>
      <span className="text-muted-foreground">
        {point.shop} · {formatLongDay(point.day)}
      </span>
    </div>
  )
}

/** Unit price over time, one step line per shop (a price holds until the next receipt shows another); other shops as dots. */
export function PriceChart({ series, label }: { series: ShopSeries[]; label: string }) {
  const config = Object.fromEntries(series.map((s) => [s.key, { label: s.name, color: SERIES_COLORS[s.key] }])) satisfies ChartConfig

  return (
    <ChartContainer config={config} className="aspect-auto h-56 w-full">
      <LineChart
        accessibilityLayer
        title={`Price of ${label} over time`}
        desc={`Line chart, one line per shop: ${series.map((s) => s.name).join(', ')}. The table below lists every price.`}
        margin={{ left: 0, right: 8, top: 8 }}
      >
        <CartesianGrid vertical={false} />
        <XAxis
          dataKey="t"
          type="number"
          scale="time"
          domain={['dataMin', 'dataMax']}
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          minTickGap={24}
          tickFormatter={(t: number) => format(t, 'MMM yy')}
        />
        <YAxis
          dataKey="price"
          tickLine={false}
          axisLine={false}
          width={48}
          domain={['auto', 'auto']}
          allowDecimals
          tickFormatter={(v: number) => formatMoney(v)}
        />
        <ChartTooltip cursor={false} content={<PointTooltip />} />
        {series.map((s) => (
          <Line
            key={s.key}
            data={s.points}
            dataKey="price"
            name={s.name}
            type="stepAfter"
            // "Other" mixes shops, so a line through it would draw price changes that never happened: dots only.
            stroke={s.other ? 'none' : `var(--color-${s.key})`}
            strokeWidth={2}
            // Dots only while they stay apart; a long series reads as its line, with the hover dot.
            dot={s.other || s.points.length <= DOTS_UP_TO ? { r: s.other ? 3 : 4, fill: `var(--color-${s.key})`, strokeWidth: 1, stroke: 'var(--card)' } : false}
            activeDot={{ r: 6, strokeWidth: 2, stroke: 'var(--card)' }}
            isAnimationActive={false}
          />
        ))}
      </LineChart>
    </ChartContainer>
  )
}
