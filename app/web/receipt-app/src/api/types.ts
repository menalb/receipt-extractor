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
