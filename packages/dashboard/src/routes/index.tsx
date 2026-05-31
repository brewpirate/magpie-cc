import { createFileRoute, useNavigate } from '@tanstack/react-router'
import type React from 'react'
import { useEffect, useState } from 'react'
import type { MagpieCardMoveTarget } from '@/components/magpie/MagpieCard'
import {
  MagpieCardGrid,
  type MagpieCardManifestEntry,
} from '@/components/magpie/MagpieCardGrid'
import { AccountSwitcherCard } from '@/components/panels/command/AccountSwitcherCard'
import { AgentFanoutCard } from '@/components/panels/command/AgentFanoutCard'
import { AttentionBar } from '@/components/panels/command/AttentionBar'
import { CacheEfficiencyCard } from '@/components/panels/command/CacheEfficiencyCard'
import { ClaudeStatusCard } from '@/components/panels/command/ClaudeStatusCard'
import { CostByOutcomeCard } from '@/components/panels/command/CostByOutcomeCard'
import { EditAcceptanceCard } from '@/components/panels/command/EditAcceptanceCard'
import { HookActivityCard } from '@/components/panels/command/HookActivityCard'
import { KpiRow } from '@/components/panels/command/KpiRow'
import { LiveSessionsCard } from '@/components/panels/command/LiveSessionsCard'
import { PressurePanel } from '@/components/panels/command/PressurePanel'
import { ProductivityCard } from '@/components/panels/command/ProductivityCard'
import { ProjectBreakdownCard } from '@/components/panels/command/ProjectBreakdownCard'
import { SessionOutcomesCard } from '@/components/panels/command/SessionOutcomesCard'
import { SystemHealthStrip } from '@/components/panels/command/SystemHealthStrip'
import { ToolLatencyCard } from '@/components/panels/command/ToolLatencyCard'
import { UsageHistoryCard } from '@/components/panels/command/UsageHistoryCard'
import { CleanRunTile } from '@/components/panels/main/CleanRunTile'
import { HighestTokensTile } from '@/components/panels/main/HighestTokensTile'
import { LongestSessionTile } from '@/components/panels/main/LongestSessionTile'
import { TokensTimeline } from '@/components/panels/tokens/TokensTimeline'
import { WindowControlBar } from '@/components/panels/tokens/WindowControlBar'
import { SectionLabel } from '@/components/ui/SectionLabel'
import { useMainSectionsState } from '@/hooks/useMainSectionsState'
import {
  addSection,
  applyManifestToSection,
  DEFAULT_MAIN_SECTIONS,
  deleteSection,
  deriveManifest,
  type MainSection,
  moveCardBetweenSections,
  renameSection,
  reorderSection,
  resolveSectionHint,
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
 * Built per-render from `range` because the range-driven cards close over
 * the active window; the section *structure* is static
 * ({@link DEFAULT_MAIN_SECTIONS}), the elements are not.
 *
 * @param range - The active time window threaded into range-aware cards.
 */
function buildMainCardPool(
  range: StandardRange,
): Record<string, React.ReactElement> {
  // `key` matches `id` on every element: the section-cards array passed
  // as grid children is keyed by React on the id (stable + unique
  // page-wide), so a card keeps its identity when it later moves between
  // sections. The grid re-keys internally too, but the array in JSX
  // children position needs keys at creation to satisfy React.
  return {
    'account-switcher': (
      <AccountSwitcherCard key="account-switcher" id="account-switcher" />
    ),
    'usage-history': (
      <UsageHistoryCard key="usage-history" id="usage-history" />
    ),
    'claude-status': (
      <ClaudeStatusCard key="claude-status" id="claude-status" />
    ),
    'live-sessions': (
      <LiveSessionsCard key="live-sessions" id="live-sessions" />
    ),
    'longest-session': (
      <LongestSessionTile
        key="longest-session"
        id="longest-session"
        range="all"
      />
    ),
    'highest-tokens': (
      <HighestTokensTile key="highest-tokens" id="highest-tokens" range="all" />
    ),
    'clean-run': <CleanRunTile key="clean-run" id="clean-run" range="30d" />,
    'tokens-timeline': (
      <TokensTimeline
        key="tokens-timeline"
        id="tokens-timeline"
        query={{ range }}
      />
    ),
    'cache-efficiency': (
      <CacheEfficiencyCard
        key="cache-efficiency"
        id="cache-efficiency"
        range={range}
      />
    ),
    'edit-acceptance': (
      <EditAcceptanceCard
        key="edit-acceptance"
        id="edit-acceptance"
        range={range}
      />
    ),
    productivity: (
      <ProductivityCard key="productivity" id="productivity" range={range} />
    ),
    'hook-activity': (
      <HookActivityCard key="hook-activity" id="hook-activity" range={range} />
    ),
    'session-outcomes': (
      <SessionOutcomesCard
        key="session-outcomes"
        id="session-outcomes"
        range={range}
      />
    ),
    'cost-by-outcome': (
      <CostByOutcomeCard
        key="cost-by-outcome"
        id="cost-by-outcome"
        range={range}
      />
    ),
    'tool-latency': (
      <ToolLatencyCard key="tool-latency" id="tool-latency" range={range} />
    ),
    'agent-fanout': (
      <AgentFanoutCard key="agent-fanout" id="agent-fanout" range={range} />
    ),
    'project-breakdown': (
      <ProjectBreakdownCard
        key="project-breakdown"
        id="project-breakdown"
        range={range}
      />
    ),
    'system-pressure': (
      <PressurePanel key="system-pressure" id="system-pressure" range={range} />
    ),
  }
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

  // The card-element pool, rebuilt when the range changes. Sections
  // reference cards by id; we render `cardPool[id]` wherever the id
  // currently lives.
  const cardPool = buildMainCardPool(range)

  // Layout-edit mode: one page-level toggle that pins every card's chrome
  // visible and surfaces the section-authoring affordances — per-card
  // "Move to section" menus, section reorder ▲/▼, inline rename, delete,
  // and the "Add section" button. Read mode keeps the at-rest hover-reveal
  // and hides all authoring controls.
  const [isEditMode, setIsEditMode] = useState(false)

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
        {/* Layout-edit toggle. In edit mode every card pins its chrome and
            shows resize + the "Move to section" menu; section headers show
            reorder/rename/delete controls and an "Add section" button. */}
        <button
          type="button"
          onClick={(): void => setIsEditMode((previous) => !previous)}
          aria-pressed={isEditMode}
          className="shrink-0 rounded border border-border px-3 py-1 font-mono text-muted-foreground text-xs transition-colors hover:bg-muted hover:text-foreground aria-pressed:border-primary aria-pressed:text-foreground"
        >
          {isEditMode ? 'Done' : 'Edit layout'}
        </button>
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
  )
}
