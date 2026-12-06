import { useNavigate, useParams } from 'react-router'
import { BackButton } from '@/components/BackButton'
import { ReceiptEditor } from './ReceiptEditor'

/** Full-page editor (used on small screens, and for direct links). */
export function ReceiptPage() {
  const { receiptId = '' } = useParams()
  const navigate = useNavigate()

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <title>Receipt · Receipts</title>
      <h1 className="sr-only">Receipt</h1>
      <BackButton />
      <ReceiptEditor key={receiptId} receiptId={receiptId} onDeleted={() => navigate('/receipts')} />
    </div>
  )
}
