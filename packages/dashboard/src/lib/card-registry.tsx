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
import { TokensBurnTimelineCard } from '@/components/cards/tokens/TokensBurnTimelineCard'
import { TokensTimelineCard } from '@/components/cards/tokens/TokensTimelineCard'
import { AgentFanoutCard } from '@/components/cards/tools/AgentFanoutCard'
import { ToolLatencyCard } from '@/components/cards/tools/ToolLatencyCard'
import type {
  MagpieCardColSpan,
  MagpieCardGridForwardedProps,
  MagpieCardSpan,
} from '@/components/magpie/MagpieCard'
// Tokens-route library cards (#338 route conversion). These read the Tokens
// page's shared inputs (window / cwd / account) from page context via
// `useTokensQuery` / `usePageContext`, so they conform to the uniform
// CardComponent signature exactly like the cards above.
import { CacheLeveragePanel } from '@/components/panels/tokens/CacheLeveragePanel'
import { CompactionCliffPanel } from '@/components/panels/tokens/CompactionCliffPanel'
import { CostByOutcomePanel } from '@/components/panels/tokens/CostByOutcomePanel'
import { EffectiveVsRawPanel } from '@/components/panels/tokens/EffectiveVsRawPanel'
import { NestedTreemapCard } from '@/components/panels/tokens/NestedTreemapCard'
import { PromptDistributionChart } from '@/components/panels/tokens/PromptDistributionChart'
import { TokensByModel } from '@/components/panels/tokens/TokensByModel'
import { TokensByProject } from '@/components/panels/tokens/TokensByProject'
import { TokensByToolPanel } from '@/components/panels/tokens/TokensByToolPanel'
import { TokensKpiStrip } from '@/components/panels/tokens/TokensKpiStrip'
import { TopSessionsTable } from '@/components/panels/tokens/TopSessionsTable'
// Session-route library cards (#338 — the first entity-scoped route
// conversion). Each reads the active `sessionId` from the session page's
// PageProvider via `usePageContext`, so they conform to the uniform
// CardComponent signature (id-only) exactly like the cards above.
import { ContextWindowCard } from '@/components/panels/sessions/ContextWindowCard'
import { GitStatsCard } from '@/components/panels/sessions/GitStatsCard'
import { SessionVerticalTimeline } from '@/components/panels/sessions/SessionVerticalTimeline'
import { SkillsCard } from '@/components/panels/sessions/SkillsCard'
import { StruggleCard } from '@/components/panels/sessions/StruggleCard'
import { TasksCard } from '@/components/panels/sessions/TasksCard'
import { TokenBreakdownCard } from '@/components/panels/sessions/TokenBreakdownCard'
import { ToolsCard } from '@/components/panels/sessions/ToolsCard'
// Project-route library cards (#338 — the `/projects/$hash` entity-scoped
// route conversion). Each reads the active project hash + range from the
// project page's PageProvider via `useProjectCardScope`, so they conform to
// the uniform id-only CardComponent signature exactly like the cards above.
import { ProjectCacheCard } from '@/components/panels/projects/ProjectCacheCard'
import { ProjectKpiStrip } from '@/components/panels/projects/ProjectKpiStrip'
import { ProjectMemoryCard } from '@/components/panels/projects/ProjectMemoryCard'
import { ProjectModelsCard } from '@/components/panels/projects/ProjectModelsCard'
import { ProjectSessionsCard } from '@/components/panels/projects/ProjectSessionsCard'
import { ProjectSubagentsCard } from '@/components/panels/projects/ProjectSubagentsCard'
import { ProjectTimeline } from '@/components/panels/projects/ProjectTimeline'
import { ProjectTokenTrendCard } from '@/components/panels/projects/ProjectTokenTrendCard'
import { ProjectToolErrorsCard } from '@/components/panels/projects/ProjectToolErrorsCard'
import { ProjectToolsCard } from '@/components/panels/projects/ProjectToolsCard'
// Skills / Tasks (command) / Activity route library cards (#338 — the final
// route conversions of the sweep). Skills + command cards take no page inputs
// (id-only); the activity cards read range / account from the activity
// PageProvider, so all conform to the uniform id-only CardComponent signature.
import { ContextHealthCard } from '@/components/panels/skills/ContextHealthCard'
import { MCPPanel } from '@/components/panels/skills/MCPPanel'
import { SkillCostCard } from '@/components/panels/skills/SkillCostCard'
import { SkillsRegistry } from '@/components/panels/skills/SkillsRegistry'
import { DecisionLatencyCard } from '@/components/panels/command/DecisionLatencyCard'
import { DecisionsCard } from '@/components/panels/command/DecisionsCard'
import { InboxCard } from '@/components/panels/command/InboxCard'
import { SchedulesCard } from '@/components/panels/command/SchedulesCard'
import { TaskBoard } from '@/components/panels/command/TaskBoard'
import { ChartsStrip } from '@/components/panels/activity/ChartsStrip'
import { HeatmapGrid } from '@/components/panels/activity/HeatmapGrid'
import { OtelFirehose } from '@/components/panels/activity/OtelFirehose'
import { SessionsTable } from '@/components/panels/activity/SessionsTable'
import { ToolSequenceCard } from '@/components/panels/activity/ToolSequenceCard'
import { UnifiedFailures } from '@/components/panels/activity/UnifiedFailures'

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
 * chart and lives under `outcomes`, not `project`. `skills`, `command`, and
 * `activity` group the cards on those routes (their `panels/` folders) — the
 * final route conversions of the #338 sweep.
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
  | 'skills'
  | 'command'
  | 'activity'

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
  /** Default row span (1–8) when the card is added fresh. */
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
 * The card library: every registry-eligible card, keyed by `cardKey`. Slice 1
 * listed only the Main-page cards; the `/tokens` route conversion (#338) adds
 * the Tokens-page cards (the `tokens-*` keys below), so the registry is no
 * longer one-to-one with the Main page — it is the union of every page's
 * registry-driven cards. Each page renders the subset it places (the Main page
 * via `DEFAULT_MAIN_SECTIONS`, the Tokens page via its default manifest).
 *
 * This is the source of truth for "which cards exist" — every page's
 * card-element pool / registry grid is built from it. Tokens keys are
 * `tokens-` prefixed so a Tokens panel can't collide with a same-named
 * Main-page card (e.g. `cost-by-outcome` vs `tokens-cost-by-outcome`).
 * Entity-scoped cards join by adding entries here, no schema change: the
 * session cards (`session-*`) landed with the `/sessions/$id` conversion;
 * project cards join the same way when that route converts.
 */
export const CARD_REGISTRY: Record<string, CardDefinition> = {
  // Live (real-time status; explicitly placed on the Main page's Live row).
  'account-switcher': {
    cardKey: 'account-switcher',
    title: 'Switch Account',
    category: 'live',
    defaultColSpan: 3,
    defaultRowSpan: 2,
    minColSpan: 3,
    minRowSpan: 1,
    component: AccountSwitcherCard,
  },
  'usage-history': {
    cardKey: 'usage-history',
    title: 'Usage History',
    category: 'live',
    defaultColSpan: 3,
    defaultRowSpan: 2,
    minColSpan: 3,
    minRowSpan: 1,
    component: UsageHistoryCard,
  },
  'claude-status': {
    cardKey: 'claude-status',
    title: 'Claude Status',
    category: 'live',
    defaultColSpan: 6,
    defaultRowSpan: 4,
    minColSpan: 4,
    minRowSpan: 1,
    component: ClaudeStatusCard,
  },
  'live-sessions': {
    cardKey: 'live-sessions',
    title: 'Live Sessions',
    category: 'live',
    defaultColSpan: 3,
    defaultRowSpan: 4,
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
    defaultRowSpan: 2,
    minColSpan: 3,
    minRowSpan: 1,
    component: LongestSessionTile,
  },
  'highest-tokens': {
    cardKey: 'highest-tokens',
    title: 'Most Tokens',
    category: 'highlights',
    defaultColSpan: 3,
    defaultRowSpan: 2,
    minColSpan: 3,
    minRowSpan: 1,
    component: HighestTokensTile,
  },
  'clean-run': {
    cardKey: 'clean-run',
    title: 'Best Clean Run',
    category: 'highlights',
    defaultColSpan: 3,
    defaultRowSpan: 2,
    minColSpan: 3,
    minRowSpan: 1,
    component: CleanRunTile,
  },
  // Token usage — the Main-page burn timeline (range-only adapter).
  'tokens-timeline': {
    cardKey: 'tokens-timeline',
    title: 'Burn Timeline',
    category: 'tokens',
    defaultColSpan: 12,
    defaultRowSpan: 4,
    minColSpan: 6,
    minRowSpan: 1,
    component: TokensTimelineCard,
  },
  // Token usage — the `/tokens` route's cards (#338 route conversion). Keys
  // are `tokens-` prefixed to stay distinct from same-named Main-page cards
  // (e.g. the Main page's `cost-by-outcome` outcomes card vs the Tokens
  // route's `tokens-cost-by-outcome` panel). Span defaults mirror the old
  // hand-placed `/tokens` layout so the converted page renders in the same
  // shape before any user edits.
  'tokens-kpi-strip': {
    cardKey: 'tokens-kpi-strip',
    title: 'Token KPIs',
    category: 'tokens',
    defaultColSpan: 12,
    defaultRowSpan: 2,
    minColSpan: 6,
    minRowSpan: 1,
    component: TokensKpiStrip,
  },
  'tokens-burn-timeline': {
    cardKey: 'tokens-burn-timeline',
    title: 'Burn Timeline (window)',
    category: 'tokens',
    defaultColSpan: 12,
    defaultRowSpan: 4,
    minColSpan: 6,
    minRowSpan: 1,
    component: TokensBurnTimelineCard,
  },
  'tokens-cache-leverage': {
    cardKey: 'tokens-cache-leverage',
    title: 'Cache Leverage',
    category: 'tokens',
    defaultColSpan: 6,
    defaultRowSpan: 2,
    minColSpan: 6,
    minRowSpan: 1,
    component: CacheLeveragePanel,
  },
  'tokens-effective-vs-raw': {
    cardKey: 'tokens-effective-vs-raw',
    title: 'Effective vs Raw',
    category: 'tokens',
    defaultColSpan: 6,
    defaultRowSpan: 2,
    minColSpan: 6,
    minRowSpan: 1,
    component: EffectiveVsRawPanel,
  },
  'tokens-compaction-cliff': {
    cardKey: 'tokens-compaction-cliff',
    title: 'Compaction Cliff',
    category: 'tokens',
    defaultColSpan: 6,
    defaultRowSpan: 2,
    minColSpan: 6,
    minRowSpan: 1,
    component: CompactionCliffPanel,
  },
  'tokens-cost-by-outcome': {
    cardKey: 'tokens-cost-by-outcome',
    title: 'Cost by Outcome',
    category: 'tokens',
    defaultColSpan: 6,
    defaultRowSpan: 2,
    minColSpan: 6,
    minRowSpan: 1,
    component: CostByOutcomePanel,
  },
  'tokens-by-model': {
    cardKey: 'tokens-by-model',
    title: 'By Model',
    category: 'tokens',
    defaultColSpan: 6,
    defaultRowSpan: 4,
    minColSpan: 6,
    minRowSpan: 1,
    component: TokensByModel,
  },
  'tokens-by-project': {
    cardKey: 'tokens-by-project',
    title: 'By Project',
    category: 'tokens',
    defaultColSpan: 6,
    defaultRowSpan: 4,
    minColSpan: 6,
    minRowSpan: 1,
    component: TokensByProject,
  },
  'tokens-treemap': {
    cardKey: 'tokens-treemap',
    title: 'Token Spread',
    category: 'tokens',
    defaultColSpan: 12,
    defaultRowSpan: 4,
    minColSpan: 6,
    minRowSpan: 1,
    component: NestedTreemapCard,
  },
  'tokens-top-sessions': {
    cardKey: 'tokens-top-sessions',
    title: 'Top Sessions',
    category: 'tokens',
    defaultColSpan: 12,
    defaultRowSpan: 4,
    minColSpan: 6,
    minRowSpan: 1,
    component: TopSessionsTable,
  },
  'tokens-by-tool': {
    cardKey: 'tokens-by-tool',
    title: 'Top Tools by Input Tokens',
    category: 'tokens',
    defaultColSpan: 12,
    defaultRowSpan: 4,
    minColSpan: 6,
    minRowSpan: 1,
    component: TokensByToolPanel,
  },
  'tokens-prompt-distribution': {
    cardKey: 'tokens-prompt-distribution',
    title: 'Prompt Size Distribution',
    category: 'tokens',
    defaultColSpan: 12,
    defaultRowSpan: 4,
    minColSpan: 6,
    minRowSpan: 1,
    component: PromptDistributionChart,
  },
  // Metrics (range-aware aggregates).
  'cache-efficiency': {
    cardKey: 'cache-efficiency',
    title: 'Cache Efficiency',
    category: 'metrics',
    defaultColSpan: 3,
    defaultRowSpan: 2,
    minColSpan: 3,
    minRowSpan: 1,
    component: CacheEfficiencyCard,
  },
  'edit-acceptance': {
    cardKey: 'edit-acceptance',
    title: 'Edit Acceptance',
    category: 'metrics',
    defaultColSpan: 3,
    defaultRowSpan: 2,
    minColSpan: 3,
    minRowSpan: 1,
    component: EditAcceptanceCard,
  },
  productivity: {
    cardKey: 'productivity',
    title: 'Productivity',
    category: 'metrics',
    defaultColSpan: 3,
    defaultRowSpan: 2,
    minColSpan: 3,
    minRowSpan: 1,
    component: ProductivityCard,
  },
  'hook-activity': {
    cardKey: 'hook-activity',
    title: 'Hook Activity',
    category: 'metrics',
    defaultColSpan: 3,
    defaultRowSpan: 2,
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
    defaultRowSpan: 2,
    minColSpan: 4,
    minRowSpan: 1,
    component: SessionOutcomesCard,
  },
  'cost-by-outcome': {
    cardKey: 'cost-by-outcome',
    title: 'Cost by Outcome',
    category: 'outcomes',
    defaultColSpan: 6,
    defaultRowSpan: 2,
    minColSpan: 4,
    minRowSpan: 1,
    component: CostByOutcomeCard,
  },
  'project-breakdown': {
    cardKey: 'project-breakdown',
    title: 'Project Breakdown',
    category: 'outcomes',
    defaultColSpan: 12,
    defaultRowSpan: 2,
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
    defaultRowSpan: 2,
    minColSpan: 6,
    minRowSpan: 1,
    component: ToolLatencyCard,
  },
  'agent-fanout': {
    cardKey: 'agent-fanout',
    title: 'Agent Fanout',
    category: 'tools',
    defaultColSpan: 3,
    defaultRowSpan: 4,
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
    defaultRowSpan: 4,
    minColSpan: 6,
    minRowSpan: 1,
    component: PressurePanel,
  },
  // Session (entity-scoped — bound to the page's active sessionId via
  // PageContext, #338). Placed by the `/sessions/$id` detail route; each card
  // reads its sessionId from the session PageProvider, so the registry needs
  // only the id to render it. Span defaults mirror each card's own MagpieCard
  // declaration so the converted detail page renders in its prior shape.
  'session-context-window': {
    cardKey: 'session-context-window',
    title: 'Context Window',
    category: 'session',
    defaultColSpan: 6,
    defaultRowSpan: 4,
    minColSpan: 4,
    minRowSpan: 1,
    component: ContextWindowCard,
  },
  'session-token-breakdown': {
    cardKey: 'session-token-breakdown',
    title: 'Token Breakdown',
    category: 'session',
    defaultColSpan: 6,
    defaultRowSpan: 4,
    minColSpan: 4,
    minRowSpan: 1,
    component: TokenBreakdownCard,
  },
  'session-skills': {
    cardKey: 'session-skills',
    title: 'Skills',
    category: 'session',
    defaultColSpan: 6,
    defaultRowSpan: 4,
    minColSpan: 4,
    minRowSpan: 1,
    component: SkillsCard,
  },
  'session-tools': {
    cardKey: 'session-tools',
    title: 'Tools',
    category: 'session',
    defaultColSpan: 6,
    defaultRowSpan: 6,
    minColSpan: 4,
    minRowSpan: 1,
    component: ToolsCard,
  },
  'session-tasks': {
    cardKey: 'session-tasks',
    title: 'Tasks',
    category: 'session',
    defaultColSpan: 3,
    defaultRowSpan: 4,
    minColSpan: 3,
    minRowSpan: 1,
    component: TasksCard,
  },
  'session-git': {
    cardKey: 'session-git',
    title: 'Git Activity',
    category: 'session',
    defaultColSpan: 3,
    defaultRowSpan: 4,
    minColSpan: 3,
    minRowSpan: 1,
    component: GitStatsCard,
  },
  'session-struggle': {
    cardKey: 'session-struggle',
    title: 'Struggle',
    category: 'session',
    defaultColSpan: 3,
    defaultRowSpan: 4,
    minColSpan: 3,
    minRowSpan: 1,
    component: StruggleCard,
  },
  'session-vertical-timeline': {
    cardKey: 'session-vertical-timeline',
    title: 'Timeline',
    category: 'session',
    defaultColSpan: 12,
    defaultRowSpan: 8,
    minColSpan: 6,
    minRowSpan: 1,
    component: SessionVerticalTimeline,
  },
  // Project (entity-scoped — bound to the page's project hash + range via
  // PageContext, #338). Placed by the `/projects/$hash` detail route; each
  // card reads hash + range from the project PageProvider (via
  // useProjectCardScope), so the registry needs only the id. Span defaults
  // mirror each card's own MagpieCard declaration.
  'project-kpi': {
    cardKey: 'project-kpi',
    title: 'Project Overview',
    category: 'project',
    defaultColSpan: 12,
    defaultRowSpan: 2,
    minColSpan: 6,
    minRowSpan: 1,
    component: ProjectKpiStrip,
  },
  'project-timeline': {
    cardKey: 'project-timeline',
    title: 'Session Outcomes',
    category: 'project',
    defaultColSpan: 9,
    defaultRowSpan: 2,
    minColSpan: 6,
    minRowSpan: 1,
    component: ProjectTimeline,
  },
  'project-token-trend': {
    cardKey: 'project-token-trend',
    title: 'Token Trend',
    category: 'project',
    defaultColSpan: 3,
    defaultRowSpan: 2,
    minColSpan: 3,
    minRowSpan: 1,
    component: ProjectTokenTrendCard,
  },
  'project-tool-errors': {
    cardKey: 'project-tool-errors',
    title: 'Tool Errors',
    category: 'project',
    defaultColSpan: 6,
    defaultRowSpan: 8,
    minColSpan: 6,
    minRowSpan: 1,
    component: ProjectToolErrorsCard,
  },
  'project-cache': {
    cardKey: 'project-cache',
    title: 'Cache Hit Rate',
    category: 'project',
    defaultColSpan: 6,
    defaultRowSpan: 2,
    minColSpan: 6,
    minRowSpan: 1,
    component: ProjectCacheCard,
  },
  'project-models': {
    cardKey: 'project-models',
    title: 'Models',
    category: 'project',
    defaultColSpan: 6,
    defaultRowSpan: 4,
    minColSpan: 6,
    minRowSpan: 1,
    component: ProjectModelsCard,
  },
  'project-subagents': {
    cardKey: 'project-subagents',
    title: 'Subagents',
    category: 'project',
    defaultColSpan: 6,
    defaultRowSpan: 4,
    minColSpan: 6,
    minRowSpan: 1,
    component: ProjectSubagentsCard,
  },
  'project-tools': {
    cardKey: 'project-tools',
    title: 'Top Tools',
    category: 'project',
    defaultColSpan: 6,
    defaultRowSpan: 6,
    minColSpan: 6,
    minRowSpan: 1,
    component: ProjectToolsCard,
  },
  'project-sessions': {
    cardKey: 'project-sessions',
    title: 'Sessions',
    category: 'project',
    defaultColSpan: 12,
    defaultRowSpan: 4,
    minColSpan: 6,
    minRowSpan: 1,
    component: ProjectSessionsCard,
  },
  'project-memory': {
    cardKey: 'project-memory',
    title: 'Memory',
    category: 'project',
    defaultColSpan: 12,
    defaultRowSpan: 8,
    minColSpan: 6,
    minRowSpan: 1,
    component: ProjectMemoryCard,
  },
  // Skills route (no page inputs — id-only cards).
  'skills-cost': {
    cardKey: 'skills-cost',
    title: 'Skill Autonomy',
    category: 'skills',
    defaultColSpan: 6,
    defaultRowSpan: 2,
    minColSpan: 4,
    minRowSpan: 1,
    component: SkillCostCard,
  },
  'skills-context-health': {
    cardKey: 'skills-context-health',
    title: 'Context Health',
    category: 'skills',
    defaultColSpan: 6,
    defaultRowSpan: 2,
    minColSpan: 4,
    minRowSpan: 1,
    component: ContextHealthCard,
  },
  'skills-mcp-servers': {
    cardKey: 'skills-mcp-servers',
    title: 'MCP Servers',
    category: 'skills',
    defaultColSpan: 12,
    defaultRowSpan: 2,
    minColSpan: 6,
    minRowSpan: 1,
    component: MCPPanel,
  },
  'skills-registry': {
    cardKey: 'skills-registry',
    title: 'Skills Registry',
    category: 'skills',
    defaultColSpan: 12,
    defaultRowSpan: 2,
    minColSpan: 6,
    minRowSpan: 1,
    component: SkillsRegistry,
  },
  // Tasks route (command-center cards — no page inputs).
  'tasks-task-board': {
    cardKey: 'tasks-task-board',
    title: 'Task Board',
    category: 'command',
    defaultColSpan: 12,
    defaultRowSpan: 4,
    minColSpan: 6,
    minRowSpan: 1,
    component: TaskBoard,
  },
  'tasks-schedules': {
    cardKey: 'tasks-schedules',
    title: 'Schedules',
    category: 'command',
    defaultColSpan: 3,
    defaultRowSpan: 2,
    minColSpan: 3,
    minRowSpan: 1,
    component: SchedulesCard,
  },
  'tasks-decisions': {
    cardKey: 'tasks-decisions',
    title: 'Decisions',
    category: 'command',
    defaultColSpan: 3,
    defaultRowSpan: 2,
    minColSpan: 3,
    minRowSpan: 1,
    component: DecisionsCard,
  },
  'tasks-inbox': {
    cardKey: 'tasks-inbox',
    title: 'Inbox',
    category: 'command',
    defaultColSpan: 3,
    defaultRowSpan: 2,
    minColSpan: 3,
    minRowSpan: 1,
    component: InboxCard,
  },
  'tasks-decision-latency': {
    cardKey: 'tasks-decision-latency',
    title: 'Decision Latency',
    category: 'command',
    defaultColSpan: 3,
    defaultRowSpan: 2,
    minColSpan: 3,
    minRowSpan: 1,
    component: DecisionLatencyCard,
  },
  // Activity route (global page — cards read range / account from context).
  'activity-heatmap': {
    cardKey: 'activity-heatmap',
    title: 'Token Activity',
    category: 'activity',
    defaultColSpan: 12,
    defaultRowSpan: 2,
    minColSpan: 6,
    minRowSpan: 1,
    component: HeatmapGrid,
  },
  'activity-charts-strip': {
    cardKey: 'activity-charts-strip',
    title: 'Session Outcomes',
    category: 'activity',
    defaultColSpan: 12,
    defaultRowSpan: 2,
    minColSpan: 6,
    minRowSpan: 1,
    component: ChartsStrip,
  },
  'activity-failures': {
    cardKey: 'activity-failures',
    title: 'Sessions with Errors',
    category: 'activity',
    defaultColSpan: 12,
    defaultRowSpan: 6,
    minColSpan: 6,
    minRowSpan: 1,
    component: UnifiedFailures,
  },
  'activity-sessions-table': {
    cardKey: 'activity-sessions-table',
    title: 'Sessions',
    category: 'activity',
    defaultColSpan: 12,
    defaultRowSpan: 4,
    minColSpan: 6,
    minRowSpan: 1,
    component: SessionsTable,
  },
  'activity-tool-sequence': {
    cardKey: 'activity-tool-sequence',
    title: 'Tool Sequences',
    category: 'activity',
    defaultColSpan: 12,
    defaultRowSpan: 4,
    minColSpan: 6,
    minRowSpan: 1,
    component: ToolSequenceCard,
  },
  'activity-otel-firehose': {
    cardKey: 'activity-otel-firehose',
    title: 'OTEL Firehose',
    category: 'activity',
    defaultColSpan: 12,
    defaultRowSpan: 4,
    minColSpan: 6,
    minRowSpan: 1,
    component: OtelFirehose,
  },
}
