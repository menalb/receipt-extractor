import { format } from 'date-fns'
import type { ItemPriceLine } from '@/api/types'
import { parseDay } from './receipts'

/** Same normalisation as the backend's ItemNameParser.Normalise: upper case, no accents, no ' ’ *, single spaces. */
export function normaliseItemName(text: string | null | undefined) {
  return (text ?? '')
    .toLocaleUpperCase('en')
    .normalize('NFD')
    .replace(/[̀-ͯ'’*]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Stable id of a line, used to remember which excluded points the user included. */
export const pointId = (line: Pick<ItemPriceLine, 'receipt_id' | 'raw_name'>) => `${line.receipt_id}::${line.raw_name}`

/** `undated`: the receipt has no date, so the line can't be placed in time (and can't be included). */
export type ExclusionReason = 'ambiguous' | 'outlier' | 'undated'

/** A line whose receipt has a date: the only kind that can be plotted. */
export type DatedLine = ItemPriceLine & { day: string }

export interface ExcludedLine {
  line: ItemPriceLine
  reason: ExclusionReason
}

/**
 * A unit price this many times off its spelling's median is taken for a misread: OCR'd decimals
 * (€101.40 for €1.40) and two items read as one (€3.00 for a €1.40 espresso) both land past it,
 * while real price rises over a few years stay well inside.
 */
const OUTLIER_FACTOR = 1.8

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

/**
 * Splits the lines into the ones to plot and the ones left out: ambiguous lines and implausible
 * unit prices (vs the median of the same spelling). Lines whose id is in `included` are kept, unless
 * the receipt has no date.
 */
export function splitLines(lines: ItemPriceLine[], included: ReadonlySet<string>) {
  const medians = new Map<string, number>()
  for (const key of new Set(lines.map((l) => l.key))) {
    const prices = lines.filter((l) => l.key === key && !l.ambiguous && l.unit_price > 0).map((l) => l.unit_price)
    if (prices.length) medians.set(key, median(prices))
  }

  const kept: DatedLine[] = []
  const excluded: ExcludedLine[] = []
  for (const line of lines) {
    if (!line.day) {
      excluded.push({ line, reason: 'undated' })
      continue
    }
    const m = medians.get(line.key)
    const reason: ExclusionReason | null = line.ambiguous
      ? 'ambiguous'
      : m === undefined || line.unit_price <= 0 || line.unit_price > m * OUTLIER_FACTOR || line.unit_price < m / OUTLIER_FACTOR
        ? 'outlier'
        : null
    if (reason && !included.has(pointId(line))) excluded.push({ line, reason })
    else kept.push({ ...line, day: line.day })
  }
  return { kept, excluded }
}

export interface PricePoint {
  /** Day as a timestamp, for a time-scaled axis. */
  t: number
  day: string
  shop: string
  price: number
  receiptId: string
}

export interface ShopSeries {
  /** Stable chart key: s0…s2 for the named shops by rank, "other" for the rest. */
  key: string
  name: string
  other: boolean
  points: PricePoint[]
}

/** Named series shown before the rest fold into "Other": only three hues stay distinguishable when lines cross. */
export const MAX_NAMED_SHOPS = 3

const cleanShop = (shop: string | null) => shop?.trim().replace(/\s+/g, ' ') || 'Unknown shop'

/** One series per shop (grouped case-insensitively, most lines first), the shops past `limit` folded into "Other". */
export function shopSeries(lines: DatedLine[], limit = MAX_NAMED_SHOPS): ShopSeries[] {
  const groups = new Map<string, { spellings: Map<string, number>; lines: DatedLine[] }>()
  for (const line of lines) {
    const name = cleanShop(line.shop)
    const id = name.toLocaleLowerCase()
    const group = groups.get(id) ?? { spellings: new Map<string, number>(), lines: [] as DatedLine[] }
    group.spellings.set(name, (group.spellings.get(name) ?? 0) + 1)
    group.lines.push(line)
    groups.set(id, group)
  }

  const shops = [...groups.values()]
    .map((g) => ({ name: [...g.spellings].sort(([, a], [, b]) => b - a)[0][0], lines: g.lines }))
    .sort((a, b) => b.lines.length - a.lines.length || a.name.localeCompare(b.name))

  const toPoints = (shopLines: { name: string; lines: DatedLine[] }[]) =>
    shopLines
      .flatMap((s) =>
        s.lines.map((l) => ({ t: parseDay(l.day).getTime(), day: l.day, shop: s.name, price: l.unit_price, receiptId: l.receipt_id })),
      )
      .sort((a, b) => a.t - b.t)

  const series: ShopSeries[] = shops
    .slice(0, limit)
    .map((s, i) => ({ key: `s${i}`, name: s.name, other: false, points: toPoints([s]) }))
  const rest = shops.slice(limit)
  if (rest.length) series.push({ key: 'other', name: 'Other shops', other: true, points: toPoints(rest) })
  return series
}

export interface PriceStep {
  shop: string
  from: number
  to: number
  day: string
  receiptId: string
}

const cents = (n: number) => Math.round(n * 100)

/**
 * Price changes within one shop's points (oldest first). Equal prices collapse into runs; a change
 * counts when the new price holds for at least two receipts, or is the latest price - so a single
 * odd receipt between two equal prices is not reported as two changes.
 */
export function priceSteps(series: ShopSeries): PriceStep[] {
  const runs: PricePoint[][] = []
  for (const point of series.points) {
    const last = runs.at(-1)
    if (last && cents(last[0].price) === cents(point.price)) last.push(point)
    else runs.push([point])
  }

  const steps: PriceStep[] = []
  let current = runs[0]?.[0].price
  runs.slice(1).forEach((run, i) => {
    const isLatest = i === runs.length - 2
    const price = run[0].price
    if (cents(price) !== cents(current!) && (run.length >= 2 || isLatest)) {
      steps.push({ shop: series.name, from: current!, to: price, day: run[0].day, receiptId: run[0].receiptId })
      current = price
    }
  })
  return steps
}

/** e.g. "17 Jun 2024" */
export const formatLongDay = (day: string) => format(parseDay(day), 'd MMM yyyy')
