import { describe, expect, it } from 'vitest'
import { details } from '@/test/fixtures'
import { fromFormValues, newReceipt, receiptFormSchema, toFormValues } from './receiptFormModel'

describe('receipt form model', () => {
  it('round-trips a receipt unchanged', () => {
    const receipt = details()
    expect(fromFormValues(toFormValues(receipt), receipt)).toEqual(receipt)
  })

  it('keeps fields the form does not edit', () => {
    const receipt = details({ job_id: 'job-9', total_vat: 1.23 })
    const saved = fromFormValues({ ...toFormValues(receipt), notes: 'hello' }, receipt)
    expect(saved).toMatchObject({ id: 'r-1', job_id: 'job-9', total_vat: 1.23, notes: 'hello' })
  })

  it('sends blank item numbers as 0 (the API needs non-null decimals) and blank text as null', () => {
    const receipt = details()
    const values = toFormValues(receipt)
    values.items = [{ name: '  ', vat: null, price: null }]
    values.shop.phone = ''
    values.tags = 'Shop; food'
    const saved = fromFormValues(values, receipt)
    expect(saved.items).toEqual([{ name: null, vat: 0, price: 0 }])
    expect(saved.shop?.phone).toBeNull()
    expect(saved.tags).toEqual(['shop', 'food'])
  })

  it('requires a day', () => {
    const values = toFormValues(newReceipt())
    expect(receiptFormSchema.safeParse(values).success).toBe(true)
    expect(receiptFormSchema.safeParse({ ...values, day: '' }).success).toBe(false)
  })
})
