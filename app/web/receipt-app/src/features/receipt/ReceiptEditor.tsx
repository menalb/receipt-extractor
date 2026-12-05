import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import { useDeleteReceipt, useReceipt, useUpdateReceipt } from '@/api/receipts'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { DeleteReceiptButton } from './DeleteReceiptButton'
import { ImageDialog } from './ImageDialog'
import { ReceiptForm } from './ReceiptForm'

/** Loads one receipt and lets the user edit, export, view the photo of, or delete it. */
export function ReceiptEditor({ receiptId, onDeleted }: { receiptId: string; onDeleted: () => void }) {
  const { data: receipt, isPending, isError, error, refetch } = useReceipt(receiptId)
  const update = useUpdateReceipt()
  const remove = useDeleteReceipt()

  if (isPending) {
    return (
      <div className="space-y-3" aria-label="Loading receipt">
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  if (isError || !receipt) {
    const notFound = error instanceof ApiError && error.status === 404
    return (
      <div className="rounded-md border p-4 text-sm">
        {notFound ? 'This receipt no longer exists.' : 'Couldn’t load this receipt.'}{' '}
        {!notFound && (
          <Button variant="link" className="h-auto p-0" onClick={() => void refetch()}>
            Try again
          </Button>
        )}
      </div>
    )
  }

  return (
    <ReceiptForm
      receipt={receipt}
      onSave={async (saved) => {
        await update.mutateAsync(saved)
        toast.success('Receipt saved')
      }}
      actions={
        <>
          <ImageDialog receiptId={receipt.id} />
          <DeleteReceiptButton
            disabled={remove.isPending}
            onConfirm={() =>
              remove.mutate(receipt.id, {
                onSuccess: () => {
                  toast.success('Receipt deleted')
                  onDeleted()
                },
                onError: () => toast.error('Deleting failed'),
              })
            }
          />
        </>
      }
    />
  )
}
