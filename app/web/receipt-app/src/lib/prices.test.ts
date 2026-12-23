import { describe, expect, it } from 'vitest'
import type { ItemPriceLine } from '@/api/types'
import { normaliseItemName, pointId, priceSteps, shopSeries, splitLines, type DatedLine, type ShopSeries } from './prices'

const line = (overrides: Partial<DatedLine> = {}): DatedLine => ({
  receipt_id: 'r1',
  day: '2024-01-10',
  shop: 'Bar Uno',
  raw_name: 'CAFFE',
  key: 'CAFFE',
  quantity: 1,
  unit_price: 1.2,
  line_price: 1.2,
  ambiguous: false,
  ...overrides,
})

const series = (prices: number[]): ShopSeries => ({
  key: 's0',
  name: 'Bar Uno',
  other: false,
  points: prices.map((price, i) => {
    const day = `2024-01-${String(i + 1).padStart(2, '0')}`
    return { t: i, day, shop: 'Bar Uno', price, receiptId: `r${i + 1}` }
  }),
})

describe('normaliseItemName', () => {
  it('matches the backend normalisation', () => {
    expect(normaliseItemName("  caffè  ’macchiato'* ")).toBe('CAFFE MACCHIATO')
    expect(normaliseItemName(null)).toBe('')
  })
})

describe('splitLines', () => {
  const lines = [
    line({ receipt_id: 'a', unit_price: 1.2 }),
    line({ receipt_id: 'b', unit_price: 1.3 }),
    line({ receipt_id: 'c', unit_price: 101.4 }),
    line({ receipt_id: 'd', unit_price: 1.4, ambiguous: true }),
    line({ receipt_id: 'e', key: 'CAFFE ORZO', unit_price: 1.5 }),
  ]

  it('leaves out ambiguous lines and prices far from the median of their spelling', () => {
    const { kept, excluded } = splitLines(lines, new Set())

    expect(kept.map((l) => l.receipt_id)).toEqual(['a', 'b', 'e'])
    expect(excluded.map((e) => [e.line.receipt_id, e.reason])).toEqual([
      ['c', 'outlier'],
      ['d', 'ambiguous'],
    ])
  })

  it('leaves out a line that is about double the usual price (two items read as one)', () => {
    const doubled = [line({ receipt_id: 'a', unit_price: 1.3 }), line({ receipt_id: 'b', unit_price: 1.4 }), line({ receipt_id: 'c', unit_price: 2.6 })]

    expect(splitLines(doubled, new Set()).excluded.map((e) => e.line.receipt_id)).toEqual(['c'])
  })

  it('leaves out lines whose receipt has no date, even when included', () => {
    const undated: ItemPriceLine = { ...line({ receipt_id: 'x' }), day: null }

    const { kept, excluded } = splitLines([line({ receipt_id: 'a' }), undated], new Set([pointId(undated)]))

    expect(kept.map((l) => l.receipt_id)).toEqual(['a'])
    expect(excluded.map((e) => [e.line.receipt_id, e.reason])).toEqual([['x', 'undated']])
  })

  it('keeps lines the user included', () => {
    const { kept, excluded } = splitLines(lines, new Set([pointId(lines[2])]))

    expect(kept.map((l) => l.receipt_id)).toEqual(['a', 'b', 'c', 'e'])
    expect(excluded).toHaveLength(1)
  })
})

describe('shopSeries', () => {
  it('groups shops case-insensitively, most lines first, and folds the rest into Other', () => {
    const lines = [
      line({ shop: 'Bar Uno', day: '2024-03-01' }),
      line({ shop: 'BAR UNO', day: '2024-01-01' }),
      line({ shop: 'Bar Uno', day: '2024-02-01' }),
      line({ shop: 'Bar Due' }),
      line({ shop: 'Bar Due' }),
      line({ shop: 'Bar Tre' }),
      line({ shop: null }),
      line({ shop: 'Bar Quattro', day: '2023-12-01' }),
    ]

    const result = shopSeries(lines)

    expect(result.map((s) => [s.key, s.name, s.points.length])).toEqual([
      ['s0', 'Bar Uno', 3],
      ['s1', 'Bar Due', 2],
      ['s2', 'Bar Quattro', 1],
      ['other', 'Other shops', 2],
    ])
    expect(result[0].points.map((p) => p.day)).toEqual(['2024-01-01', '2024-02-01', '2024-03-01'])
    expect(result[3].points.map((p) => p.shop)).toEqual(['Bar Tre', 'Unknown shop'])
  })

  it('has no Other series when there are few shops', () => {
    expect(shopSeries([line()]).map((s) => s.key)).toEqual(['s0'])
  })
})

describe('priceSteps', () => {
  it('reports each lasting price change with the first receipt at the new price', () => {
    const steps = priceSteps(series([1.2, 1.2, 1.3, 1.3, 1.3, 1.4, 1.4]))

    expect(steps).toEqual([
      { shop: 'Bar Uno', from: 1.2, to: 1.3, day: '2024-01-03', receiptId: 'r3' },
      { shop: 'Bar Uno', from: 1.3, to: 1.4, day: '2024-01-06', receiptId: 'r6' },
    ])
  })

  it('ignores a single odd receipt between equal prices', () => {
    expect(priceSteps(series([1.2, 1.2, 1.5, 1.2, 1.2]))).toEqual([])
  })

  it('reports a change on the latest receipt', () => {
    expect(priceSteps(series([1.2, 1.2, 1.3]))).toEqual([
      { shop: 'Bar Uno', from: 1.2, to: 1.3, day: '2024-01-03', receiptId: 'r3' },
    ])
  })

  it('compares prices to the cent', () => {
    expect(priceSteps(series([1.2, 1.2000001, 1.2]))).toEqual([])
    expect(priceSteps(series([]))).toEqual([])
  })
})
