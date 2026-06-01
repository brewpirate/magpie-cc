import { createFileRoute, useNavigate } from '@tanstack/react-router'
import type React from 'react'
import { useEffect, useState } from 'react'
import { AddCardPicker } from '@/components/cards/AddCardPicker'
import type { MagpieCardMoveTarget } from '@/components/magpie/MagpieCard'
import {
  MagpieCardGrid,
  type MagpieCardManifestEntry,
} from '@/components/magpie/MagpieCardGrid'
import { PageProvider } from '@/components/pages/PageContext'
import { AttentionBar } from '@/components/panels/command/AttentionBar'
import { KpiRow } from '@/components/panels/command/KpiRow'
import { SystemHealthStrip } from '@/components/panels/command/SystemHealthStrip'
import { WindowControlBar } from '@/components/panels/tokens/WindowControlBar'
import { SectionLabel } from '@/components/ui/SectionLabel'
import { useMainSectionsState } from '@/hooks/useMainSectionsState'
import { CARD_REGISTRY } from '@/lib/card-registry'
import {
  addSection,
  applyManifestToSection,
  DEFAULT_MAIN_SECTIONS,
  deleteSection,
  deriveManifest,
  isCardVisibleInSections,
  type MainSection,
  moveCardBetweenSections,
  renameSection,
  reorderSection,
  resolveSectionHint,
  setCardHiddenInSections,
  UNPLACED_SECTION_ID,
} from '@/lib/main-sections'
import { getPersistedRange, setPersistedRange } from '@/lib/range-persistence'
import type { StandardRange, TokensQuery } from '@/lib/schemas'

/** The time window the command-center dashboard aggregates its KPIs over. */
type Range = StandardRange

/** Range presets accepted by the `/` search param; anything else falls back to
 *  the persisted range or `7d`. */
const VALID_RANGES: Range[] = ['today', '24h', '7d', '30d']

export const Route = createFileRoute('/')({
  validateSearch: (search: Record<string, unknown>) => ({
    range: VALID_RANGES.includes(search.range as Range)
      ? (search.range as Range)
      : (getPersistedRange(VALID_RANGES) ?? ('7d' as const)),
  }),
  component: CommandPage,
})

/**
 * Builds the Main page's card-element pool: a lookup from card id to the
 * rendered card element, with NO layout (span/start) props — those flow
 * in via the section config's derived manifest so the page owns every
 * card's footprint (see `lib/main-sections.ts`). The pool is the
 * indirection that lets a card move between sections at runtime: a
 * section references cards by id and renders `pool[id]` wherever that id
 * currently lives.
 *
 * Sourced from {@link CARD_REGISTRY} (#338 Slice 1): every entry is rendered
 * with the uniform `(props: {id})` signature, with `id === cardKey`. Cards no
 * longer take a `range` prop — range-aware cards read the active window from
 * {@link PageProvider} context, so this no longer closes over `range` and is
 * stable across range changes (the cards re-fetch themselves via context).
 * This is the step that proves the registry against the real Main cards while
 * leaving the rendered output byte-identical.
 */
function buildMainCardPool(): Record<string, React.ReactElement> {
  // `key` matches `id` on every element: the section-cards array passed
  // as grid children is keyed by React on the id (stable + unique
  // page-wide), so a card keeps its identity when it later moves between
  // sections. The grid re-keys internally too, but the array in JSX
  // children position needs keys at creation to satisfy React.
  const pool: Record<string, React.ReactElement> = {}
  for (const definition of Object.values(CARD_REGISTRY)) {
    const CardComponentForEntry = definition.component
    pool[definition.cardKey] = (
      <CardComponentForEntry key={definition.cardKey} id={definition.cardKey} />
    )
  }
  return pool
}

/**
 * The destinations a card in `currentSectionId` may be moved to via the
 * edit-mode "Move to section" menu: every OTHER section that accepts
 * relocated cards. Live (`draggable:false`) is excluded — its cards are
 * CSS-grid hard-pinned by colStart/rowStart — as is the card's own section
 * and the Unplaced holding section (a card leaves Unplaced by moving INTO a
 * real section, never the reverse). Labels are the section headers so the
 * menu reads in the user's own section names.
 */
function computeMoveTargets(
  sections: readonly MainSection[],
  currentSectionId: string,
): MagpieCardMoveTarget[] {
  return sections
    .filter(
      (section) =>
        section.id !== currentSectionId &&
        section.draggable &&
        section.id !== UNPLACED_SECTION_ID,
    )
    .map((section) => ({ id: section.id, label: section.header }))
}

