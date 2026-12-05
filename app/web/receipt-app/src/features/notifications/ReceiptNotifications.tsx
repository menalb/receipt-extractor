import { useCallback, useEffect, useRef, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { receiptKeys } from '@/api/receipts'
import { useIdToken } from '@/api/useApi'
import { config } from '@/config'
import { NotificationsContext, parseProcessedMessage } from './notifications'

export function ReceiptNotificationsProvider({ children }: { children: ReactNode }) {
  const token = useIdToken()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const socket = useRef<WebSocket | null>(null)

  const onMessage = useCallback(
    (event: MessageEvent) => {
      const message = parseProcessedMessage(event.data)
      if (!message) return

      void queryClient.invalidateQueries({ queryKey: [...receiptKeys.all, 'list'] })
      toast.success('Receipt processed!', {
        duration: 8000,
        action: { label: 'Open', onClick: () => navigate(`/receipt/${message.receiptId}`) },
      })
    },
    [queryClient, navigate],
  )

  const watchForProcessedReceipts = useCallback(() => {
    const open = socket.current
    if (open && (open.readyState === WebSocket.OPEN || open.readyState === WebSocket.CONNECTING)) return
    if (!token) return

    // The $connect authorizer validates the id_token from the query string.
    const ws = new WebSocket(`${config.wsUrl}?idToken=${encodeURIComponent(token)}`)
    ws.onmessage = onMessage
    ws.onclose = () => {
      if (socket.current === ws) socket.current = null
    }
    socket.current = ws
  }, [token, onMessage])

  useEffect(() => () => socket.current?.close(1000, 'bye'), [])

  return (
    <NotificationsContext.Provider value={{ watchForProcessedReceipts }}>{children}</NotificationsContext.Provider>
  )
}
