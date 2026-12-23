// Wire types for the REST API. Field names match the JSON exactly (backend/Queries DTOs for reads,
// backend/Commands ReceiptDetails for writes - the same names on both sides).

export interface ReceiptSummary {
  id: string
  job_id: string | null
  day: string // yyyy-MM-dd
  shop: string | null
  total: number
  tags: string[]
}

export interface Shop {
  name: string | null
  owner: string | null
  vat: string | null
  phone: string | null
  address: string | null
  city: string | null
}

export interface ReceiptItem {
  name: string | null
  vat: number
  price: number
}

export interface ReceiptDetails {
  id: string
  job_id: string | null
  day: string // yyyy-MM-dd
  shop: Shop | null
  total: number | null
  total_vat: number | null
  items: ReceiptItem[]
  tags: string[]
  notes: string | null
}

export interface ReceiptsResponse {
  receipts: ReceiptSummary[]
}

export interface ReceiptResponse {
  receipt: ReceiptDetails
}

/** Images API (backend: record ApiResponse(Key, UploadURL), default PascalCase). */
export interface PresignedUrlResponse {
  Key: string
  UploadURL: string
}

/** WebSocket push from the notifier stack when the analyzer has stored a receipt. */
export interface ReceiptProcessedMessage {
  userId: string
  receiptId: string
}

/** Price tracker: one distinct normalised spelling of a receipt line (GET /items/search). */
export interface ItemSpelling {
  key: string
  count: number
  min_unit_price: number
  max_unit_price: number
  last_day: string | null // yyyy-MM-dd; null when none of its receipts has a date
}

export interface ItemSearchResponse {
  spellings: ItemSpelling[]
}

/** Price tracker: one receipt line with a chosen spelling (GET /items/prices). */
export interface ItemPriceLine {
  receipt_id: string
  day: string | null // yyyy-MM-dd; null when the receipt has no date (manual entry or unread by Textract)
  shop: string | null
  raw_name: string
  key: string
  quantity: number
  unit_price: number
  line_price: number
  /** The unit price couldn't be worked out reliably (e.g. a price in the name that doesn't divide the line price). */
  ambiguous: boolean
}

export interface ItemPricesResponse {
  lines: ItemPriceLine[]
}
