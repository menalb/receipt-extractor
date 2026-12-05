import { useRef, useState, type ReactElement } from 'react'
import { CheckCircle2, LoaderCircle, PencilLine, Plus, Upload } from 'lucide-react'
import { Link } from 'react-router'
import { UPLOAD_TYPES, uploadReceiptImage } from '@/api/receipts'
import { useApi } from '@/api/useApi'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { useReceiptNotifications } from '@/features/notifications/notifications'

type UploadState = { kind: 'idle' } | { kind: 'uploading' } | { kind: 'done' } | { kind: 'error'; message: string }

/** Add a receipt by uploading a photo (processed in the background) or by filling in the form. */
export function AddReceiptDialog({ trigger }: { trigger?: ReactElement } = {}) {
  const api = useApi()
  const { watchForProcessedReceipts } = useReceiptNotifications()
  const fileInput = useRef<HTMLInputElement>(null)
  const [state, setState] = useState<UploadState>({ kind: 'idle' })

  async function upload(file: File | undefined) {
    if (!file) return
    setState({ kind: 'uploading' })
    try {
      // Listen before uploading, so a fast analysis can't finish before we're connected.
      watchForProcessedReceipts()
      await uploadReceiptImage(api, file)
      setState({ kind: 'done' })
    } catch (e) {
      setState({ kind: 'error', message: e instanceof Error ? e.message : 'Upload failed' })
    } finally {
      if (fileInput.current) fileInput.current.value = ''
    }
  }

  const uploading = state.kind === 'uploading'

  return (
    <Dialog onOpenChange={(open) => open && setState({ kind: 'idle' })}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button>
            <Plus aria-hidden />
            Add receipt
          </Button>
        )}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add a receipt</DialogTitle>
          <DialogDescription>Upload a photo to have it read automatically, or type it in.</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col items-center gap-4 py-2 text-center">
          <input
            ref={fileInput}
            type="file"
            accept={UPLOAD_TYPES.join(',')}
            className="sr-only"
            aria-label="Receipt photo"
            onChange={(e) => void upload(e.target.files?.[0])}
            disabled={uploading}
          />
          <Button onClick={() => fileInput.current?.click()} disabled={uploading}>
            {uploading ? <LoaderCircle className="animate-spin" aria-hidden /> : <Upload aria-hidden />}
            {uploading ? 'Uploading…' : 'Upload photo'}
          </Button>

          {state.kind === 'done' && (
            <p className="flex items-start gap-2 text-sm" role="status">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden />
              Uploaded. The receipt is being processed; you&apos;ll get a notification when it&apos;s ready, and you
              can keep using the app meanwhile.
            </p>
          )}
          {state.kind === 'error' && (
            <p className="text-sm text-destructive" role="alert">
              {state.message}
            </p>
          )}

          {!uploading && (
            <>
              <span className="text-xs tracking-wide text-muted-foreground uppercase">or</span>
              <Button asChild>
                <Link to="/register-receipt">
                  <PencilLine aria-hidden />
                  Fill in manually
                </Link>
              </Button>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
