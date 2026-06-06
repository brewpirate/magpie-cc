import { Check } from 'lucide-react'
import type React from 'react'
import { Sheet } from '@/components/ui/Sheet'
import { mergeClassNames } from '@/components/ui/utils'
import {
  CARD_REGISTRY,
  type CardCategory,
  type CardDefinition,
} from '@/lib/card-registry'

/**
 * Human-readable section headers for each {@link CardCategory}, used as the
 * group titles in the picker. Kept as an explicit map (not a `capitalize`)
 * so the wording is controlled — e.g. "Live" reads better than "live" and a
 * future category can get a multi-word label without code change.
 */
const CATEGORY_LABELS: Record<CardCategory, string> = {
  live: 'Live',
  metrics: 'Metrics',
  outcomes: 'Outcomes',
  tokens: 'Token Usage',
  tools: 'Tools & Activity',
  highlights: 'Highlights',
  pressure: 'System Pressure',
  session: 'Session',
  project: 'Project',
  skills: 'Skills & MCP',
  command: 'Command & Tasks',
  activity: 'Activity',
}

/**
 * The order categories appear in the picker. Mirrors the rough top-to-bottom
 * order of the Main page's sections so the picker reads familiarly. Categories
 * with no registry entries (`session` / `project` in v1) are filtered out at
 * render time, so listing them here is harmless.
 */
const CATEGORY_ORDER: readonly CardCategory[] = [
  'live',
  'highlights',
  'tokens',
  'metrics',
  'outcomes',
  'tools',
  'pressure',
  'session',
  'project',
  'skills',
  'command',
  'activity',
]

/**
 * Groups every {@link CARD_REGISTRY} entry by its category, returning only the
 * categories that actually have ≥1 card — in {@link CATEGORY_ORDER}. This is
 * what keeps `session` / `project` (empty in v1) from rendering bare group
 * headers.
 */
function groupRegistryByCategory(): {
  category: CardCategory
  cards: CardDefinition[]
}[] {
  const groups: { category: CardCategory; cards: CardDefinition[] }[] = []
  for (const category of CATEGORY_ORDER) {
    const cardsInCategory = Object.values(CARD_REGISTRY).filter(
      (definition) => definition.category === category,
    )
    if (cardsInCategory.length > 0) {
      groups.push({ category, cards: cardsInCategory })
    }
  }
  return groups
}

/**
 * Props for {@link AddCardPicker}. The picker is storage-agnostic: it reads
 * presence and emits toggles through two callbacks, so the SAME picker drives
 * both a flat-manifest page (`/pages`, where toggle = true add/remove) and the
 * section-based Main page (where toggle = hide/restore). It knows nothing about
 * manifests or sections.
 */
export interface AddCardPickerProps {
  /** Whether the picker sheet is open. */
  open: boolean
  /** Closes the sheet (overlay click / Escape / close button). */
  onClose: () => void
  /** Whether a card is currently present on the page (drives the checkbox). */
  isCardPresent: (cardKey: string) => boolean
  /** Toggle a card's presence — the page decides whether that means
   *  add/remove (flat manifest) or hide/restore (sections). */
  onToggleCard: (cardKey: string) => void
}

/**
 * The add-card picker: a right-edge {@link Sheet} listing every library card
 * grouped by category. Each row is a toggle — present cards show a check; a
 * click flips presence. One surface does add AND remove (or hide/restore),
 * so a page needs no separate "remove" affordance beyond the grid's controls.
 *
 * Storage-agnostic by design (see {@link AddCardPickerProps}): the picker calls
 * `onToggleCard` and reads `isCardPresent`; the page owns what "present" and
 * "toggle" mean for its layout model and persistence.
 */
export function AddCardPicker(props: AddCardPickerProps): React.ReactElement {
  const { open, onClose, isCardPresent, onToggleCard } = props
  const groups = groupRegistryByCategory()

  return (
    <Sheet open={open} onClose={onClose} title="Manage cards">
      <div className="space-y-6">
        {groups.map((group) => (
          <div key={group.category} className="space-y-2">
            <h3 className="font-semibold text-muted-foreground text-xs uppercase tracking-wide">
              {CATEGORY_LABELS[group.category]}
            </h3>
            <div className="space-y-1">
              {group.cards.map((definition) => {
                const isPresent = isCardPresent(definition.cardKey)
                return (
                  <button
                    key={definition.cardKey}
                    type="button"
                    onClick={(): void => onToggleCard(definition.cardKey)}
                    aria-pressed={isPresent}
                    className={mergeClassNames(
                      'flex w-full items-center justify-between rounded border px-3 py-2 text-left text-sm transition-colors',
                      isPresent
                        ? 'border-primary bg-primary/10 text-foreground'
                        : 'border-border text-muted-foreground hover:bg-muted hover:text-foreground',
                    )}
                  >
                    <span>{definition.title}</span>
                    {isPresent && (
                      <Check size={16} className="shrink-0 text-primary" />
                    )}
                  </button>
                )
              })}
            </div>
          </div>
        ))}
      </div>
    </Sheet>
  )
}
