import { useEffect, useId, useState, type ReactNode, type RefObject } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { ChevronDown, CircleCheck, Ellipsis, FileSpreadsheet, LoaderCircle, Plus, Save, Trash2, TriangleAlert } from 'lucide-react'
import { useFieldArray, useForm, useWatch, type Control } from 'react-hook-form'
import { toast } from 'sonner'
import type { ReceiptDetails } from '@/api/types'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { exportReceiptToExcel } from '@/lib/export'
import { formatMoney, itemsTotal, parseDay, round2 } from '@/lib/receipts'
import { cn } from '@/lib/utils'
import {
  emptyItem,
  fromFormValues,
  receiptFormSchema,
  toFormValues,
  toNumberOrNull,
  type ReceiptFormValues,
} from './receiptFormModel'
import { TagsField } from './TagsField'
import { UnsavedChangesGuard } from './UnsavedChangesGuard'

interface ReceiptFormProps {
  receipt: ReceiptDetails
  onSave: (receipt: ReceiptDetails) => Promise<void>
  /** The photo tile shown beside the title (existing receipts). */
  photo?: ReactNode
  /** Extra ⋯ menu entries (e.g. delete) for an existing receipt. */
  menuItems?: ReactNode
  /** The ⋯ button, for returning focus to it from dialogs its menu opens. */
  menuButtonRef?: RefObject<HTMLButtonElement | null>
}

const SHOP_DETAILS = [
  ['name', 'Name'],
  ['owner', 'Owner'],
  ['address', 'Address'],
  ['city', 'City'],
  ['phone', 'Phone'],
  ['vat', 'VAT no.'],
] as const

