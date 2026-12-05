import { describe, expect, it } from 'vitest'
import { summary } from '@/test/fixtures'
import {
  addTag,
  currentMonth,
  dailyTotals,
  filterReceipts,
  groupByMonth,
  itemsTotal,
  kindOf,
  lastThirtyDays,
  monthLabel,
  monthRange,
  parseTags,
  removeTag,
  shiftMonth,
  sortNewestFirst,
  sumTotals,
  toggleTag,
} from './receipts'

describe('date ranges (to is exclusive)', () => {
  it('a month covers exactly that calendar month', () => {
    expect(monthRange('2026-02')).toEqual({ from: '2026-02-01', to: '2026-03-01' })
    expect(monthRange('2026-12')).toEqual({ from: '2026-12-01', to: '2027-01-01' })
  })

  it('steps months across year boundaries', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
    expect(shiftMonth('2026-01', -1)).toBe('2025-12')
    expect(currentMonth(new Date(2026, 11, 5))).toBe('2026-12')
    expect(monthLabel('2026-02')).toBe('February 2026')
  })

  it('the default covers the last 30 days including today', () => {
    expect(lastThirtyDays(new Date(2026, 11, 5))).toEqual({ from: '2026-11-05', to: '2026-12-06' })
  })
})

describe('filterReceipts', () => {
  const receipts = [
    summary({ id: 'a', shop: 'Coop', tags: ['shop'], total: 42.1, day: '2026-11-03' }),
    summary({ id: 'b', shop: 'Bar Centrale', tags: ['bar'], total: 3.5, day: '2026-11-05' }),
  ]

  it.each([
    ['coop', ['a']],
    ['BAR', ['b']],
    ['shop', ['a']],
    ['42.1', ['a']],
    ['2026-11-05', ['b']],
    ['', ['a', 'b']],
  ])('search "%s"', (term, ids) => {
    expect(filterReceipts(receipts, term, null).map((r) => r.id)).toEqual(ids)
  })

  it('restricts to the selected day', () => {
    expect(filterReceipts(receipts, '', '2026-11-03').map((r) => r.id)).toEqual(['a'])
  })
})

describe('grouping and totals', () => {
  const receipts = sortNewestFirst([
    summary({ id: 'oct', day: '2026-10-30', total: 10 }),
    summary({ id: 'nov1', day: '2026-11-01', total: 0.1 }),
    summary({ id: 'nov2', day: '2026-11-01', total: 0.2 }),
  ])

  it('groups by month, newest first, with float-safe totals', () => {
    const groups = groupByMonth(receipts)
    expect(groups.map((g) => [g.key, g.label, g.total])).toEqual([
      ['2026-11', 'November 2026', 0.3],
      ['2026-10', 'October 2026', 10],
    ])
  })

  it('sums per day, oldest first', () => {
    expect(dailyTotals(receipts)).toEqual([
      { day: '2026-10-30', label: 'Oct 30', total: 10 },
      { day: '2026-11-01', label: 'Nov 01', total: 0.3 },
    ])
  })

  it('totals receipts without float drift', () => {
    expect(sumTotals([summary({ total: 0.1 }), summary({ total: 0.2 })])).toBe(0.3)
  })

  it('totals item prices, ignoring blanks', () => {
    expect(itemsTotal([{ price: 1.1 }, { price: 2.2 }, { price: Number.NaN }])).toBe(3.3)
  })
})

describe('tags', () => {
  it('picks the icon with the old precedence: bar, then shop, then pharmacy', () => {
    expect(kindOf(['shop', 'BAR'])).toBe('bar')
    expect(kindOf(['pharmacy', 'shop'])).toBe('shop')
    expect(kindOf(['pharmacy'])).toBe('pharmacy')
    expect(kindOf(['food'])).toBeNull()
  })

  it('parses and appends the ";"-separated text', () => {
    expect(parseTags(' Shop ; ;Food')).toEqual(['shop', 'food'])
    expect(addTag('shop', 'bar')).toBe('shop;bar')
    expect(addTag('shop;bar', 'bar')).toBe('shop;bar')
    expect(addTag('', 'bar')).toBe('bar')
    expect(addTag('shop', ' Gifts ')).toBe('shop;gifts')
    expect(removeTag('shop;bar;food', 'bar')).toBe('shop;food')
    expect(toggleTag('shop;bar', 'bar')).toBe('shop')
    expect(toggleTag('shop', 'bar')).toBe('shop;bar')
  })
})
