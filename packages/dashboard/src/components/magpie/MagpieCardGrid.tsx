import { Eye } from 'lucide-react'
import { Children, cloneElement, isValidElement, useState } from 'react'
import type React from 'react'
import { cn } from '@/components/ui/utils'
import {
  type MagpieCardProps,
  type MagpieCardSpan,
  MagpieCard,
} from './MagpieCard'

/**
 * Pixel size for the {@link HiddenCardsPill}'s eye icon. Named per
 * `naming-and-style.md`'s no-magic-numbers rule. Smaller than the
 * card chrome icons because the pill itself sits at small mono-text
 * scale; sized to align baselines with the surrounding 11-12px
 * font-size.
 */
const HIDDEN_PILL_ICON_SIZE_PX = 12

/**
 * One entry in a {@link MagpieCardGrid}'s manifest. The `id` matches a
 * child {@link MagpieCard}'s `id`; the optional fields override the
 * card's declared defaults. Entries for unknown ids are silently
 * ignored — manifests can outlast cards, and adding a card to the
 * JSX without updating the manifest should not throw.
 */
export interface MagpieCardManifestEntry {
  /** Matches the {@link MagpieCard.id} prop. */
  id: string
  /** Overrides {@link MagpieCardProps.defaultColSpan}. */
  colSpan?: MagpieCardSpan
  /** Overrides {@link MagpieCardProps.defaultRowSpan}. */
  rowSpan?: MagpieCardSpan
  /** When true, the grid omits the card entirely from the rendered
   *  output. The card's hooks still run if they were called outside
   *  the JSX tree; the grid's job is presentation, not lifecycle. */
  hidden?: boolean
  /** When true, the card's body is not rendered — only its header
   *  stays — AND the card wrapper drops its `min-height: 240px`
   *  baseline. A row containing only collapsed cards shrinks to
   *  header height; a row mixing expanded and collapsed cards
   *  keeps the row tall (driven by the expanded card's
   *  min-height) but the collapsed card aligns to the top of its
   *  cell via `align-self: start` so its border ends at the
   *  header. The grid track is shared, not selectively shrinkable
   *  per cell — CSS Grid can't do that. */
  collapsed?: boolean
}

/**
 * Props for {@link MagpieCardGrid}. The grid scans its children for
 * {@link MagpieCard} elements, reads their `id` plus declared span,
 * and applies the manifest entry (if any) keyed by id.
 *
 * The grid is **controlled** when `onManifestChange` is supplied —
 * the parent owns manifest state and the grid emits the new value
 * after each collapse/hide/restore. Without `onManifestChange` the
 * card chrome controls (chevron + hide button) are NOT rendered,
 * because there's no one to receive their mutations; the grid stays
 * a pure presentational layout.
 */
export interface MagpieCardGridProps {
  /**
   * Optional layout overrides keyed by card id. Card-declared
   * `defaultColSpan` / `defaultRowSpan` win when no entry exists for
   * a given id; with an entry, the entry's fields override.
   * Hidden cards are omitted from render; collapsed cards render
   * with body hidden.
   */
  manifest?: readonly MagpieCardManifestEntry[]
  /**
   * Emitted whenever the user collapses/expands or hides/restores a
   * card. Receives the new manifest derived from the current one;
   * the parent persists it. Required for the chrome controls
   * (chevron, hide button) to be visible — without this callback
   * the controls are omitted because there's no consumer for the
   * mutations.
   */
  onManifestChange?: (next: readonly MagpieCardManifestEntry[]) => void
  /**
   * The cards to arrange. Expects {@link MagpieCard} elements — non-
   * MagpieCard children are passed through unmodified so a grid can
   * contain occasional non-card markup (separators, anchors, etc.)
   * without the grid trying to apply spans to them.
   */
  children: React.ReactNode
}

