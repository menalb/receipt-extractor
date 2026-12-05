import { createContext, useContext } from 'react'
import type { ReceiptProcessedMessage } from '@/api/types'

export interface Notifications {
  /** Opens the socket (if needed) so we hear when a just-uploaded receipt has been processed. */
  watchForProcessedReceipts: () => void
}

export const NotificationsContext = createContext<Notifications | null>(null)

export function useReceiptNotifications() {
  const value = useContext(NotificationsContext)
  if (!value) throw new Error('useReceiptNotifications must be used inside ReceiptNotificationsProvider')
  return value
}

export function parseProcessedMessage(data: unknown): ReceiptProcessedMessage | null {
  if (typeof data !== 'string') return null
  try {
    const message = JSON.parse(data) as Partial<ReceiptProcessedMessage>
    return typeof message.receiptId === 'string' && message.receiptId
      ? { userId: message.userId ?? '', receiptId: message.receiptId }
      : null
  } catch {
    return null
  }
}
