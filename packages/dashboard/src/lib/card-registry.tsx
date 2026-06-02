import type React from 'react'
import { CleanRunTile } from '@/components/cards/highlights/CleanRunTile'
import { HighestTokensTile } from '@/components/cards/highlights/HighestTokensTile'
import { LongestSessionTile } from '@/components/cards/highlights/LongestSessionTile'
import { AccountSwitcherCard } from '@/components/cards/live/AccountSwitcherCard'
import { ClaudeStatusCard } from '@/components/cards/live/ClaudeStatusCard'
import { LiveSessionsCard } from '@/components/cards/live/LiveSessionsCard'
import { UsageHistoryCard } from '@/components/cards/live/UsageHistoryCard'
import { CacheEfficiencyCard } from '@/components/cards/metrics/CacheEfficiencyCard'
import { EditAcceptanceCard } from '@/components/cards/metrics/EditAcceptanceCard'
import { HookActivityCard } from '@/components/cards/metrics/HookActivityCard'
import { ProductivityCard } from '@/components/cards/metrics/ProductivityCard'
import { CostByOutcomeCard } from '@/components/cards/outcomes/CostByOutcomeCard'
import { ProjectBreakdownCard } from '@/components/cards/outcomes/ProjectBreakdownCard'
import { SessionOutcomesCard } from '@/components/cards/outcomes/SessionOutcomesCard'
import { PressurePanel } from '@/components/cards/pressure/PressurePanel'
import { TokensTimelineCard } from '@/components/cards/tokens/TokensTimelineCard'
import { AgentFanoutCard } from '@/components/cards/tools/AgentFanoutCard'
import { ToolLatencyCard } from '@/components/cards/tools/ToolLatencyCard'
import type {
  MagpieCardColSpan,
  MagpieCardGridForwardedProps,
  MagpieCardSpan,
} from '@/components/magpie/MagpieCard'

/**
 * The card-library taxonomy: every category a Magpie card can belong to.
 * Each value is also the folder name under `components/cards/<category>/`
 * (the categories were established by the Slice-0 move; this is their first
 * code consumer — see `components/cards/README.md`).
 *
 * `session` and `project` are entity-scoped (a card bound to one `sessionId`
 * / project `$hash`). Their folders are empty in v1; future registry entries
 * land there. `pressure` was added for the system-pressure card (its own
 * section, a distinct runtime-pressure type); `project-breakdown` is a global
 * chart and lives under `outcomes`, not `project`.
 */
export type CardCategory =
  | 'live'
  | 'metrics'
  | 'outcomes'
  | 'tokens'
  | 'tools'
  | 'highlights'
  | 'pressure'
  | 'session'
  | 'project'

/**
 * The uniform signature every library card conforms to: it takes only its
 * instance `id` plus the grid's forwarded chrome bag, and reads any shared
 * inputs (range, …) from page context — never a bespoke prop. This is the
 * change (#338 Slice 1) that makes a card placeable by the registry rather
 * than hand-wired in JSX.
 */
export type CardComponent = (
  props: { id: string } & MagpieCardGridForwardedProps,
) => React.ReactElement

/**
 * A library entry: the metadata the registry holds for one card. `cardKey`
 * is the stable lookup key (and, in v1 where a page holds one instance per
 * card, the manifest entry's `id`). The span fields are the card's default
 * footprint when freshly added (the picker in a later slice seeds a manifest
 * entry from them); the live Main-page layout still comes from the section
 * config, not these defaults.
 */
export interface CardDefinition {
  /** Stable registry key, e.g. `'cache-efficiency'`. */
  cardKey: string
  /** Library display name (shown in the add-card picker, a later slice). */
  title: string
  /** The card's type/category — its folder under `components/cards/`. */
  category: CardCategory
  /** Default column span (1–12) when the card is added fresh. */
  defaultColSpan: MagpieCardColSpan
  /** Default row span (1–4) when the card is added fresh. */
  defaultRowSpan: MagpieCardSpan
  /** Resize floor — the narrowest column span the card stays legible at. */
  minColSpan: MagpieCardColSpan
  /**
   * Height-resize floor — the shortest row span the card stays legible at.
   * Optional and defaults to 1 (most cards read fine at a single row), unlike
   * the required {@link CardDefinition.minColSpan} which has a real per-card
   * value for nearly every card. Set it only on a card whose body needs more
   * than one row to be readable (a time-axis chart, a multi-row table); the
   * grid disables the height `-` control once a card reaches this floor. A
   * visual audit decides which cards earn a value above 1 — left unset here so
   * we don't bake speculative floors before that audit.
   */
  minRowSpan?: MagpieCardSpan
  /** The card component, conforming to the uniform {@link CardComponent} signature. */
  component: CardComponent
}

/**
 * The card library: every registry-eligible card, keyed by `cardKey`. v1
 * lists the globally-filterable Main-page cards (driven by page-level inputs
 * — currently the range control). Span/category values mirror the Main
 * page's `DEFAULT_MAIN_SECTIONS` placement.
 *
 * This is the source of truth for "which cards exist" — the Main page's
 * card-element pool is built from it (#338 Slice 1). Entity-scoped cards
 * (session/project) join later by adding entries here, no schema change.
 */