/**
 * Builds a `Map<id, MagpieCardManifestEntry>` from the manifest array
 * once per render. Linear scan because manifests are short (one
 * entry per card on the page); the map shape lets the per-child
 * lookup stay O(1).
 */
function buildManifestIndex(
  manifest: readonly MagpieCardManifestEntry[] | undefined,
): Map<string, MagpieCardManifestEntry> {
  const index = new Map<string, MagpieCardManifestEntry>()
  if (manifest === undefined) return index
  for (const manifestEntry of manifest) {
    index.set(manifestEntry.id, manifestEntry)
  }
  return index
}

/**
 * Returns a new manifest with a single entry's field set to `value`.
 * Adds the entry when it doesn't already exist. Pure — does not
 * mutate the input. Used by the chevron and hide callbacks the grid
 * threads into each card.
 */
function setEntryField(
  manifest: readonly MagpieCardManifestEntry[],
  cardId: string,
  field: 'collapsed' | 'hidden',
  value: boolean,
): MagpieCardManifestEntry[] {
  let existing = false
  const next: MagpieCardManifestEntry[] = manifest.map((manifestEntry) => {
    if (manifestEntry.id !== cardId) return manifestEntry
    existing = true
    return { ...manifestEntry, [field]: value }
  })
  if (!existing) {
    next.push({ id: cardId, [field]: value })
  }
  return next
}

/**
 * Renders the "N cards hidden · Show" pill below the grid when any
 * manifest entry has `hidden: true`. Clicking expands an inline list
 * with a Restore button per hidden card — the lightweight in-page
 * restore affordance the layout uses instead of a separate settings
 * page (keeps hiding reversible without context-switching).
 */
