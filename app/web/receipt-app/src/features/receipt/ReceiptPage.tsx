import { ArrowLeft } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router'
import { ReceiptEditor } from './ReceiptEditor'

/** Full-page editor (used on small screens, and for direct links). */
export function ReceiptPage() {
  const { receiptId = '' } = useParams()
  const navigate = useNavigate()

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Link to="/receipts" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> All receipts
      </Link>
      <ReceiptEditor key={receiptId} receiptId={receiptId} onDeleted={() => navigate('/receipts')} />
    </div>
  )
}
