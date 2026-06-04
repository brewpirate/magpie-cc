import { errorMessage } from '@magpie/core'
import { X } from 'lucide-react'
import type React from 'react'
import { useEffect, useRef, useState } from 'react'
import { Textarea } from '@/components/ui/Textarea'
import { api } from '@/lib/api'
import { ENTER_KEY, MOD_KEY } from '@/lib/platform'

/**
 * Props for {@link QuickCaptureModal}. `onSaved` is optional because some
 * callers only need the modal to close; those that show the field-notes list
 * pass it so they can invalidate the cache and surface the new entry immediately.
 */
interface QuickCaptureModalProps {
  open: boolean
  onClose: () => void
  onSaved?: (result: { date: string; time: string }) => void
}

/**
 * Produces the human-readable "captured at" timestamp shown in the modal
 * header so the writer sees which day/time the note will be filed under.
 * Uses the browser locale rather than a fixed format so it matches the
 * reader's regional conventions.
 */
function fmtNow(): string {
  const now = new Date()
  return now.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

/**
 * Modal exposed via global keyboard shortcut to append a quick note to
 * the current day's field-notes entry. Writes via the field-notes API; closes
 * on submit or Esc. `onSaved` lets the caller invalidate the field-notes list
 * cache so the new entry shows immediately.
 */
export function QuickCaptureModal({
  open,
  onClose,
  onSaved,
}: QuickCaptureModalProps): React.ReactElement | null {
  const [text, setText] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)

  // Body-scroll lock + autofocus + key handling. Mirror the SubagentDrawer
  // pattern: save the previous overflow value so nested modals don't stomp it.
  useEffect(() => {
    if (!open) return
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    // Focus the textarea after the modal mounts (next tick)
    const focusTimeoutId = setTimeout(() => textareaRef.current?.focus(), 0)
    return (): void => {
      clearTimeout(focusTimeoutId)
      document.body.style.overflow = prevOverflow
    }
  }, [open])

  // Reset state on each open so a previous failed save doesn't surface stale state
  useEffect(() => {
    if (open) {
      setText('')
      setError(null)
      setSaving(false)
    }
  }, [open])

  if (!open) return null

  async function handleSave(): Promise<void> {
    const trimmed = text.trim()
    if (!trimmed) return
    setSaving(true)
    setError(null)
    try {
      const result = await api.fieldNotesAppend(trimmed)
      onSaved?.(result)
      onClose()
    } catch (err) {
      setError(errorMessage(err))
      setSaving(false)
    }
  }

  function handleKeyDown(e: React.KeyboardEvent): void {
    // ⌘Enter / Ctrl+Enter saves
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault()
      handleSave().catch((_e) => {})
      return
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 px-4 pt-24"
      onClick={(e: React.MouseEvent) => {
        if (e.target === e.currentTarget) onClose()
      }}
      onKeyDown={(e: React.KeyboardEvent) => {
        if (e.key === 'Enter' || e.key === ' ') {
          if (e.target === e.currentTarget) onClose()
        }
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-capture-title"
    >
      <div className="w-full max-w-2xl overflow-hidden rounded-xl border border-border bg-background shadow-2xl">
        <div className="flex items-center justify-between border-border border-b px-4 py-3">
          <div className="flex items-center gap-3">
            <span className="kicker">Quick capture</span>
            <span
              id="quick-capture-title"
              className="font-mono text-muted-foreground text-xs"
            >
              {fmtNow()}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-muted-foreground transition-colors hover:text-foreground"
            aria-label="Close (Esc)"
          >
            <X size={16} />
          </button>
        </div>

        <div className="p-4">
          <Textarea
            ref={textareaRef}
            value={text}
            onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
              setText(e.target.value)
            }
            onKeyDown={handleKeyDown}
            placeholder={
              "What's on your mind?\n\nTip: mention @session:abcd123 or @project:command-center to cross-link."
            }
            className="max-h-half-viewport min-h-32 bg-card font-mono placeholder:text-muted-foreground/60"
            disabled={saving}
          />

          {error && (
            <div className="mt-2 rounded border border-status-red/30 bg-status-red/5 px-2 py-1 font-mono text-status-red text-xs">
              {error}
            </div>
          )}

          <div className="mt-3 flex items-center justify-between">
            <div className="font-mono text-muted-foreground text-xs">
              <kbd className="rounded border border-border bg-muted px-1.5 py-0.5">
                {MOD_KEY}+{ENTER_KEY}
              </kbd>{' '}
              save
              {' · '}
              <kbd className="rounded border border-border bg-muted px-1.5 py-0.5">
                Esc
              </kbd>{' '}
              cancel
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={saving}
                className="rounded-lg border border-border px-3 py-1.5 font-mono text-muted-foreground text-xs transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={saving || !text.trim()}
                className="rounded-lg border border-primary/40 bg-primary/20 px-3 py-1.5 font-mono text-primary text-xs transition-colors hover:bg-primary/30 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {saving ? 'Saving…' : 'Save'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
