import { Coffee, Pill, ShoppingCart, type LucideIcon } from 'lucide-react'
import type { KnownTag } from './receipts'

export const TAG_ICONS: Record<KnownTag, LucideIcon> = {
  shop: ShoppingCart,
  bar: Coffee,
  pharmacy: Pill,
}
