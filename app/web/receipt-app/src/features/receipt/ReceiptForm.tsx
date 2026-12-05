import { useEffect, useId, type ReactNode } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { FileSpreadsheet, LoaderCircle, Plus, Save, Trash2 } from 'lucide-react'
import { useFieldArray, useForm, useWatch, type Control } from 'react-hook-form'
import { toast } from 'sonner'
import type { ReceiptDetails } from '@/api/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import { TAG_ICONS } from '@/lib/tagIcons'
import { exportReceiptToExcel } from '@/lib/export'
import { addTag, DEFAULT_TAGS, formatMoney, itemsTotal, round2 } from '@/lib/receipts'
import { cn } from '@/lib/utils'
import { NotesDialog } from './NotesDialog'
import {
  emptyItem,
  fromFormValues,
  receiptFormSchema,
  toFormValues,
  toNumberOrNull,
  type ReceiptFormValues,
} from './receiptFormModel'
import { UnsavedChangesGuard } from './UnsavedChangesGuard'

interface ReceiptFormProps {
  receipt: ReceiptDetails
  onSave: (receipt: ReceiptDetails) => Promise<void>
  /** Extra toolbar buttons (image, delete) for an existing receipt. */
  actions?: ReactNode
}

export function ReceiptForm({ receipt, onSave, actions }: ReceiptFormProps) {
  const formId = useId()
  const form = useForm<ReceiptFormValues>({
    resolver: zodResolver(receiptFormSchema),
    defaultValues: toFormValues(receipt),
  })
  const { register, control, handleSubmit, setValue, getValues, reset, formState } = form
  const { fields, append, remove } = useFieldArray({ control, name: 'items' })
  const notes = useWatch({ control, name: 'notes' })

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

  return (
    <form onSubmit={handleSubmit(submit)} className="space-y-6" noValidate>
      <UnsavedChangesGuard when={formState.isDirty && !formState.isSubmitting} />

      <div className="flex flex-wrap items-center gap-1">
        <NotesDialog
          value={notes}
          onChange={(notes) => setValue('notes', notes, { shouldDirty: true })}
        />
        <div className="ml-auto flex items-center gap-1">
          <Button
            type="button"
            size="icon"
            title="Export to Excel"
            aria-label="Export to Excel"
            onClick={() => void exportReceiptToExcel(fromFormValues(getValues(), receipt))}
          >
            <FileSpreadsheet aria-hidden />
          </Button>
          {actions}
        </div>
      </div>

      <section className="grid gap-3 sm:grid-cols-[7rem_1fr] sm:items-center">
        <Label htmlFor={fieldId('tags')}>Tags</Label>
        <div className="flex gap-1">
          <Input id={fieldId('tags')} placeholder="shop;food" {...register('tags')} />
          {DEFAULT_TAGS.map((tag) => {
            const Icon = TAG_ICONS[tag]
            return (
              <Button
                key={tag}
                type="button"
                size="icon"
                title={`Add tag "${tag}"`}
                aria-label={`Add tag ${tag}`}
                onClick={() => setValue('tags', addTag(getValues('tags'), tag), { shouldDirty: true })}
              >
                <Icon aria-hidden />
              </Button>
            )
          })}
        </div>

        <Label htmlFor={fieldId('day')}>Day</Label>
        <div>
          <Input id={fieldId('day')} type="date" aria-invalid={!!formState.errors.day} {...register('day')} />
          {formState.errors.day && <p className="mt-1 text-sm text-destructive">{formState.errors.day.message}</p>}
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
      </section>

      <Separator />

      <section className="space-y-3">
        <h3 className="font-semibold">Shop</h3>
        <div className="grid gap-3 sm:grid-cols-[7rem_1fr] sm:items-center">
          {(
            [
              ['name', 'Name'],
              ['owner', 'Owner'],
              ['address', 'Address'],
              ['city', 'City'],
              ['phone', 'Phone'],
              ['vat', 'VAT no.'],
            ] as const
          ).map(([name, label]) => (
            <ShopField key={name} id={fieldId(`shop-${name}`)} label={label} {...register(`shop.${name}`)} />
          ))}
        </div>
      </section>

      <Separator />

      <section className="space-y-3">
        <h3 className="font-semibold">Items</h3>
        <div className="hidden grid-cols-[1fr_5rem_6rem_2.25rem] gap-2 text-xs text-muted-foreground sm:grid">
          <span>Name</span>
          <span>VAT %</span>
          <span>Price (€)</span>
          <span />
        </div>
        <ul className="space-y-3 sm:space-y-2">
          {fields.map((field, index) => (
            <li
              key={field.id}
              className="grid grid-cols-[1fr_1fr_2.25rem] gap-2 border-b pb-3 sm:grid-cols-[1fr_5rem_6rem_2.25rem] sm:border-0 sm:pb-0"
            >
              <Input
                aria-label={`Item ${index + 1} name`}
                placeholder="Item"
                className="col-span-3 sm:col-span-1"
                {...register(`items.${index}.name`)}
              />
              <Input
                aria-label={`Item ${index + 1} VAT %`}
                placeholder="VAT %"
                {...numberInput}
                aria-invalid={!!formState.errors.items?.[index]?.vat}
                {...register(`items.${index}.vat`, { setValueAs: toNumberOrNull })}
              />
              <Input
                aria-label={`Item ${index + 1} price`}
                placeholder="Price"
                {...numberInput}
                aria-invalid={!!formState.errors.items?.[index]?.price}
                {...register(`items.${index}.price`, { setValueAs: toNumberOrNull })}
              />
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
        <Button type="button" onClick={() => append(emptyItem())}>
          <Plus aria-hidden />
          Add item
        </Button>
      </section>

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
    <p className={cn('mt-1 text-sm', matches ? 'text-emerald-600' : 'text-amber-600')}>
      Items add up to {formatMoney(sum)}
      {!matches && total != null && ` (${formatMoney(round2(total - sum))} difference)`}
    </p>
  )
}
