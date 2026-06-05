import { ChevronDown, ChevronUp, Pencil, Trash2 } from 'lucide-react'
import type React from 'react'
import { useEffect, useRef, useState } from 'react'

/**
 * Pixel size for the edit-mode section controls (▲ ▼ ✎ 🗑). Named per
 * `naming-and-style.md`'s no-magic-numbers rule; the four buttons resize
 * together if this ever changes.
 */
const SECTION_CONTROL_ICON_SIZE_PX = 14

/**
 * Props for {@link SectionLabel}. The read-mode shape is just `label` +
 * optional `hint`; the edit-mode controls are all opt-in via callbacks, so
 * a section that shouldn't expose an affordance (e.g. the Unplaced holding
 * section, which can't be renamed/reordered/deleted) simply omits that
 * callback. Mirrors the card chrome convention: presence of a handler is
 * what renders its control.
 */
export interface SectionLabelProps {
  /** Section heading text. */
  label: string
  /** Optional muted hint (range token, "all time", …). */
  hint?: string
  /**
   * When true, render the edit affordances whose handlers are supplied
   * (inline rename, ▲/▼ reorder, delete). Read mode (default) renders only
   * the label + hint + hairline, byte-identical to the pre-edit divider.
   */
  isEditMode?: boolean
  /** Inline-rename commit handler — its presence renders the ✎ control. */
  onRename?: (header: string) => void
  /** Move-up handler — its presence renders ▲ (disabled when `canMoveUp`
   *  is false). */
  onMoveUp?: () => void
  /** Move-down handler — its presence renders ▼ (disabled when
   *  `canMoveDown` is false). */
  onMoveDown?: () => void
  /** Whether ▲ is enabled (false at the top boundary). */
  canMoveUp?: boolean
  /** Whether ▼ is enabled (false at the bottom boundary). */
  canMoveDown?: boolean
  /** Delete handler — its presence renders the 🗑 control. */
  onDelete?: () => void
}

/**
 * Section divider — an accent dot, a kicker label, an optional muted hint,
 * and a hairline rule that fills the remaining width. Used to group panels
 * into labelled bands on the dashboard's long-scroll pages.
 *
 * In edit mode it additionally surfaces section-authoring controls
 * (inline rename, reorder ▲/▼, delete) — each gated on the matching
 * callback so a caller renders only the affordances a given section
 * actually supports.
 */
export function SectionLabel({
  label,
  hint,
  isEditMode = false,
  onRename,
  onMoveUp,
  onMoveDown,
  canMoveUp = false,
  canMoveDown = false,
  onDelete,
}: SectionLabelProps): React.ReactElement {
  // Inline-rename transient state. `draft` seeds from the current label
  // each time editing starts; commit writes it back via onRename.
  const [isRenaming, setIsRenaming] = useState(false)
  const [draft, setDraft] = useState(label)
  const renameInputRef = useRef<HTMLInputElement>(null)

  // Focus the rename field when editing opens. Done via ref+effect rather
  // than the `autoFocus` attribute (which biome's noAutofocus flags, and a
  // suppression would be a cheat): this focuses exactly once on open, so a
  // keystroke re-render can't steal/reset the caret.
  useEffect(() => {
    if (isRenaming) renameInputRef.current?.focus()
  }, [isRenaming])

  const startRename = (): void => {
    setDraft(label)
    setIsRenaming(true)
  }
  const commitRename = (): void => {
    setIsRenaming(false)
    const trimmed = draft.trim()
    // Ignore an empty rename — keep the existing header rather than
    // letting a section lose its title.
    if (onRename !== undefined && trimmed.length > 0 && trimmed !== label) {
      onRename(trimmed)
    }
  }
  const cancelRename = (): void => {
    setIsRenaming(false)
  }

  const showRenameControl = isEditMode && onRename !== undefined
  const showReorderControls =
    isEditMode && (onMoveUp !== undefined || onMoveDown !== undefined)
  const showDeleteControl = isEditMode && onDelete !== undefined

  return (
    <div className="flex items-center gap-3 pb-3">
      <span aria-hidden className="size-1.5 rounded-full bg-primary" />
      {isRenaming ? (
        <input
          ref={renameInputRef}
          type="text"
          value={draft}
          onChange={(event: React.ChangeEvent<HTMLInputElement>): void =>
            setDraft(event.target.value)
          }
          onBlur={commitRename}
          onKeyDown={(event: React.KeyboardEvent<HTMLInputElement>): void => {
            if (event.key === 'Enter') commitRename()
            if (event.key === 'Escape') cancelRename()
          }}
          aria-label="Section name"
          className="kicker rounded border border-border bg-background px-1 text-foreground"
        />
      ) : (
        <span className="kicker">{label}</span>
      )}
      {hint !== undefined && hint.length > 0 && (
        // Hint is a contextual label (range token, "all time") sitting beside
        // the now-sans kicker → SANS to match, not mono.
        <span className="font-sans text-muted-foreground text-xs">{hint}</span>
      )}
      <span className="ml-1 flex-1 border-border border-t" />
      {showRenameControl && !isRenaming && (
        <button
          type="button"
          onClick={startRename}
          aria-label="Rename section"
          title="Rename section"
          className="shrink-0 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <Pencil size={SECTION_CONTROL_ICON_SIZE_PX} />
        </button>
      )}
      {showReorderControls && (
        <>
          <button
            type="button"
            onClick={onMoveUp}
            disabled={!canMoveUp}
            aria-label="Move section up"
            title="Move up"
            className="shrink-0 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
          >
            <ChevronUp size={SECTION_CONTROL_ICON_SIZE_PX} />
          </button>
          <button
            type="button"
            onClick={onMoveDown}
            disabled={!canMoveDown}
            aria-label="Move section down"
            title="Move down"
            className="shrink-0 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
          >
            <ChevronDown size={SECTION_CONTROL_ICON_SIZE_PX} />
          </button>
        </>
      )}
      {showDeleteControl && (
        <button
          type="button"
          onClick={onDelete}
          aria-label="Delete section"
          title="Delete section"
          className="shrink-0 rounded p-1 text-muted-foreground hover:bg-destructive/20 hover:text-destructive"
        >
          <Trash2 size={SECTION_CONTROL_ICON_SIZE_PX} />
        </button>
      )}
    </div>
  )
}
