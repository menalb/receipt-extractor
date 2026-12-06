import { useState } from 'react'
import { Plus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Toggle } from '@/components/ui/toggle'
import { addTag, DEFAULT_TAGS, parseTags, removeTag, toggleTag } from '@/lib/receipts'
import { TAG_ICONS } from '@/lib/tagIcons'

/**
 * Tags as chips. The quick picks (shop / bar / pharmacy) toggle on and off; any other tag shows as a
 * removable chip; new ones are typed in. The value stays the form's ";"-separated text.
 */
export function TagsField({ id, value, onChange }: { id: string; value: string; onChange: (value: string) => void }) {
  const [draft, setDraft] = useState('')
  const tags = parseTags(value)
  const others = tags.filter((t) => !(DEFAULT_TAGS as readonly string[]).includes(t))

  function commitDraft() {
    if (!draft.trim()) return
    onChange(addTag(value, draft))
    setDraft('')
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {DEFAULT_TAGS.map((tag) => {
          const Icon = TAG_ICONS[tag]
          return (
            <Toggle
              key={tag}
              pressed={tags.includes(tag)}
              onPressedChange={() => onChange(toggleTag(value, tag))}
              className="h-10 rounded-full border border-input px-3.5 capitalize md:h-9 data-[state=on]:border-primary data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
            >
              <Icon className="text-brand-soft group-data-[state=on]/toggle:text-primary-foreground" aria-hidden />
              {tag}
            </Toggle>
          )
        })}
        {others.map((tag) => (
          <span
            key={tag}
            className="inline-flex h-10 items-center gap-1 rounded-full bg-muted pr-1 pl-3.5 text-sm font-medium md:h-9"
          >
            {tag}
            <button
              type="button"
              onClick={() => onChange(removeTag(value, tag))}
              aria-label={`Remove tag ${tag}`}
              className="grid size-7 place-items-center rounded-full hover:bg-foreground/10"
            >
              <X className="size-3.5" aria-hidden />
            </button>
          </span>
        ))}
      </div>
      <Label htmlFor={id} className="sr-only">
        Add a tag
      </Label>
      <div className="flex gap-2">
        <Input
          id={id}
          placeholder="Add a tag"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',' || e.key === ';') {
              e.preventDefault()
              commitDraft()
            }
          }}
          onBlur={commitDraft}
          enterKeyHint="done"
        />
        <Button type="button" size="icon" onClick={commitDraft} disabled={!draft.trim()} aria-label="Add tag">
          <Plus aria-hidden />
        </Button>
      </div>
    </div>
  )
}
