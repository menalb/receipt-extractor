import { useState } from 'react'
import { useNavigate } from 'react-router'
import { BackButton } from '@/components/BackButton'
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
      <title>New receipt · Receipts</title>
      <h1 className="sr-only">New receipt</h1>
      <BackButton />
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
