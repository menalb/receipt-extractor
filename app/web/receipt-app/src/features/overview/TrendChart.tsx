import { Bar, BarChart, CartesianGrid, Cell, XAxis, YAxis } from 'recharts'
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart'
import { formatMoney, monthLabel } from '@/lib/receipts'
import type { MonthTotal } from '@/lib/stats'

const chartConfig = {
  total: { label: 'Spent', color: 'var(--chart-1)' },
} satisfies ChartConfig

const compact = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 })

/** Spend per month for the last 12 months; the selected month is emphasised; tap a month to open it. */
export function TrendChart({
  data,
  selected,
  onSelectMonth,
}: {
  data: MonthTotal[]
  selected: string
  onSelectMonth: (month: string) => void
}) {
  return (
    <ChartContainer config={chartConfig} className="aspect-auto h-44 w-full">
      <BarChart
        data={data}
        accessibilityLayer
        title="Spent per month, last 12 months"
        desc="Bar chart. Use the arrow keys to move between months."
        margin={{ left: 0, right: 0, top: 4 }}
      >
        <CartesianGrid vertical={false} />
        <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} interval="preserveStartEnd" />
        <YAxis tickLine={false} axisLine={false} width={36} tickFormatter={(v: number) => compact.format(v)} />
        <ChartTooltip
          cursor={{ fillOpacity: 0.3 }}
          content={
            <ChartTooltipContent
              hideIndicator
              labelFormatter={(_, payload) => {
                const month = (payload?.[0]?.payload as MonthTotal | undefined)?.month
                return month ? monthLabel(month) : ''
              }}
              formatter={(value) => formatMoney(Number(value))}
            />
          }
        />
        <Bar
          dataKey="total"
          radius={[4, 4, 0, 0]}
          maxBarSize={24}
          className="cursor-pointer"
          onClick={(entry) => onSelectMonth((entry as unknown as { payload: MonthTotal }).payload.month)}
        >
          {data.map((d) => (
            <Cell key={d.month} fill={d.month === selected ? 'var(--chart-emphasis)' : 'var(--color-total)'} />
          ))}
        </Bar>
      </BarChart>
    </ChartContainer>
  )
}
