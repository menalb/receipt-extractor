import { Bar, BarChart, CartesianGrid, Cell, XAxis, YAxis } from 'recharts'
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart'
import { formatMoney, type DailyTotal } from '@/lib/receipts'

const chartConfig = {
  total: { label: 'Spent', color: 'var(--chart-1)' },
} satisfies ChartConfig

/** Spend per day; clicking a bar filters the list to that day (click again to clear). */
export function SpendingChart({
  data,
  selectedDay,
  onSelectDay,
}: {
  data: DailyTotal[]
  selectedDay: string | null
  onSelectDay: (day: string) => void
}) {
  if (data.length === 0) return null

  return (
    <ChartContainer config={chartConfig} className="aspect-auto h-48 w-full">
      <BarChart
        data={data}
        accessibilityLayer
        title="Spent per day"
        desc="Bar chart. Use the arrow keys to move between days."
        margin={{ left: 0, right: 0 }}
      >
        <CartesianGrid vertical={false} />
        <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} minTickGap={16} />
        <YAxis tickLine={false} axisLine={false} width={40} />
        <ChartTooltip
          cursor={{ fillOpacity: 0.3 }}
          content={<ChartTooltipContent formatter={(value) => formatMoney(Number(value))} hideIndicator />}
        />
        <Bar
          dataKey="total"
          radius={4}
          className="cursor-pointer"
          onClick={(entry) => onSelectDay((entry as unknown as { payload: DailyTotal }).payload.day)}
        >
          {data.map((d) => (
            <Cell
              key={d.day}
              fill="var(--color-total)"
              fillOpacity={selectedDay && selectedDay !== d.day ? 0.35 : 1}
            />
          ))}
        </Bar>
      </BarChart>
    </ChartContainer>
  )
}
