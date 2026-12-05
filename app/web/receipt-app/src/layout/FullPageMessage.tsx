import type { ReactNode } from 'react'
import { LoaderCircle } from 'lucide-react'

export function FullPageMessage({
  title,
  detail,
  busy,
  children,
}: {
  title: string
  detail?: string
  busy?: boolean
  children?: ReactNode
}) {
  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3 p-6 text-center">
      {busy && <LoaderCircle className="size-6 animate-spin text-muted-foreground" aria-hidden />}
      <h1 className="text-lg font-semibold">{title}</h1>
      {detail && <p className="max-w-md text-sm text-muted-foreground">{detail}</p>}
      {children}
    </div>
  )
}
