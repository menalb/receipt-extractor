import type { ReceiptDetails, ReceiptSummary } from '@/api/types'

export const summary = (overrides: Partial<ReceiptSummary> = {}): ReceiptSummary => ({
  id: 'r-1',
  job_id: null,
  day: '2026-11-05',
  shop: 'Bar Centrale',
  total: 3.5,
  tags: ['bar'],
  ...overrides,
})

export const details = (overrides: Partial<ReceiptDetails> = {}): ReceiptDetails => ({
  id: 'r-1',
  job_id: 'job-1',
  day: '2026-11-05',
  shop: { name: 'Bar Centrale', owner: 'Rossi srl', vat: 'IT123', phone: null, address: 'Via Roma 1', city: 'Bologna' },
  total: 3.5,
  total_vat: 0.32,
  items: [
    { name: 'Cappuccino', vat: 10, price: 1.5 },
    { name: 'Brioche', vat: 10, price: 2 },
  ],
  tags: ['bar'],
  notes: null,
  ...overrides,
})
