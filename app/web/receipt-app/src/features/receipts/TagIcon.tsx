import { Receipt } from 'lucide-react'
import { kindOf } from '@/lib/receipts'
import { TAG_ICONS } from '@/lib/tagIcons'
import { cn } from '@/lib/utils'

/** The receipt's kind (bar / shop / pharmacy) as an icon in a soft circle; a plain receipt otherwise. */
export function TagIcon({ tags, className }: { tags: string[]; className?: string }) {
  const kind = kindOf(tags)
  const Icon = kind ? TAG_ICONS[kind] : Receipt
  return (
    <span
      className={cn(
        'grid size-10 shrink-0 place-items-center rounded-full',
        kind ? 'bg-brand-soft/15 text-brand-soft' : 'bg-muted text-muted-foreground',
        className,
      )}
    >
      <Icon className="size-5" aria-label={kind ?? undefined} aria-hidden={kind ? undefined : true} />
    </span>
  )
}
