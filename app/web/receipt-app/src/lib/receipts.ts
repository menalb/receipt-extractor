import { addDays, addMonths, format, parse, parseISO, startOfMonth, subDays } from 'date-fns'
import type { ReceiptItem, ReceiptSummary } from '@/api/types'

export const DAY_FORMAT = 'yyyy-MM-dd'
export const MONTH_FORMAT = 'yyyy-MM'

/** Date range for GET /receipts: `from` inclusive, `to` exclusive (the API filters day >= from and day < to). */
export interface DayRange {
  from: string
  to: string
}

export const toDay = (date: Date) => format(date, DAY_FORMAT)
export const parseDay = (day: string) => parseISO(day)

/** The default list: the last 30 days, today included. */
export function lastThirtyDays(today: Date = new Date()): DayRange {
  return { from: toDay(subDays(today, 30)), to: toDay(addDays(today, 1)) }
}

/** A calendar month ("yyyy-MM"). */
export function monthRange(month: string): DayRange {
  const first = startOfMonth(parse(month, MONTH_FORMAT, new Date()))
  return { from: toDay(first), to: toDay(addMonths(first, 1)) }
}

/** The current calendar month ("yyyy-MM"). */
export const currentMonth = (today: Date = new Date()) => format(today, MONTH_FORMAT)

/** The month `delta` months before/after `month` ("yyyy-MM"). */
export const shiftMonth = (month: string, delta: number) =>
  format(addMonths(parse(month, MONTH_FORMAT, new Date()), delta), MONTH_FORMAT)

/** e.g. "December 2026". */
export const monthLabel = (month: string) => format(parse(month, MONTH_FORMAT, new Date()), 'MMMM yyyy')

export const round2 = (n: number) => Math.round(n * 100) / 100

const moneyFormat = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'EUR' })
export const formatMoney = (n: number | null | undefined) => moneyFormat.format(n ?? 0)

export const formatDay = (day: string) => parseDay(day).toLocaleDateString()

/** e.g. "Thu 5 Nov" - the date on a list row. */
export const formatShortDay = (day: string) => format(parseDay(day), 'EEE d MMM')

export const sumTotals = (receipts: Pick<ReceiptSummary, 'total'>[]) =>
  round2(receipts.reduce((sum, r) => sum + r.total, 0))

/** Free-text search over shop, date, tags and total; optionally restricted to one day. */
export function filterReceipts(receipts: ReceiptSummary[], search: string, selectedDay: string | null) {
  const term = search.trim().toLocaleLowerCase()
  return receipts.filter((r) => {
    if (selectedDay && r.day !== selectedDay) return false
    if (!term) return true
    return [r.shop ?? '', formatDay(r.day), r.day, r.tags.join(' '), String(r.total)].some((field) =>
      field.toLocaleLowerCase().includes(term),
    )
  })
}

export const sortNewestFirst = (receipts: ReceiptSummary[]) =>
  [...receipts].sort((a, b) => b.day.localeCompare(a.day))

export interface MonthGroup {
  key: string // yyyy-MM
  label: string // e.g. "November 2026"
  total: number
  receipts: ReceiptSummary[]
}

/** Groups (already sorted) receipts by calendar month, keeping their order. */
export function groupByMonth(receipts: ReceiptSummary[]): MonthGroup[] {
  const groups = new Map<string, MonthGroup>()
  for (const receipt of receipts) {
    const key = receipt.day.slice(0, 7)
    let group = groups.get(key)
    if (!group) {
      group = { key, label: format(parseDay(receipt.day), 'MMMM yyyy'), total: 0, receipts: [] }
      groups.set(key, group)
    }
    group.receipts.push(receipt)
    group.total = round2(group.total + receipt.total)
  }
  return [...groups.values()]
}

export interface DailyTotal {
  day: string
  label: string // e.g. "Nov 05"
  total: number
}

/** Spend per day, oldest first - the data behind the bar chart. */
export function dailyTotals(receipts: ReceiptSummary[]): DailyTotal[] {
  const totals = new Map<string, number>()
  for (const r of receipts) {
    totals.set(r.day, round2((totals.get(r.day) ?? 0) + r.total))
  }
  return [...totals.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, total]) => ({ day, label: format(parseDay(day), 'MMM dd'), total }))
}

export const itemsTotal = (items: Pick<ReceiptItem, 'price'>[]) =>
  round2(items.reduce((sum, item) => sum + (Number(item.price) || 0), 0))

/** The quick-pick tags offered in the editor, each with an icon. */
export const DEFAULT_TAGS = ['shop', 'bar', 'pharmacy'] as const
export type KnownTag = (typeof DEFAULT_TAGS)[number]

/** Which icon a receipt gets in the list (first match wins, same precedence as before). */
export function kindOf(tags: string[]): KnownTag | null {
  const lower = tags.map((t) => t.toLowerCase())
  if (lower.includes('bar')) return 'bar'
  if (lower.includes('shop')) return 'shop'
  if (lower.includes('pharmacy')) return 'pharmacy'
  return null
}

/** Tags are edited as one "a;b;c" text field. */
export const parseTags = (text: string) =>
  text
    .split(';')
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean)

export const formatTags = (tags: string[]) => tags.join(';')

export function addTag(text: string, tag: string) {
  const tags = parseTags(text)
  const added = parseTags(tag).filter((t) => !tags.includes(t))
  return formatTags([...tags, ...added])
}

export const removeTag = (text: string, tag: string) => formatTags(parseTags(text).filter((t) => t !== tag))

/** Adds the tag, or removes it if it's already there (the quick-pick chips). */
export const toggleTag = (text: string, tag: string) =>
  parseTags(text).includes(tag) ? removeTag(text, tag) : addTag(text, tag)
