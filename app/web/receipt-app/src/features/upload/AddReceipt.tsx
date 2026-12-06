import { useEffect, useRef, useState, type ReactElement } from 'react'
import { Camera, CheckCircle2, Images, LoaderCircle, PencilLine, Plus } from 'lucide-react'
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
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from '@/components/ui/drawer'
import { useReceiptNotifications } from '@/features/notifications/notifications'
import { useMediaQuery } from '@/lib/useMediaQuery'

type UploadState =
  | { kind: 'idle' }
  | { kind: 'uploading'; preview: string | null }
  | { kind: 'done'; preview: string | null }
  | { kind: 'error'; message: string }

const TITLE = 'Add a receipt'
const DESCRIPTION = 'Take a photo to have it read automatically, or type it in.'

/**
 * Add a receipt: a bottom sheet on the phone (camera first), a dialog on desktop.
 * The photo is uploaded and processed in the background; a notification says when it's ready.
 */
export function AddReceipt({ trigger }: { trigger?: ReactElement } = {}) {
  const isDesktop = useMediaQuery('(min-width: 768px)')
  const [open, setOpen] = useState(false)
  // Each opening starts fresh; closing keeps the last state visible while the sheet animates out.
  const [session, setSession] = useState(0)
  function onOpenChange(next: boolean) {
    if (next) setSession((s) => s + 1)
    setOpen(next)
  }

  const defaultTrigger = (
    <Button>
      <Plus aria-hidden />
      Add receipt
    </Button>
  )
  const body = <AddReceiptBody key={session} camera={!isDesktop} onClose={() => setOpen(false)} />

  if (isDesktop) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogTrigger asChild>{trigger ?? defaultTrigger}</DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{TITLE}</DialogTitle>
            <DialogDescription>{DESCRIPTION}</DialogDescription>
          </DialogHeader>
          {body}
        </DialogContent>
      </Dialog>
    )
  }

  return (
    <Drawer open={open} onOpenChange={onOpenChange} autoFocus>
      <DrawerTrigger asChild>{trigger ?? defaultTrigger}</DrawerTrigger>
      <DrawerContent>
        <DrawerHeader className="text-left">
          <DrawerTitle className="text-lg">{TITLE}</DrawerTitle>
          <DrawerDescription>{DESCRIPTION}</DrawerDescription>
        </DrawerHeader>
        <div className="px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">{body}</div>
      </DrawerContent>
    </Drawer>
  )
}

function AddReceiptBody({ camera, onClose }: { camera: boolean; onClose: () => void }) {
  const api = useApi()
  const { watchForProcessedReceipts } = useReceiptNotifications()
  const cameraInput = useRef<HTMLInputElement>(null)
  const galleryInput = useRef<HTMLInputElement>(null)
  const [state, setState] = useState<UploadState>({ kind: 'idle' })

  const preview = state.kind === 'uploading' || state.kind === 'done' ? state.preview : null
  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview])

  async function upload(input: HTMLInputElement | null) {
    const file = input?.files?.[0]
    if (!input || !file) return
    const preview = UPLOAD_TYPES.includes(file.type) ? URL.createObjectURL(file) : null
    setState({ kind: 'uploading', preview })
    try {
      // Listen before uploading, so a fast analysis can't finish before we're connected.
      watchForProcessedReceipts()
      await uploadReceiptImage(api, file)
      setState({ kind: 'done', preview })
    } catch (e) {
      setState({ kind: 'error', message: e instanceof Error ? e.message : 'Upload failed' })
    } finally {
      input.value = ''
    }
  }

  const fileInputs = (
    <>
      <input
        ref={cameraInput}
        type="file"
        accept={UPLOAD_TYPES.join(',')}
        capture="environment"
        className="sr-only"
        tabIndex={-1}
        aria-label="Receipt photo from camera"
        onChange={(e) => void upload(e.currentTarget)}
      />
      <input
        ref={galleryInput}
        type="file"
        accept={UPLOAD_TYPES.join(',')}
        className="sr-only"
        tabIndex={-1}
        aria-label="Receipt photo"
        onChange={(e) => void upload(e.currentTarget)}
      />
    </>
  )

  if (state.kind === 'uploading' || state.kind === 'done') {
    const done = state.kind === 'done'
    return (
      <div className="flex flex-col items-center gap-4 py-2 text-center">
        {fileInputs}
        <div className="relative">
          {state.preview ? (
            <img src={state.preview} alt="" className="h-40 w-32 rounded-xl border object-cover shadow-sm" />
          ) : (
            <div className="h-40 w-32 rounded-xl border bg-muted" />
          )}
          <span className="absolute -right-3 -bottom-3 grid size-10 place-items-center rounded-full bg-background shadow-md">
            {done ? (
              <CheckCircle2 className="size-6 text-emerald-600" aria-hidden />
            ) : (
              <LoaderCircle className="size-6 animate-spin text-primary" aria-hidden />
            )}
          </span>
        </div>
        <div role="status" className="space-y-1">
          <p className="font-medium">{done ? 'Uploaded' : 'Uploading photo…'}</p>
          {done && (
            <p className="text-sm text-muted-foreground">
              The receipt is being processed. You&apos;ll get a notification when it&apos;s ready, and you can keep
              using the app meanwhile.
            </p>
          )}
        </div>
        {done && (
          <div className="grid w-full grid-cols-2 gap-2">
            <Button onClick={() => setState({ kind: 'idle' })}>
              <Plus aria-hidden />
              Add another
            </Button>
            <Button onClick={onClose}>Done</Button>
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-2 py-1">
      {fileInputs}
      {camera && (
        <Button className="h-12 justify-start text-base" onClick={() => cameraInput.current?.click()}>
          <Camera className="size-5" aria-hidden />
          Take photo
        </Button>
      )}
      <Button className="h-12 justify-start text-base" onClick={() => galleryInput.current?.click()}>
        <Images className="size-5" aria-hidden />
        {camera ? 'Choose from gallery' : 'Upload photo'}
      </Button>
      <Button className="h-12 justify-start text-base" asChild>
        <Link to="/register-receipt" onClick={onClose}>
          <PencilLine className="size-5" aria-hidden />
          Enter manually
        </Link>
      </Button>
      {state.kind === 'error' && (
        <p className="pt-1 text-sm text-destructive" role="alert">
          {state.message}
        </p>
      )}
    </div>
  )
}
