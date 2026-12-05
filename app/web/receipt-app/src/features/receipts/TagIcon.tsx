import { kindOf } from '@/lib/receipts'
import { TAG_ICONS } from '@/lib/tagIcons'
export function TagIcon({ tags, className }: { tags: string[]; className?: string }) {
  const kind = kindOf(tags)
  if (!kind) return null
  const Icon = TAG_ICONS[kind]
  return <Icon className={className ?? 'size-4 text-muted-foreground'} aria-label={kind} />
}