export function ReceiptForm({ receipt, onSave, photo, menuItems, menuButtonRef }: ReceiptFormProps) {
  const formId = useId()
  const form = useForm<ReceiptFormValues>({
    resolver: zodResolver(receiptFormSchema),
    defaultValues: toFormValues(receipt),
  })
  const { register, control, handleSubmit, setValue, getValues, reset, formState } = form
  const { fields, append, remove } = useFieldArray({ control, name: 'items' })
  const [shopName, day, total, tags, shop] = useWatch({ control, name: ['shop.name', 'day', 'total', 'tags', 'shop'] })
  const [shopOpen, setShopOpen] = useState(true)

  // A refetched/updated receipt becomes the new clean baseline.
  useEffect(() => reset(toFormValues(receipt)), [receipt, reset])

  async function submit(values: ReceiptFormValues) {
    const saved = fromFormValues(values, receipt)
    try {
      await onSave(saved)
      reset(toFormValues(saved))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Saving failed')
    }
  }

  const fieldId = (name: string) => `${formId}-${name}`
  const numberInput = { type: 'number', step: '0.01', inputMode: 'decimal' } as const
  const shopSummary = [shop?.name, shop?.address, shop?.city].filter(Boolean).join(' · ')

  return (
    <form onSubmit={handleSubmit(submit)} className="space-y-4" noValidate>
      <UnsavedChangesGuard when={formState.isDirty && !formState.isSubmitting} />

      {/* Title: photo, shop, date and total at a glance, with the ⋯ menu. */}
      <header className="flex items-start gap-3">
        {photo}
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-xl font-semibold tracking-tight">
            {shopName?.trim() || (receipt.id ? 'Unknown shop' : 'New receipt')}
          </h2>
          <p className="text-sm text-muted-foreground">
            {day ? parseDay(day).toLocaleDateString(undefined, { dateStyle: 'full' }) : 'No date'}
          </p>
          <p className="mt-0.5 text-2xl font-semibold tabular-nums">{formatMoney(total)}</p>
        </div>
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button ref={menuButtonRef} type="button" size="icon" className="rounded-full" aria-label="More actions">
              <Ellipsis aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-48">
            <DropdownMenuItem onSelect={() => void exportReceiptToExcel(fromFormValues(getValues(), receipt))}>
              <FileSpreadsheet aria-hidden />
              Export to Excel
            </DropdownMenuItem>
            {menuItems}
          </DropdownMenuContent>
        </DropdownMenu>
      </header>

      <Collapsible open={shopOpen} onOpenChange={setShopOpen} asChild>
        <section className="rounded-xl border bg-card">
          <CollapsibleTrigger className="flex w-full items-center gap-3 p-4 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">Shop</span>
              {!shopOpen && (
                <span className="block truncate text-sm text-muted-foreground">
                  {shopSummary || 'Name, address, phone, VAT number'}
                </span>
              )}
            </span>
            <ChevronDown
              className={cn('size-5 text-muted-foreground transition-transform', shopOpen && 'rotate-180')}
              aria-hidden
            />
          </CollapsibleTrigger>
          <CollapsibleContent className="grid gap-3 px-4 pb-4 sm:grid-cols-[7rem_1fr] sm:items-center">
            {SHOP_DETAILS.map(([name, label]) => (
              <ShopField key={name} id={fieldId(`shop-${name}`)} label={label} {...register(`shop.${name}`)} />
            ))}
          </CollapsibleContent>
        </section>
      </Collapsible>

      <Section title="Receipt">
        <div className="grid gap-3 sm:grid-cols-[7rem_1fr] sm:items-center">
          <Label htmlFor={fieldId('day')}>Day</Label>
          <div>
            <Input
              id={fieldId('day')}
              type="date"
              aria-invalid={!!formState.errors.day}
              aria-describedby={formState.errors.day ? fieldId('day-error') : undefined}
              {...register('day')}
            />
            {formState.errors.day && (
              <p id={fieldId('day-error')} className="mt-1 text-sm text-destructive">
                {formState.errors.day.message}
              </p>
            )}
          </div>

          <Label htmlFor={fieldId('total')}>Total (€)</Label>
          <div>
            <Input
              id={fieldId('total')}
              {...numberInput}
              aria-invalid={!!formState.errors.total}
              {...register('total', { setValueAs: toNumberOrNull })}
            />
            <ItemsTotal control={control} />
          </div>
        </div>
      </Section>

      <Section title="Tags">
        <TagsField
          id={fieldId('tags')}
          value={tags}
          onChange={(next) => setValue('tags', next, { shouldDirty: true })}
        />
      </Section>

      <Section title="Items" aside={`${fields.length} ${fields.length === 1 ? 'item' : 'items'}`}>
        <div className="hidden grid-cols-[1fr_5rem_6rem_2.5rem] gap-2 text-xs text-muted-foreground md:grid">
          <span>Item</span>
          <span>VAT %</span>
          <span>Price (€)</span>
          <span />
        </div>
        <ul className="space-y-2">
          {fields.map((field, index) => (
            <li
              key={field.id}
              className="grid grid-cols-[1fr_1fr_2.5rem] items-end gap-2 rounded-lg border bg-background p-2 md:grid-cols-[1fr_5rem_6rem_2.5rem] md:items-center md:border-0 md:bg-transparent md:p-0"
            >
              <Input
                aria-label={`Item ${index + 1} name`}
                placeholder="Item"
                className="col-span-3 md:col-span-1"
                {...register(`items.${index}.name`)}
              />
              <UnitField label="VAT %" unit="%">
                <Input
                  aria-label={`Item ${index + 1} VAT %`}
                  placeholder="0"
                  className="[appearance:textfield] pr-7 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                  {...numberInput}
                  aria-invalid={!!formState.errors.items?.[index]?.vat}
                  {...register(`items.${index}.vat`, { setValueAs: toNumberOrNull })}
                />
              </UnitField>
              <UnitField label="Price" unit="€">
                <Input
                  aria-label={`Item ${index + 1} price`}
                  placeholder="0.00"
                  className="[appearance:textfield] pr-7 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                  {...numberInput}
                  aria-invalid={!!formState.errors.items?.[index]?.price}
                  {...register(`items.${index}.price`, { setValueAs: toNumberOrNull })}
                />
              </UnitField>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                title="Remove item"
                aria-label={`Remove item ${index + 1}`}
                onClick={() => remove(index)}
              >
                <Trash2 aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
        <Button type="button" className="w-full md:w-auto" onClick={() => append(emptyItem())}>
          <Plus aria-hidden />
          Add item
        </Button>
      </Section>

      <Section title="Notes">
        <Textarea aria-label="Notes" placeholder="Anything to remember about this receipt" rows={3} {...register('notes')} />
      </Section>

      {/* Pinned to the bottom of the screen (phone) or of the side panel (desktop): no scrolling up to save. */}
      <div className="sticky bottom-0 z-10 -mx-4 flex items-center gap-3 border-t bg-background/90 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] backdrop-blur md:-bottom-4 md:bg-card/90">
        <p className="flex min-w-0 shrink-0 items-center gap-2 text-sm text-muted-foreground" aria-live="polite">
          {formState.isDirty && (
            <>
              <span className="size-2 shrink-0 rounded-full bg-primary" aria-hidden />
              Unsaved changes
            </>
          )}
        </p>
        <Button type="submit" disabled={formState.isSubmitting} className="flex-1 md:ml-auto md:flex-none">
          {formState.isSubmitting ? <LoaderCircle className="animate-spin" aria-hidden /> : <Save aria-hidden />}
          Save
        </Button>
      </div>
    </form>
  )
}

function Section({ title, aside, children }: { title: string; aside?: string; children: ReactNode }) {
  return (
    <section className="space-y-3 rounded-xl border bg-card p-4">
      <h3 className="flex items-baseline justify-between font-semibold">
        {title}
        {aside && <span className="text-sm font-normal text-muted-foreground">{aside}</span>}
      </h3>
      {children}
    </section>
  )
}

/** A number input with its unit inside on the right, and a visible label above it on the phone. */
function UnitField({ label, unit, children }: { label: string; unit: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <span className="block text-xs text-muted-foreground md:hidden" aria-hidden>
        {label}
      </span>
      <div className="relative">
        {children}
        <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-sm text-muted-foreground" aria-hidden>
          {unit}
        </span>
      </div>
    </div>
  )
}

function ShopField({ id, label, ...input }: { id: string; label: string } & React.ComponentProps<'input'>) {
  return (
    <>
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} {...input} />
    </>
  )
}

/** Sum of the line items, flagged when it doesn't match the receipt total. */
function ItemsTotal({ control }: { control: Control<ReceiptFormValues> }) {
  const items = useWatch({ control, name: 'items' }) ?? []
  const total = useWatch({ control, name: 'total' })
  const sum = itemsTotal(items.map((i) => ({ price: i?.price ?? 0 })))
  const matches = total != null && round2(total) === sum

  return (
    <p
      className={cn(
        'mt-1 flex items-center gap-1.5 text-sm',
        matches ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400',
      )}
    >
      {matches ? <CircleCheck className="size-4 shrink-0" aria-hidden /> : <TriangleAlert className="size-4 shrink-0" aria-hidden />}
      Items add up to {formatMoney(sum)}
      {!matches && total != null && ` (${formatMoney(round2(total - sum))} difference)`}
    </p>
  )
}