function HiddenCardsPill({
  hiddenIds,
  manifest,
  onManifestChange,
}: {
  hiddenIds: readonly string[]
  manifest: readonly MagpieCardManifestEntry[]
  onManifestChange: (next: readonly MagpieCardManifestEntry[]) => void
}): React.ReactElement {
  const [expanded, setExpanded] = useState(false)
  return (
    <div className="mt-4 rounded-lg border border-border bg-card/60">
      <button
        type="button"
        onClick={(): void => setExpanded((previous) => !previous)}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 font-mono text-muted-foreground text-xs hover:text-foreground"
        aria-expanded={expanded}
      >
        <span className="flex items-center gap-2">
          <Eye size={HIDDEN_PILL_ICON_SIZE_PX} />
          {hiddenIds.length} card{hiddenIds.length === 1 ? '' : 's'} hidden
        </span>
        <span>{expanded ? 'Hide list' : 'Show'}</span>
      </button>
      {expanded && (
        <ul className="border-border border-t px-3 py-2">
          {hiddenIds.map((hiddenCardId) => (
            <li
              key={hiddenCardId}
              className="flex items-center justify-between gap-3 py-1 font-mono text-foreground text-xs"
            >
              <span className="truncate">{hiddenCardId}</span>
              <button
                type="button"
                onClick={(): void =>
                  onManifestChange(
                    setEntryField(manifest, hiddenCardId, 'hidden', false),
                  )
                }
                className="shrink-0 rounded border border-border px-2 py-0.5 hover:bg-muted"
              >
                Restore
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/**
 * Grid container that arranges {@link MagpieCard}s into a 4-column
 * CSS grid at `md+` breakpoints and a single column at narrower
 * widths. Per-card spans come from either the card's declared
 * defaults or an optional manifest override.
 *
 * Row tracks size by content (`grid-auto-rows: auto`); each expanded
 * card carries a per-rowSpan `min-height` (240px × rowSpan + gaps)
 * to enforce the "1 row tall" baseline. Collapsed cards drop the
 * min-height — a row containing only collapsed cards shrinks to
 * header height. Strict order, NOT `grid-auto-flow: dense`: anchor
 * links (`#card-foo`) are stable identifiers per card, and dense
 * flow would move cards between visits if a neighbour got hidden.
 *
 * Manifest precedence: card-declared defaults are the source of
 * truth when no manifest is provided; with a manifest, each entry's
 * fields fully override the card's defaults (mix-and-match —
 * `colSpan` from manifest, `rowSpan` from card — is supported by
 * leaving the override undefined).
 *
 * **Controlled chrome** — when `onManifestChange` is supplied, the
 * grid threads collapse/hide callbacks into each card so the
 * chevron and hide button render and mutate the manifest via the
 * supplied callback. When `onManifestChange` is omitted the grid
 * stays a pure presentational layout (no chrome controls, no
 * mutations).
 *
 * See `/dev/magpie-grid` for the working demo.
 */
export function MagpieCardGrid({
  manifest,
  onManifestChange,
  children,
}: MagpieCardGridProps): React.ReactElement {
  const manifestIndex = buildManifestIndex(manifest)
  // The chrome controls (chevron + hide) only render when the parent
  // owns manifest state. Otherwise there's no consumer for the
  // mutations and surfacing the controls would be dishonest UX.
  const chromeEnabled = onManifestChange !== undefined
  const currentManifest = manifest ?? []

  // Walk the children once, decide per-child whether to omit (hidden)
  // or clone-with-overrides (when manifest entry mutates a span or
  // collapsed flag, or chrome callbacks need to be injected).
  // Non-MagpieCard children pass through unmodified.
  const processedChildren = Children.map(children, (child) => {
    if (!isValidElement(child)) return child
    if (child.type !== MagpieCard) return child

    const cardProps = child.props as MagpieCardProps
    const manifestEntry = manifestIndex.get(cardProps.id)
    if (manifestEntry?.hidden === true) return null

    // Build the override prop bag. Span fields override card defaults
    // when present in the manifest; collapsed flag flows through if
    // set; chrome callbacks attach only when chromeEnabled.
    const overrides: Partial<MagpieCardProps> = {}
    if (manifestEntry?.colSpan !== undefined) {
      overrides.defaultColSpan = manifestEntry.colSpan
    }
    if (manifestEntry?.rowSpan !== undefined) {
      overrides.defaultRowSpan = manifestEntry.rowSpan
    }
    if (manifestEntry?.collapsed !== undefined) {
      overrides.collapsed = manifestEntry.collapsed
    }
    if (chromeEnabled) {
      overrides.onCollapsedChange = (nextCollapsed: boolean): void =>
        onManifestChange(
          setEntryField(
            currentManifest,
            cardProps.id,
            'collapsed',
            nextCollapsed,
          ),
        )
      overrides.onHide = (): void =>
        onManifestChange(
          setEntryField(currentManifest, cardProps.id, 'hidden', true),
        )
    }

    if (Object.keys(overrides).length === 0) return child
    return cloneElement(child, overrides)
  })

  // Surface the "N cards hidden" pill only when the parent is in
  // control AND something is actually hidden. Without a manifest
  // mutator there's no way to restore, so we don't tempt the user.
  const hiddenIds: string[] = chromeEnabled
    ? currentManifest
        .filter((manifestEntry) => manifestEntry.hidden === true)
        .map((manifestEntry) => manifestEntry.id)
    : []

  return (
    <div>
      <div
        className={cn(
          // Row tracks size by content (`grid-auto-rows: auto` is the
          // implicit default) so a fully-collapsed row shrinks to the
          // height of its headers instead of holding the 240px
          // baseline. Each expanded {@link MagpieCard} enforces its
          // own per-rowSpan `min-height` so the baseline survives
          // wherever an expanded card lives.
          'grid grid-cols-1 gap-4 md:grid-cols-4',
        )}
        data-magpie-card-grid
      >
        {processedChildren}
      </div>
      {hiddenIds.length > 0 && onManifestChange !== undefined && (
        <HiddenCardsPill
          hiddenIds={hiddenIds}
          manifest={currentManifest}
          onManifestChange={onManifestChange}
        />
      )}
    </div>
  )
}
