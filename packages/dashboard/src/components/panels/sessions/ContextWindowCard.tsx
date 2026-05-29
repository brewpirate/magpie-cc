import type React from 'react'
import {
  Area,
  AreaChart,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { ErrorState } from '@/components/magpie/ErrorState'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { MagpieQueryCard } from '@/components/magpie/MagpieQueryCard'
import { ChartTooltip } from '@/components/ui/ChartTooltip'
import { EmptyState } from '@/components/ui/Skeleton'
import {
  SESSION_CONVERSATION_LIMIT,
  useSessionConversation,
  useSessionDetails,
} from '@/hooks/useQueries'
import type { SessionEvent } from '@/lib/api'
import { fmtTokens } from '@/lib/format'
import { SessionDetailResponseSchema } from '@/lib/schemas'
import {
  COMPACTION_MIN_DROP_FRACTION,
  COMPACTION_MIN_DROP_TOKENS,
} from '@/lib/session-heuristics'

/**
 * One wedge of the context-window pie — the static system overhead, the
 * conversation messages, the autocompact buffer, or the remaining free space.
 * Carries its own colour so the chart and the legend stay in sync.
 */
interface ContextSlice {
  key: 'system' | 'messages' | 'buffer' | 'free'
  label: string
  tokens: number
  color: string
}

/**
 * Recharts tooltip for the context-breakdown pie. Renders the hovered slice's
 * token count and its share of the whole window, so a hover answers both "how
 * big" and "what fraction" without leaving the chart.
 */
function ContextPieTooltip({
  active,
  payload,
  windowTokens,
}: {
  active?: boolean
  payload?: Array<{ payload?: ContextSlice }>
  windowTokens: number
}): React.ReactElement | null {
  if (!(active && payload) || payload.length === 0) return null
  const slice = payload[0]?.payload
  if (!slice) return null
  const share = windowTokens > 0 ? (slice.tokens / windowTokens) * 100 : 0
  return (
    <ChartTooltip>
      <div className="mb-1 flex items-center gap-2">
        <span
          className="size-2 rounded-sm"
          style={{ background: slice.color }}
          aria-hidden
        />
        <span className="font-mono text-foreground">{slice.label}</span>
      </div>
      <div className="space-y-0.5 font-mono">
        <div className="flex justify-between gap-3">
          <span className="text-muted-foreground">Tokens</span>
          <span className="text-foreground">{fmtTokens(slice.tokens)}</span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="text-muted-foreground">Of window</span>
          <span className="text-foreground">{share.toFixed(1)}%</span>
        </div>
      </div>
    </ChartTooltip>
  )
}

/**
 * Standard Claude context window. Sonnet/Opus 4 default to 200K; the 1M
 * variants (e.g. `claude-opus-4-7[1m]`) get 5× that. We pick which one
 * applies to *this* session via {@link detectContextWindow} below — model
 * id alone is unreliable because dashes drop the bracket suffix, so peak
 * observed usage is the tiebreaker.
 */
const CONTEXT_WINDOW_DEFAULT = 200_000
/**
 * The 1M-token context window used by the `[1m]` model variants — 5× the
 * default. Selected for a session only when {@link detectContextWindow} finds
 * evidence the session ran in this mode.
 */
const CONTEXT_WINDOW_LARGE = 1_000_000

/**
 * Autocompact reserves space at the top of the context window so Claude has
 * room to write its summary before the prior turn is truncated. ~33K is the
 * observed empirical buffer for the 200K window; we keep the same absolute
 * size in 1M mode (the reservation is about summary length, not a fraction).
 */
const AUTOCOMPACT_BUFFER_TOKENS = 33_000

/**
 * Why we settled on a particular context window — surfaced to the operator
 * so they can sanity-check the detection. Ordered roughly from strongest
 * to weakest signal.
 */
export type ContextDetectionReason =
  | 'observed-overflow' // a single turn carried > 200K → must be 1M mode
  | 'observed-autocompact-1m' // saw a big drop near the 1M ceiling
  | 'observed-autocompact-200k' // saw a big drop near the 200K ceiling
  | 'model-1m' // the model id carries a 1m marker
  | 'default' // no evidence — 200K is the safer assumption

/**
 * A detected autocompact event. Only the pre-drop peak is kept, because that
 * peak is what {@link detectContextWindow} compares against the window floors
 * to decide whether the session was running in 200K or 1M mode.
 */
interface AutocompactDrop {
  peakBefore: number
}

/** Peak threshold above which an autocompact event proves 1M-mode (no other window holds that much). */
const LARGE_WINDOW_AUTOCOMPACT_FLOOR = 800_000

/** Peak threshold above which an autocompact event is consistent with the 200K ceiling. */
const SMALL_WINDOW_AUTOCOMPACT_FLOOR = 150_000

/**
 * Detects auto-compact events in a token-total series — a sudden drop
 * from above {@link SMALL_WINDOW_AUTOCOMPACT_FLOOR} to a much lower value
 * with no operator-issued `/clear`. Each return entry marks where the
 * agent's context was rolled up; the card overlays these as vertical
 * markers so the operator can see when compactions happened.
 */
export function findAutocompactDrops(
  series: ReadonlyArray<{ index: number; total: number }>,
): AutocompactDrop[] {
  const drops: AutocompactDrop[] = []
  for (let i = 1; i < series.length; i++) {
    const previousTotal = series[i - 1].total
    const current = series[i].total
    const dropAmount = previousTotal - current
    if (
      dropAmount >= COMPACTION_MIN_DROP_TOKENS &&
      dropAmount >= previousTotal * COMPACTION_MIN_DROP_FRACTION
    ) {
      drops.push({ peakBefore: previousTotal })
    }
  }
  return drops
}

/**
 * Whether any of the session's model ids carry a `1m` marker. Only a weak
 * signal in {@link detectContextWindow} — id strings sometimes drop the
 * bracketed suffix — so observed usage takes precedence over this.
 */
function modelIdSuggests1m(modelIds: readonly string[]): boolean {
  for (const id of modelIds) {
    if (/1m\b|\[1m\]|-1m/iu.test(id)) return true
  }
  return false
}

/**
 * Pick a context window for this session, layering the signals from strongest
 * to weakest:
 *
 *   1. A single turn observed above 200K → conclusively 1M mode.
 *   2. An autocompact-style drop near the 1M ceiling (peak ≥ 800K) → 1M.
 *   3. An autocompact-style drop near the 200K ceiling (150K ≤ peak ≤ 200K) → 200K.
 *   4. Any model id carrying a `1m` marker → 1M.
 *   5. Default to 200K — the conservative choice when peak < 150K and no
 *      compaction has fired.
 *
 * The `reason` returned lets the UI explain its conclusion so the operator
 * can challenge it when something looks wrong.
 */
export function detectContextWindow(opts: {
  modelIds: readonly string[]
  growthSeries: ReadonlyArray<{ index: number; total: number }>
  peakUsedTokens: number
}): { window: number; reason: ContextDetectionReason } {
  if (opts.peakUsedTokens > CONTEXT_WINDOW_DEFAULT) {
    return { window: CONTEXT_WINDOW_LARGE, reason: 'observed-overflow' }
  }

  const drops = findAutocompactDrops(opts.growthSeries)
  let maxAutocompactPeak = 0
  for (const drop of drops) {
    if (drop.peakBefore > maxAutocompactPeak)
      maxAutocompactPeak = drop.peakBefore
  }
  if (maxAutocompactPeak >= LARGE_WINDOW_AUTOCOMPACT_FLOOR) {
    return { window: CONTEXT_WINDOW_LARGE, reason: 'observed-autocompact-1m' }
  }
  if (maxAutocompactPeak >= SMALL_WINDOW_AUTOCOMPACT_FLOOR) {
    return {
      window: CONTEXT_WINDOW_DEFAULT,
      reason: 'observed-autocompact-200k',
    }
  }

  if (modelIdSuggests1m(opts.modelIds)) {
    return { window: CONTEXT_WINDOW_LARGE, reason: 'model-1m' }
  }

  return { window: CONTEXT_WINDOW_DEFAULT, reason: 'default' }
}

/**
 * Human-readable phrase for each {@link ContextDetectionReason}, shown beneath
 * the headline so the operator sees *why* the card chose a 200K vs 1M window
 * and can challenge it.
 */
const DETECTION_REASON_LABEL: Record<ContextDetectionReason, string> = {
  'observed-overflow': 'inferred from peak > 200K',
  'observed-autocompact-1m': 'inferred from autocompact near 1M',
  'observed-autocompact-200k': 'inferred from autocompact near 200K',
  'model-1m': 'inferred from model id',
  default: 'assumed default',
}

/**
 * The fully-derived context-window figures the card renders, produced by
 * {@link computeContextStats}. Bundles the slice sizes, the peak usage, the
 * growth series for the chart, and the detected window size plus the reason
 * for that choice so the UI can both draw and explain itself.
 */
interface ContextStats {
  systemOverheadTokens: number
  peakMessagesTokens: number
  autocompactBufferTokens: number
  freeSpaceTokens: number
  /** Highest single-turn context observed across the session. */
  peakUsedTokens: number
  /** Where the peak landed as a fraction of {@link contextWindowTokens}. */
  peakUsedPct: number
  /** Per-event running context size for the growth chart. */
  growthSeries: Array<{ index: number; total: number }>
  /** Active window size we settled on (200K or 1M) — surfaced in the UI. */
  contextWindowTokens: number
  /** Why we picked that window size — surfaced as a hint below the headline. */
  detectionReason: ContextDetectionReason
}

/**
 * Reconstructs the context-window breakdown for a session from its events:
 * the static system overhead (the cached floor), peak message tokens, the
 * autocompact reservation, and free space — plus the per-turn growth series
 * and the detected window size. Returns `null` for an empty session so the
 * card can render an empty state. This is the single source the whole card
 * renders from.
 */
function computeContextStats(
  events: readonly SessionEvent[],
  sessionModelId: string | null,
): ContextStats | null {
  if (events.length === 0) return null

  // System overhead = the static base (system prompt + tool schemas) that's
  // always loaded. With prompt caching, this is what shows up as
  // `cache_read_input_tokens` on every turn after the first; the minimum
  // non-zero value approximates the floor. Falling back to the first event's
  // input_tokens caught one specific case (no caching) but mis-fired on
  // sessions where the first event was a tiny assistant continuation.
  let systemOverheadTokens = 0
  for (const event of events) {
    const usage = event.message?.usage
    if (!usage) continue
    const cacheRead = usage.cache_read_input_tokens ?? 0
    if (cacheRead === 0) continue
    if (systemOverheadTokens === 0 || cacheRead < systemOverheadTokens) {
      systemOverheadTokens = cacheRead
    }
  }
  // No caching at all — fall back to the smallest non-zero `input_tokens`,
  // which still gives a lower bound on the static load.
  if (systemOverheadTokens === 0) {
    for (const event of events) {
      const input = event.message?.usage?.input_tokens ?? 0
      if (input === 0) continue
      if (systemOverheadTokens === 0 || input < systemOverheadTokens) {
        systemOverheadTokens = input
      }
    }
  }

  // Per-turn context = input + cache_read + cache_create. Track the peak
  // across the session because autocompact resets and we want to surface the
  // worst-case pressure the operator hit. Collect every distinct model id we
  // observe per turn — server-stored model strings sometimes drop the
  // bracketed `[1m]` suffix that's still present on the wire-level value,
  // and either source is fair game for the detector.
  let peakUsedTokens = 0
  const growthSeries: Array<{ index: number; total: number }> = []
  const observedModelIds = new Set<string>()
  if (sessionModelId != null && sessionModelId.length > 0) {
    observedModelIds.add(sessionModelId)
  }
  let index = 0
  for (const event of events) {
    const eventModel = (event.message as { model?: string } | undefined)?.model
    if (typeof eventModel === 'string' && eventModel.length > 0) {
      observedModelIds.add(eventModel)
    }
    const usage = event.message?.usage
    if (!usage) continue
    const total =
      (usage.input_tokens ?? 0) +
      (usage.cache_read_input_tokens ?? 0) +
      (usage.cache_creation_input_tokens ?? 0)
    if (total > peakUsedTokens) peakUsedTokens = total
    growthSeries.push({ index, total })
    index++
  }

  const { window: contextWindowTokens, reason: detectionReason } =
    detectContextWindow({
      modelIds: [...observedModelIds],
      growthSeries,
      peakUsedTokens,
    })
  const peakMessagesTokens = Math.max(0, peakUsedTokens - systemOverheadTokens)
  const freeSpaceTokens = Math.max(
    0,
    contextWindowTokens -
      systemOverheadTokens -
      peakMessagesTokens -
      AUTOCOMPACT_BUFFER_TOKENS,
  )
  const peakUsedPct = (peakUsedTokens / contextWindowTokens) * 100

  return {
    systemOverheadTokens,
    peakMessagesTokens,
    autocompactBufferTokens: AUTOCOMPACT_BUFFER_TOKENS,
    freeSpaceTokens,
    peakUsedTokens,
    peakUsedPct,
    growthSeries,
    contextWindowTokens,
    detectionReason,
  }
}

/** Conversation response shape narrowed to the events the body needs. */
interface ConversationEventsData {
  events: readonly SessionEvent[]
}

/** Body of the loaded card: pie + breakdown legend + growth sparkline. */
function ContextWindowBody({
  data,
  modelId,
}: {
  data: ConversationEventsData
  modelId: string | null
}): React.ReactElement {
  const stats = computeContextStats(data.events, modelId)
  if (!stats) {
    return <EmptyState message="No usage data yet." />
  }

  const isOverThreshold = stats.peakUsedTokens > stats.contextWindowTokens
  const slices: ContextSlice[] = (
    [
      {
        key: 'system',
        label: 'System overhead',
        tokens: stats.systemOverheadTokens,
        color: 'var(--primary)',
      },
      {
        key: 'messages',
        label: 'Messages (peak)',
        tokens: stats.peakMessagesTokens,
        color: 'var(--color-status-green)',
      },
      {
        key: 'buffer',
        label: 'Autocompact buffer',
        tokens: stats.autocompactBufferTokens,
        color: 'var(--color-status-amber)',
      },
      {
        key: 'free',
        label: 'Free space',
        tokens: stats.freeSpaceTokens,
        color: 'var(--muted-foreground)',
      },
    ] satisfies ContextSlice[]
  ).filter((slice) => slice.tokens > 0)

  return (
    <>
      {/* Detection-reason qualifier — sits above the chart in the body
          rather than in the chrome's subtitle slot because the wording
          is dynamic per session (e.g. "observed-autocompact-1m"). */}
      <p className="mb-3 font-mono text-[10px] text-muted-foreground/70">
        peak observed · {DETECTION_REASON_LABEL[stats.detectionReason]}
      </p>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-[180px_1fr]">
        <div className="relative mx-auto h-45 w-45 md:mx-0">
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <PieChart>
              <Pie
                data={slices}
                dataKey="tokens"
                nameKey="label"
                innerRadius={55}
                outerRadius={80}
                paddingAngle={2}
                stroke="var(--card)"
                strokeWidth={2}
                isAnimationActive={false}
              >
                {slices.map((slice) => (
                  <Cell key={slice.key} fill={slice.color} />
                ))}
              </Pie>
              <Tooltip
                content={
                  <ContextPieTooltip windowTokens={stats.contextWindowTokens} />
                }
                cursor={false}
              />
            </PieChart>
          </ResponsiveContainer>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <span
              className={`font-bold font-mono text-2xl tabular-nums leading-none ${
                isOverThreshold ? 'text-status-red' : 'text-foreground'
              }`}
            >
              {Math.round(stats.peakUsedPct)}%
            </span>
            <span className="mt-0.5 font-mono text-[10px] text-muted-foreground uppercase tracking-widest">
              of {fmtTokens(stats.contextWindowTokens)}
            </span>
          </div>
        </div>

        <dl className="flex flex-col justify-center space-y-2 font-mono text-xs">
          <BreakdownRow
            color="bg-primary"
            label="System overhead"
            tokens={stats.systemOverheadTokens}
          />
          <BreakdownRow
            color="bg-status-green"
            label="Messages (peak)"
            tokens={stats.peakMessagesTokens}
          />
          <BreakdownRow
            color="bg-status-amber"
            label="Autocompact buffer"
            tokens={stats.autocompactBufferTokens}
          />
          <BreakdownRow
            color="bg-muted-foreground"
            label="Free space"
            tokens={stats.freeSpaceTokens}
          />
        </dl>
      </div>

      {stats.growthSeries.length > 1 && (
        <div className="mt-4">
          <p className="mb-1 font-mono text-[11px] text-muted-foreground/70 uppercase tracking-wider">
            Context growth
          </p>
          <div className="h-20 w-full">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <AreaChart
                data={stats.growthSeries}
                margin={{ top: 2, right: 2, left: 2, bottom: 2 }}
              >
                <defs>
                  <linearGradient
                    id="context-growth-fill"
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="1"
                  >
                    <stop
                      offset="0%"
                      stopColor="var(--primary)"
                      stopOpacity={0.4}
                    />
                    <stop
                      offset="100%"
                      stopColor="var(--primary)"
                      stopOpacity={0.05}
                    />
                  </linearGradient>
                </defs>
                <XAxis dataKey="index" hide />
                <YAxis hide domain={[0, stats.contextWindowTokens]} />
                <Area
                  type="monotone"
                  dataKey="total"
                  stroke="var(--primary)"
                  strokeWidth={1.5}
                  fill="url(#context-growth-fill)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </>
  )
}

/**
 * Context-window pressure card — mirrors the reference dashboard's
 * "Context Window" hero, scoped to the data we have on hand (per-event
 * `usage` blocks from the conversation fetch). Surfaces the
 * worst-case pressure the session hit so the operator can see when an
 * autocompact was inevitable vs. when it was the agent's own fault.
 *
 * The subtitle text ("peak observed · …detection-reason…") lives in
 * chrome so an operator can read the qualifier on the headline
 * percentage without scrolling into the body. Subtitle is set in the
 * body branch (where stats are known) — chrome carries a default
 * subtitle while loading.
 *
 * Self-fetching — owns both `useSessionConversation` (for the events)
 * and `useSessionDetails` (for the session-level model id used to
 * detect 1M-context variants). Both calls dedupe via TanStack's query
 * cache.
 *
 * Composes the Magpie card system: {@link MagpieCard} owns chrome,
 * {@link MagpieQueryCard} owns lifecycle.
 */
export function ContextWindowCard(
  props: { id: string; sessionId: string } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, sessionId, ...gridProps } = props
  const conversationQuery = useSessionConversation(
    sessionId,
    SESSION_CONVERSATION_LIMIT,
  )
  const { data: detailEnvelope } = useSessionDetails(sessionId)
  const detailParsed = SessionDetailResponseSchema.safeParse(detailEnvelope)
  const modelId = detailParsed.success
    ? (detailParsed.data.session.model ?? null)
    : null

  // Subtitle exists in two states: while loading, show nothing; once
  // data lands, the body branch computes stats and ContextWindowBody
  // shows the detection-reason inline near the chart. Chrome would
  // duplicate the qualifier — leave subtitle undefined here.

  return (
    <MagpieCard
      id={id}
      title="Context window"
      defaultColSpan={2}
      {...gridProps}
    >
      <MagpieQueryCard
        query={conversationQuery}
        errorFallback={(error: Error): React.ReactElement => (
          <ErrorState error={error} label="context window" />
        )}
      >
        {(loaded: ConversationEventsData): React.ReactElement => (
          <ContextWindowBody data={loaded} modelId={modelId} />
        )}
      </MagpieQueryCard>
    </MagpieCard>
  )
}

/**
 * One labelled line in the context breakdown legend (colour swatch + name +
 * token count), so each pie slice has a matching readable figure beside the
 * chart.
 */
function BreakdownRow({
  color,
  label,
  tokens,
}: {
  color: string
  label: string
  tokens: number
}): React.ReactElement {
  return (
    <div className="flex items-center justify-between text-muted-foreground">
      <span className="flex items-center gap-2">
        <span className={`size-2 rounded-sm ${color}`} aria-hidden />
        {label}
      </span>
      <span className="text-foreground">{fmtTokens(tokens)}</span>
    </div>
  )
}
