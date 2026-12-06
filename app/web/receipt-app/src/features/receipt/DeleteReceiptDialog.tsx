import type { RefObject } from 'react'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'

/** Confirmation before deleting; opened from the receipt's ⋯ menu. */
export function DeleteReceiptDialog({
  open,
  onOpenChange,
  onConfirm,
  returnFocusTo,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: () => void
  /**
   * Where focus goes when the dialog closes. Radix would return it to the menu item that opened the
   * dialog, which no longer exists once the menu has closed, so focus would drop to <body>.
   */
  returnFocusTo?: RefObject<HTMLElement | null>
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent
        onCloseAutoFocus={(e) => {
          e.preventDefault()
          // After a delete the editor is gone: then the page decides where focus goes.
          if (returnFocusTo?.current?.isConnected) returnFocusTo.current.focus()
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>Delete this receipt?</AlertDialogTitle>
          <AlertDialogDescription>This can&apos;t be undone.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={onConfirm}>
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
