import type { ReceiptDetails } from '@/api/types'

const SECTION_COLOR = '#FD7E14'

/** Downloads the receipt as an .xlsx with the same layout as the Blazor export. */
export async function exportReceiptToExcel(receipt: ReceiptDetails) {
  // Loaded on demand: the export is rare and the library shouldn't weigh on first load.
  const { default: writeExcelFile } = await import('write-excel-file/browser')

  const label = (value: string) => ({ value, fontWeight: 'bold' as const })
  const section = (value: string) => ({ value, fontWeight: 'bold' as const, textColor: SECTION_COLOR })
  const text = (value: string | null | undefined) => (value ? { value } : null)
  const number = (value: number | null | undefined) => (value == null ? null : { value: Number(value), type: Number })

  const shop = receipt.shop
  const rows = [
    [label('Day'), text(receipt.day), label('Total'), number(receipt.total)],
    [section('Shop')],
    [label('Name'), text(shop?.name)],
    [label('Owner'), text(shop?.owner)],
    [label('Address'), text(shop?.address)],
    [label('City'), text(shop?.city)],
    [label('Phone'), text(shop?.phone)],
    [label('VAT'), text(shop?.vat)],
    [section('Items')],
    [label('Name'), label('VAT'), label('Price')],
    ...receipt.items.map((item) => [text(item.name), number(item.vat), number(item.price)]),
  ]

  await writeExcelFile(rows, { sheet: 'Receipt' }).toFile(`export-${receipt.id || 'new-receipt'}.xlsx`)
}
