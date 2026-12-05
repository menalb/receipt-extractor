import type { ReceiptSummary } from '@/api/types'
import { type DayRange, type KnownTag, kindOf, monthLabel, monthRange, round2, shiftMonth, sumTotals } from './receipts'

/** The `count` months ending with `end` ("yyyy-MM"), oldest first. */
export const trailingMonths = (end: string, count = 12) =>
  Array.from({ length: count }, (_, i) => shiftMonth(end, i - count + 1))

/** Day range covering the `count` months ending with `end`. */
export function trailingRange(end: string, count = 12): DayRange {
  return { from: monthRange(shiftMonth(end, -(count - 1))).from, to: monthRange(end).to }
}

export const inMonth = (receipts: ReceiptSummary[], month: string) => receipts.filter((r) => r.day.startsWith(month))

export interface MonthTotal {
  month: string // yyyy-MM
  label: string // e.g. "Dec"
  total: number
  count: number
}

/** Total and count for each of `months`, zero for months without receipts. */
export function monthTotals(receipts: ReceiptSummary[], months: string[]): MonthTotal[] {
  return months.map((month) => {
    const these = inMonth(receipts, month)
    return { month, label: monthLabel(month).slice(0, 3), total: sumTotals(these), count: these.length }
  })
}

export interface Change {
  delta: number
  /** Relative change, or null when the previous value was zero. */
  percent: number | null
}

/** Rounds .5 away from zero, so a rise and a fall of the same size show the same percentage. */
const roundHalfAway = (n: number) => Math.sign(n) * Math.round(Math.abs(n))

export function change(current: number, previous: number): Change {
  return {
    delta: round2(current - previous),
    percent: previous === 0 ? null : roundHalfAway(((current - previous) / previous) * 100),
  }
}

export interface TagSpend {
  tag: KnownTag | 'other'
  total: number
  count: number
}

/** Spend per receipt kind (the list icon's bar / shop / pharmacy, else "other"), largest first, empty ones left out. */
export function spendByTag(receipts: ReceiptSummary[]): TagSpend[] {
  const groups = new Map<TagSpend['tag'], TagSpend>()
  for (const r of receipts) {
    const tag = kindOf(r.tags) ?? 'other'
    const group = groups.get(tag) ?? { tag, total: 0, count: 0 }
    group.total = round2(group.total + r.total)
    group.count++
    groups.set(tag, group)
  }
  return [...groups.values()].filter((g) => g.total > 0).sort((a, b) => b.total - a.total)
}

export interface ShopSpend {
  shop: string
  total: number
  count: number
}

/**
 * The shops with the highest spend. Names are matched ignoring case and spacing, and shown in their
 * most common spelling (ties go to the one with more capitals, e.g. "Coop" over "coop").
 */
export function topShops(receipts: ReceiptSummary[], limit = 5): ShopSpend[] {
  const groups = new Map<string, ShopSpend & { spellings: Map<string, number> }>()
  for (const r of receipts) {
    const name = r.shop?.trim().replace(/\s+/g, ' ') || 'Unknown shop'
    const key = name.toLocaleLowerCase()
    const group = groups.get(key) ?? { shop: name, total: 0, count: 0, spellings: new Map() }
    group.total = round2(group.total + r.total)
    group.count++
    group.spellings.set(name, (group.spellings.get(name) ?? 0) + 1)
    groups.set(key, group)
  }
  const capitals = (s: string) => s.replace(/[^A-Z]/g, '').length
  return [...groups.values()]
    .map(({ spellings, ...group }) => ({
      ...group,
      shop: [...spellings].sort(([a, n], [b, m]) => m - n || capitals(b) - capitals(a))[0][0],
    }))
    .sort((a, b) => b.total - a.total || a.shop.localeCompare(b.shop))
    .slice(0, limit)
}
