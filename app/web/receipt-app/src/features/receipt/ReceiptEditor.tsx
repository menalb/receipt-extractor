import { useRef, useState } from 'react'
import { CircleAlert, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import { useDeleteReceipt, useReceipt, useUpdateReceipt } from '@/api/receipts'
import { Button } from '@/components/ui/button'
import { DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { DeleteReceiptDialog } from './DeleteReceiptDialog'
import { ReceiptForm } from './ReceiptForm'
import { ReceiptPhoto } from './ReceiptPhoto'

/** Loads one receipt and lets the user edit, export, view the photo of, or delete it. */
export function ReceiptEditor({ receiptId, onDeleted }: { receiptId: string; onDeleted: () => void }) {
  const { data: receipt, isPending, isError, error, refetch } = useReceipt(receiptId)
  const update = useUpdateReceipt()
  const remove = useDeleteReceipt()
  const [confirmDelete, setConfirmDelete] = useState(false)
  const menuButton = useRef<HTMLButtonElement>(null)

  if (isPending) {
    return (
      <div className="space-y-4" role="status">
        <span className="sr-only">Loading receipt…</span>
        <div className="flex gap-3">
          <Skeleton className="h-20 w-16 rounded-lg" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-6 w-1/2" />
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-7 w-1/4" />
          </div>
        </div>
        <Skeleton className="h-40 w-full rounded-xl" />
        <Skeleton className="h-56 w-full rounded-xl" />
      </div>
    )
  }

  if (isError || !receipt) {
    const notFound = error instanceof ApiError && error.status === 404
    return (
      <div className="flex flex-col items-center gap-3 px-4 py-12 text-center">
        <CircleAlert className="size-8 text-muted-foreground" aria-hidden />
        <p className="font-medium">{notFound ? 'This receipt no longer exists.' : 'Couldn’t load this receipt.'}</p>
        {!notFound && <Button onClick={() => void refetch()}>Try again</Button>}
      </div>
    )
  }

  return (
    <>
      <ReceiptForm
        receipt={receipt}
        photo={<ReceiptPhoto receiptId={receipt.id} />}
        menuButtonRef={menuButton}
        onSave={async (saved) => {
          await update.mutateAsync(saved)
          toast.success('Receipt saved')
        }}
        menuItems={
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" disabled={remove.isPending} onSelect={() => setConfirmDelete(true)}>
              <Trash2 aria-hidden />
              Delete receipt
            </DropdownMenuItem>
          </>
        }
      />
      <DeleteReceiptDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        returnFocusTo={menuButton}
        onConfirm={() => {
          // Leave at once: the list already drops the receipt, the toast follows the API call.
          const deletion = remove.mutateAsync(receipt.id)
          toast.promise(deletion, {
            loading: 'Deleting receipt…',
            success: 'Receipt deleted',
            error: 'Deleting failed, the receipt is back in the list',
          })
          deletion.catch(() => {})
          onDeleted()
        }}
      />
    </>
  )
}
