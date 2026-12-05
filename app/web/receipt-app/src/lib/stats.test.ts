import { describe, expect, it } from 'vitest'
import { summary } from '@/test/fixtures'
import { change, monthTotals, spendByTag, topShops, trailingMonths, trailingRange } from './stats'

describe('trailing months', () => {
  it('lists the 12 months ending with the given one, across a year boundary', () => {
    const months = trailingMonths('2026-02')
    expect(months).toHaveLength(12)
    expect(months[0]).toBe('2025-03')
    expect(months.at(-1)).toBe('2026-02')
    expect(trailingRange('2026-02')).toEqual({ from: '2025-03-01', to: '2026-03-01' })
  })
})

describe('monthTotals', () => {
  it('sums each month and fills gaps with zero', () => {
    const receipts = [
      summary({ day: '2026-11-03', total: 0.1 }),
      summary({ day: '2026-11-20', total: 0.2 }),
      summary({ day: '2026-09-01', total: 5 }),
    ]
    expect(monthTotals(receipts, ['2026-09', '2026-10', '2026-11'])).toEqual([
      { month: '2026-09', label: 'Sep', total: 5, count: 1 },
      { month: '2026-10', label: 'Oct', total: 0, count: 0 },
      { month: '2026-11', label: 'Nov', total: 0.3, count: 2 },
    ])
  })
})

describe('change', () => {
  it('gives the difference and the rounded percentage', () => {
    expect(change(112, 100)).toEqual({ delta: 12, percent: 12 })
    expect(change(50, 80)).toEqual({ delta: -30, percent: -38 })
  })

  it('has no percentage when the previous month was zero', () => {
    expect(change(20, 0)).toEqual({ delta: 20, percent: null })
  })
})

describe('spendByTag', () => {
  it('groups by the receipt kind, largest first, with untagged as other', () => {
    const receipts = [
      summary({ tags: ['shop'], total: 40 }),
      summary({ tags: ['bar', 'shop'], total: 3 }),
      summary({ tags: [], total: 10 }),
      summary({ tags: ['gifts'], total: 5 }),
    ]
    expect(spendByTag(receipts)).toEqual([
      { tag: 'shop', total: 40, count: 1 },
      { tag: 'other', total: 15, count: 2 },
      { tag: 'bar', total: 3, count: 1 },
    ])
  })
})

describe('topShops', () => {
  it('merges names that differ only in case or spacing and keeps the top ones', () => {
    const receipts = [
      summary({ shop: 'coop', total: 10 }),
      summary({ shop: ' Coop ', total: 15 }),
      summary({ shop: 'Bar  Centrale', total: 3 }),
      summary({ shop: null, total: 7 }),
    ]
    expect(topShops(receipts, 2)).toEqual([
      { shop: 'Coop', total: 25, count: 2 },
      { shop: 'Unknown shop', total: 7, count: 1 },
    ])
  })
})
