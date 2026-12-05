import { useState } from 'react'
import { Image as ImageIcon, LoaderCircle } from 'lucide-react'
import { useReceiptImageUrl } from '@/api/receipts'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'

export function ImageDialog({ receiptId }: { receiptId: string }) {
  const [open, setOpen] = useState(false)
  const { data: url, isPending, isError } = useReceiptImageUrl(receiptId, open)

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="ghost" size="icon" title="Show photo" aria-label="Show photo">
          <ImageIcon aria-hidden />
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Receipt photo</DialogTitle>
        </DialogHeader>
        <div className="flex min-h-48 items-center justify-center">
          {isPending ? (
            <LoaderCircle className="size-6 animate-spin text-muted-foreground" aria-label="Loading photo" />
          ) : isError ? (
            <p className="text-sm text-destructive">Couldn&apos;t load the photo.</p>
          ) : url ? (
            <img src={url} alt="Receipt thumbnail" className="max-h-[70vh] rounded-md" />
          ) : (
            <p className="text-sm text-muted-foreground">No photo for this receipt.</p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