/**
 * Renders the `/` command-center home screen: the top-level overview that
 * stitches together system health, the attention bar, KPI row, live-session
 * cards, and all-time highlight tiles. The landing page of the dashboard.
 *
 * The card sections are **data-driven**: the page holds an ordered list of
 * {@link MainSection}s (in localStorage via {@link useMainSectionsState})
 * and renders each as a `<SectionLabel>` + `<MagpieCardGrid>`, pulling card
 * elements from {@link buildMainCardPool} by id. This sections-as-data
 * shape is what makes each card's span grid-visible — the precondition for
 * proportional stretch, resize, and cross-section drag.
 */
function CommandPage(): React.ReactElement {
  const { range } = Route.useSearch()
  const navigate = useNavigate({ from: '/' })

  // Persist the active range so other pages open in the same window.
  useEffect(() => {
    setPersistedRange(range)
  }, [range])

  const onRangeChange = (next: TokensQuery): void => {
    if ('range' in next) {
      navigate({ search: { range: next.range } }).catch(() => {})
    }
  }

  // Single source of truth for the Main page layout: an ordered list of
  // titled sections, each owning its cards' ids + spans. Replaces the
  // seven per-section manifests this page used pre-#338-Phase-2.
  const [sections, setSections] = useMainSectionsState(DEFAULT_MAIN_SECTIONS)

  // The card-element pool, sourced from the card registry. Sections
  // reference cards by id; we render `cardPool[id]` wherever the id
  // currently lives. Cards read the active window from <PageProvider>
  // (below), so the pool no longer depends on `range`.
  const cardPool = buildMainCardPool()

  // Layout-edit mode: one page-level toggle that pins every card's chrome
  // visible and surfaces the section-authoring affordances — per-card
  // "Move to section" menus, section reorder ▲/▼, inline rename, delete,
  // and the "Add section" button. Read mode keeps the at-rest hover-reveal
  // and hides all authoring controls.
  const [isEditMode, setIsEditMode] = useState(false)

  // Whether the add-card ("Manage cards") picker sheet is open. The picker
  // curates the Main page by toggling each card's `hidden` flag — NOT by
  // adding/removing cards from the section store. True removal would be
  // resurrected on reload by useMainSectionsState's merge-with-defaults
  // back-fill (a removed default card looks "missing" and gets re-added);
  // hiding leaves the card in its section so the merge never re-places it.
  const [isPickerOpen, setIsPickerOpen] = useState(false)

  // Relocate a card to another section (the move-menu pick). Append to the
  // end of the target; `moveCardBetweenSections` clamps the index and
  // preserves the card's full config. Options object (not positional) per
  // `options-objects.md` — three params would otherwise be order-dependent.
  function handleMoveCard(opts: {
    cardId: string
    fromSectionId: string
    toSectionId: string
  }): void {
    const { cardId, fromSectionId, toSectionId } = opts
    const targetSection = sections.find((section) => section.id === toSectionId)
    const toIndex = targetSection?.cards.length ?? 0
    setSections(
      moveCardBetweenSections({
        sections,
        cardId,
        fromSectionId,
        toSectionId,
        toIndex,
      }),
    )
  }

  // The Unplaced holding section is hidden entirely in read mode, and in
  // edit mode only while it holds parked cards. Every other section always
  // renders (an empty one shows its header so the user can move cards in).
  const visibleSections = sections.filter(
    (section) =>
      section.id !== UNPLACED_SECTION_ID ||
      (isEditMode && section.cards.length > 0),
  )

  return (
    // PageProvider publishes the active range into context so the
    // registry-driven cards below read it via usePageContext() instead of
    // a prop (#338 Slice 1). The page route stays the range authority
    // (search param + WindowControlBar); this is a read-only bridge.
    <PageProvider range={range}>
      <div className="space-y-8">
        <div className="space-y-4">
          <SystemHealthStrip />
          <AttentionBar />
          <KpiRow />
        </div>

        <div className="sticky top-0 z-10 -mx-6 flex items-center justify-between gap-4 border-border border-y bg-background/85 px-6 py-2 backdrop-blur-md">
          <WindowControlBar
            value={{ range }}
            onChange={onRangeChange}
            showCwd={false}
            showCustom={false}
          />
          <div className="flex shrink-0 items-center gap-2">
            {/* "Manage cards" opens the picker (edit mode only) — it curates
              which cards show by toggling each card's hidden flag. */}
            {isEditMode && (
              <button
                type="button"
                onClick={(): void => setIsPickerOpen(true)}
                className="rounded border border-border px-3 py-1 font-mono text-muted-foreground text-xs transition-colors hover:bg-muted hover:text-foreground"
              >
                Manage cards
              </button>
            )}
            {/* Layout-edit toggle. In edit mode every card pins its chrome and
              shows resize + the "Move to section" menu; section headers show
              reorder/rename/delete controls and an "Add section" button. */}
            <button
              type="button"
              onClick={(): void => setIsEditMode((previous) => !previous)}
              aria-pressed={isEditMode}
              className="rounded border border-border px-3 py-1 font-mono text-muted-foreground text-xs transition-colors hover:bg-muted hover:text-foreground aria-pressed:border-primary aria-pressed:text-foreground"
            >
              {isEditMode ? 'Done' : 'Edit layout'}
            </button>
          </div>
        </div>

        {visibleSections.map((section) => {
          const isUnplaced = section.id === UNPLACED_SECTION_ID
          // Index in the FULL list (not the filtered one) so reorder bounds
          // are correct even when Unplaced is hidden.
          const realIndex = sections.findIndex(
            (candidate) => candidate.id === section.id,
          )
          const nextSection = sections[realIndex + 1]
          // Cards may move out of any draggable section (incl. Unplaced) but
          // not Live (its cards are explicitly placed). Targets exclude Live,
          // Unplaced, and the card's own section.
          const moveTargets = computeMoveTargets(sections, section.id)
          const canMoveCardsOut = section.draggable && moveTargets.length > 0
          return (
            <section key={section.id}>
              <SectionLabel
                label={section.header}
                hint={resolveSectionHint(section, range)}
                isEditMode={isEditMode}
                // The Unplaced holding section is system-managed: no rename,
                // reorder, or delete. Every other section gets the controls.
                onRename={
                  isUnplaced
                    ? undefined
                    : (header: string): void =>
                        setSections(
                          renameSection({
                            sections,
                            sectionId: section.id,
                            header,
                          }),
                        )
                }
                onMoveUp={
                  isUnplaced
                    ? undefined
                    : (): void =>
                        setSections(
                          reorderSection({
                            sections,
                            sectionId: section.id,
                            direction: 'up',
                          }),
                        )
                }
                onMoveDown={
                  isUnplaced
                    ? undefined
                    : (): void =>
                        setSections(
                          reorderSection({
                            sections,
                            sectionId: section.id,
                            direction: 'down',
                          }),
                        )
                }
                canMoveUp={realIndex > 0}
                canMoveDown={
                  realIndex < sections.length - 1 &&
                  nextSection?.id !== UNPLACED_SECTION_ID
                }
                onDelete={
                  isUnplaced
                    ? undefined
                    : (): void =>
                        setSections(
                          deleteSection({ sections, sectionId: section.id }),
                        )
                }
              />
              <MagpieCardGrid
                manifest={deriveManifest(section)}
                onManifestChange={(
                  nextManifest: readonly MagpieCardManifestEntry[],
                ): void =>
                  setSections(
                    applyManifestToSection(sections, section.id, nextManifest),
                  )
                }
                draggable={section.draggable}
                isEditMode={isEditMode}
                stretch={section.stretch}
                moveTargets={canMoveCardsOut ? moveTargets : undefined}
                onMoveCard={
                  canMoveCardsOut
                    ? (cardId: string, targetId: string): void =>
                        handleMoveCard({
                          cardId,
                          fromSectionId: section.id,
                          toSectionId: targetId,
                        })
                    : undefined
                }
              >
                {section.cards
                  .map((card) => cardPool[card.id])
                  .filter((cardElement) => cardElement !== undefined)}
              </MagpieCardGrid>
            </section>
          )
        })}

        {/* Section authoring: add a new empty section (edit mode only). The
          user populates it via other cards' "Move to section" menus. */}
        {isEditMode && (
          <button
            type="button"
            onClick={(): void => setSections(addSection(sections))}
            className="rounded border border-border border-dashed px-3 py-2 font-mono text-muted-foreground text-xs transition-colors hover:bg-muted hover:text-foreground"
          >
            + Add section
          </button>
        )}
      </div>

      <AddCardPicker
        open={isPickerOpen}
        onClose={(): void => setIsPickerOpen(false)}
        isCardPresent={(cardKey: string): boolean =>
          isCardVisibleInSections(sections, cardKey)
        }
        onToggleCard={(cardKey: string): void => {
          // Toggle = hide/restore (NOT add/remove): a visible card is hidden,
          // a hidden card is restored. `hidden` = "is it currently visible",
          // so the next state is the inverse. Keeps the card in its section
          // (no resurrection-on-reload — see isPickerOpen above).
          setSections(
            setCardHiddenInSections({
              sections,
              cardKey,
              hidden: isCardVisibleInSections(sections, cardKey),
            }),
          )
        }}
      />
    </PageProvider>
  )
}
