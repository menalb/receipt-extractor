import { useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { useRegisterReceipt } from '@/api/receipts'
import { newReceipt } from './receiptFormModel'
import { ReceiptForm } from './ReceiptForm'

/** Manual entry of a receipt (no photo). */
export function RegisterReceiptPage() {
  const [receipt] = useState(() => newReceipt())
  const register = useRegisterReceipt()
  const navigate = useNavigate()

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Link to="/receipts" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> All receipts
      </Link>
      <h1 className="text-2xl font-semibold">New receipt</h1>
      <ReceiptForm
        receipt={receipt}
        onSave={async (saved) => {
          await register.mutateAsync(saved)
          toast.success('Receipt added')
          navigate('/receipts')
        }}
      />
    </div>
  )
}
