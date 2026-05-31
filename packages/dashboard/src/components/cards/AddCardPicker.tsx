import { Check } from 'lucide-react'
import type React from 'react'
import type { MagpieCardManifestEntry } from '@/components/magpie/MagpieCardGrid'
import { Sheet } from '@/components/ui/Sheet'
import { mergeClassNames } from '@/components/ui/utils'
import {
  CARD_REGISTRY,
  type CardCategory,
  type CardDefinition,
} from '@/lib/card-registry'
import {
  addCardToManifest,
  manifestContainsCard,
  removeCardFromManifest,
} from '@/lib/page-manifest'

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
 * Props for {@link AddCardPicker}. The picker is a controlled surface over the
 * page's flat manifest: it reads `manifest` to show which cards are present and
 * emits the next manifest via `onManifestChange` on each toggle.
 */
export interface AddCardPickerProps {
  /** Whether the picker sheet is open. */
  open: boolean
  /** Closes the sheet (overlay click / Escape / close button). */
  onClose: () => void
  /** The page's current flat manifest — drives each row's checked state. */
  manifest: readonly MagpieCardManifestEntry[]
  /** Receives the next manifest after a card is added or removed. */
  onManifestChange: (next: readonly MagpieCardManifestEntry[]) => void
}

/**
 * The add-card picker: a right-edge {@link Sheet} listing every library card
 * grouped by category. Each row is a toggle — present cards show a check and
 * removing them; absent cards add on click. One surface does add AND remove, so
 * a registry-composed page (e.g. `/p`, the Scratchpad) needs no separate
 * "remove" affordance beyond the grid's hide control.
 *
 * Toggling routes through the pure {@link addCardToManifest} /
 * {@link removeCardFromManifest} helpers and emits the result, so the page owns
 * the manifest state (and its localStorage persistence) — the picker is
 * stateless.
 */
export function AddCardPicker(props: AddCardPickerProps): React.ReactElement {
  const { open, onClose, manifest, onManifestChange } = props
  const groups = groupRegistryByCategory()

  // Toggle one card: present → remove, absent → add. Each branch returns a new
  // manifest from the pure helper; the page persists it.
  function toggleCard(cardKey: string): void {
    if (manifestContainsCard(manifest, cardKey)) {
      onManifestChange(removeCardFromManifest(manifest, cardKey))
    } else {
      onManifestChange(addCardToManifest(manifest, cardKey))
    }
  }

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
                const isPresent = manifestContainsCard(
                  manifest,
                  definition.cardKey,
                )
                return (
                  <button
                    key={definition.cardKey}
                    type="button"
                    onClick={(): void => toggleCard(definition.cardKey)}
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