export const CARD_REGISTRY: Record<string, CardDefinition> = {
  // Live (real-time status; explicitly placed on the Main page's Live row).
  'account-switcher': {
    cardKey: 'account-switcher',
    title: 'Switch Account',
    category: 'live',
    defaultColSpan: 3,
    defaultRowSpan: 1,
    minColSpan: 3,
    minRowSpan: 1,
    component: AccountSwitcherCard,
  },
  'usage-history': {
    cardKey: 'usage-history',
    title: 'Usage History',
    category: 'live',
    defaultColSpan: 3,
    defaultRowSpan: 1,
    minColSpan: 3,
    minRowSpan: 1,
    component: UsageHistoryCard,
  },
  'claude-status': {
    cardKey: 'claude-status',
    title: 'Claude Status',
    category: 'live',
    defaultColSpan: 6,
    defaultRowSpan: 2,
    minColSpan: 4,
    minRowSpan: 1,
    component: ClaudeStatusCard,
  },
  'live-sessions': {
    cardKey: 'live-sessions',
    title: 'Live Sessions',
    category: 'live',
    defaultColSpan: 3,
    defaultRowSpan: 2,
    minColSpan: 3,
    minRowSpan: 1,
    component: LiveSessionsCard,
  },
  // Highlights (single-stat tiles; fixed all-time / 30d windows internally).
  'longest-session': {
    cardKey: 'longest-session',
    title: 'Longest Session',
    category: 'highlights',
    defaultColSpan: 3,
    defaultRowSpan: 1,
    minColSpan: 3,
    minRowSpan: 1,
    component: LongestSessionTile,
  },
  'highest-tokens': {
    cardKey: 'highest-tokens',
    title: 'Most Tokens',
    category: 'highlights',
    defaultColSpan: 3,
    defaultRowSpan: 1,
    minColSpan: 3,
    minRowSpan: 1,
    component: HighestTokensTile,
  },
  'clean-run': {
    cardKey: 'clean-run',
    title: 'Best Clean Run',
    category: 'highlights',
    defaultColSpan: 3,
    defaultRowSpan: 1,
    minColSpan: 3,
    minRowSpan: 1,
    component: CleanRunTile,
  },
  // Token usage.
  'tokens-timeline': {
    cardKey: 'tokens-timeline',
    title: 'Burn Timeline',
    category: 'tokens',
    defaultColSpan: 12,
    defaultRowSpan: 2,
    minColSpan: 6,
    minRowSpan: 1,
    component: TokensTimelineCard,
  },
  // Metrics (range-aware aggregates).
  'cache-efficiency': {
    cardKey: 'cache-efficiency',
    title: 'Cache Efficiency',
    category: 'metrics',
    defaultColSpan: 3,
    defaultRowSpan: 1,
    minColSpan: 3,
    minRowSpan: 1,
    component: CacheEfficiencyCard,
  },
  'edit-acceptance': {
    cardKey: 'edit-acceptance',
    title: 'Edit Acceptance',
    category: 'metrics',
    defaultColSpan: 3,
    defaultRowSpan: 1,
    minColSpan: 3,
    minRowSpan: 1,
    component: EditAcceptanceCard,
  },
  productivity: {
    cardKey: 'productivity',
    title: 'Productivity',
    category: 'metrics',
    defaultColSpan: 3,
    defaultRowSpan: 1,
    minColSpan: 3,
    minRowSpan: 1,
    component: ProductivityCard,
  },
  'hook-activity': {
    cardKey: 'hook-activity',
    title: 'Hook Activity',
    category: 'metrics',
    defaultColSpan: 3,
    defaultRowSpan: 1,
    minColSpan: 3,
    minRowSpan: 1,
    component: HookActivityCard,
  },
  // Outcomes.
  'session-outcomes': {
    cardKey: 'session-outcomes',
    title: 'Session Outcomes',
    category: 'outcomes',
    defaultColSpan: 6,
    defaultRowSpan: 1,
    minColSpan: 4,
    minRowSpan: 1,
    component: SessionOutcomesCard,
  },
  'cost-by-outcome': {
    cardKey: 'cost-by-outcome',
    title: 'Cost by Outcome',
    category: 'outcomes',
    defaultColSpan: 6,
    defaultRowSpan: 1,
    minColSpan: 4,
    minRowSpan: 1,
    component: CostByOutcomeCard,
  },
  'project-breakdown': {
    cardKey: 'project-breakdown',
    title: 'Project Breakdown',
    category: 'outcomes',
    defaultColSpan: 12,
    defaultRowSpan: 1,
    minColSpan: 6,
    minRowSpan: 1,
    component: ProjectBreakdownCard,
  },
  // Tools & activity.
  'tool-latency': {
    cardKey: 'tool-latency',
    title: 'Tool Latency',
    category: 'tools',
    defaultColSpan: 9,
    defaultRowSpan: 1,
    minColSpan: 6,
    minRowSpan: 1,
    component: ToolLatencyCard,
  },
  'agent-fanout': {
    cardKey: 'agent-fanout',
    title: 'Agent Fanout',
    category: 'tools',
    defaultColSpan: 3,
    defaultRowSpan: 2,
    minColSpan: 3,
    minRowSpan: 1,
    component: AgentFanoutCard,
  },
  // System pressure.
  'system-pressure': {
    cardKey: 'system-pressure',
    title: 'System Pressure',
    category: 'pressure',
    defaultColSpan: 12,
    defaultRowSpan: 2,
    minColSpan: 6,
    minRowSpan: 1,
    component: PressurePanel,
  },
}
