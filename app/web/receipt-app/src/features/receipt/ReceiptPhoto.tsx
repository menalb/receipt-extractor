import { useState } from 'react'
import { useReceiptImageUrl } from '@/api/receipts'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'

/** The receipt's photo as a small tile beside the title; tap to see it larger. Nothing if it has none. */
export function ReceiptPhoto({ receiptId }: { receiptId: string }) {
  const [open, setOpen] = useState(false)
  const { data: url, isPending, isError } = useReceiptImageUrl(receiptId, true)

  if (isPending) return <Skeleton className="h-20 w-16 shrink-0 rounded-lg" />
  if (isError || !url) return null

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Show photo"
        className="h-20 w-16 shrink-0 overflow-hidden rounded-lg border shadow-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <img src={url} alt="" className="size-full object-cover" />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Receipt photo</DialogTitle>
          </DialogHeader>
          <img src={url} alt="Receipt thumbnail" className="mx-auto max-h-[70vh] rounded-md" />
        </DialogContent>
      </Dialog>
    </>
  )
}
