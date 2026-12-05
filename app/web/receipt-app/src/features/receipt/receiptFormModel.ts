import { z } from 'zod'
import type { ReceiptDetails } from '@/api/types'
import { formatTags, parseTags, round2, toDay } from '@/lib/receipts'

// Number inputs hand us strings; '' means "not filled in".
const optionalNumber = z.number({ error: 'Enter a number' }).nullable()

export const receiptFormSchema = z.object({
  day: z.string().min(1, 'Day is required'),
  tags: z.string(),
  total: optionalNumber,
  notes: z.string(),
  shop: z.object({
    name: z.string(),
    owner: z.string(),
    address: z.string(),
    city: z.string(),
    phone: z.string(),
    vat: z.string(),
  }),
  items: z.array(
    z.object({
      name: z.string(),
      vat: optionalNumber,
      price: optionalNumber,
    }),
  ),
})

export type ReceiptFormValues = z.infer<typeof receiptFormSchema>

/** For register({ setValueAs }) on number inputs. */
export const toNumberOrNull = (value: unknown) =>
  value === '' || value === null || value === undefined ? null : Number(value)

export const emptyItem = (): ReceiptFormValues['items'][number] => ({ name: '', vat: null, price: null })

export function newReceipt(today: Date = new Date()): ReceiptDetails {
  return {
    id: '',
    job_id: null,
    day: toDay(today),
    shop: null,
    total: null,
    total_vat: null,
    items: [],
    tags: [],
    notes: null,
  }
}

export function toFormValues(receipt: ReceiptDetails): ReceiptFormValues {
  const shop = receipt.shop
  return {
    day: receipt.day ?? '',
    tags: formatTags(receipt.tags ?? []),
    total: receipt.total ?? null,
    notes: receipt.notes ?? '',
    shop: {
      name: shop?.name ?? '',
      owner: shop?.owner ?? '',
      address: shop?.address ?? '',
      city: shop?.city ?? '',
      phone: shop?.phone ?? '',
      vat: shop?.vat ?? '',
    },
    items: (receipt.items ?? []).map((item) => ({
      name: item.name ?? '',
      vat: item.vat ?? null,
      price: item.price ?? null,
    })),
  }
}

const orNull = (s: string) => (s.trim() ? s.trim() : null)

/**
 * Back to the API shape. Item VAT/price default to 0 (the API models them as non-nullable
 * decimals); fields the form doesn't edit (id, job_id, total_vat) come from `base`.
 */
export function fromFormValues(values: ReceiptFormValues, base: ReceiptDetails): ReceiptDetails {
  return {
    ...base,
    day: values.day,
    tags: parseTags(values.tags),
    total: values.total == null ? null : round2(values.total),
    notes: orNull(values.notes),
    shop: {
      name: orNull(values.shop.name),
      owner: orNull(values.shop.owner),
      address: orNull(values.shop.address),
      city: orNull(values.shop.city),
      phone: orNull(values.shop.phone),
      vat: orNull(values.shop.vat),
    },
    items: values.items.map((item) => ({
      name: orNull(item.name),
      vat: round2(item.vat ?? 0),
      price: round2(item.price ?? 0),
    })),
  }
}
