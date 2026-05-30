import {
  DEFAULT_MODEL_PRICING,
  lookupModelPricing,
  type ModelPricing,
  type Session,
} from '@helios/core'
import type React from 'react'
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts'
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
import { fmtCost, fmtTokens, shortModel } from '@/lib/format'
import { SessionDetailResponseSchema } from '@/lib/schemas'

/** One donut slice — a single spend category (input/output/cache-write/cache-read) with its cost, token count, and chart colour. */
interface CategorySlice {
  key: 'input' | 'output' | 'cacheWrite' | 'cacheRead'
  label: string
  cost: number
  tokens: number
  color: string
}

/** Recharts hover card for a donut slice — shows the category's cost, its share of the total, and token count so a slice is legible on hover. */
function CostPieTooltip({
  active,
  payload,
  totalCost,
}: {
  active?: boolean
  payload?: Array<{ payload?: CategorySlice }>
  totalCost: number
}): React.ReactElement | null {
  if (!(active && payload) || payload.length === 0) return null
  const slice = payload[0]?.payload
  if (!slice) return null
  const share = totalCost > 0 ? (slice.cost / totalCost) * 100 : 0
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
          <span className="text-muted-foreground">Cost</span>
          <span className="text-foreground">{fmtCost(slice.cost)}</span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="text-muted-foreground">Share</span>
          <span className="text-foreground">{share.toFixed(1)}%</span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="text-muted-foreground">Tokens</span>
          <span className="text-foreground">{fmtTokens(slice.tokens)}</span>
        </div>
      </div>
    </ChartTooltip>
  )
}

/** Per-model token and cost totals — one entry per distinct model seen in the session, used to draw the "By model" list. */
interface ModelTotals {
  model: string
  inputTokens: number
  outputTokens: number
  cacheRead: number
  cacheCreate: number
  estimatedCost: number
}

/** The fully-aggregated token/cost picture for one session — category totals, the cost estimate, and the per-model roll-up the card renders. */
interface Breakdown {
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheCreateTokens: number
  totalEstimatedCost: number
  byModel: ModelTotals[]
}

/** Resolves a model id to its pricing row from the shared core table, falling back to the sonnet-tier estimate so unknown/new model ids still cost something sensible. */
function pricingFor(model: string): ModelPricing {
  // lookupModelPricing canonicalises the id first (strips datestamp + `[1m]`-style
  // instance suffix) so claude-sonnet-4-5-20251022 and claude-sonnet-4-5[1m] both
  // resolve to the same row. Falls back to the sonnet-tier estimate for unknown ids.
  return lookupModelPricing(model) ?? DEFAULT_MODEL_PRICING
}

/** Applies a model's per-million-token rates to a usage bundle and returns the dollar cost — the per-event cost unit the aggregate sums. */
function priceCost(
  usage: {
    inputTokens: number
    outputTokens: number
    cacheRead: number
    cacheCreate: number
  },
  pricing: ModelPricing,
): number {
  return (
    (usage.inputTokens * pricing.input +
      usage.outputTokens * pricing.output +
      usage.cacheRead * pricing.cacheRead +
      usage.cacheCreate * pricing.cacheWrite) /
    1_000_000
  )
}

/**
 * Sums every event's token usage into per-category totals and a per-model
 * roll-up, estimating cost from the model's pricing table. This is the data
 * the card draws over; folding it into one pass keeps the render cheap and
 * lets the by-model list and the headline estimate share a single walk of the
 * event stream.
 *
 * @param fallbackModel - model id used when an event carries no model of its
 *   own (the session-level model is the best guess we have for old events).
 */
function aggregateBreakdown(
  events: readonly SessionEvent[],
  fallbackModel: string | null,
): Breakdown {
  const byModel = new Map<string, ModelTotals>()
  let inputTokens = 0
  let outputTokens = 0
  let cacheReadTokens = 0
  let cacheCreateTokens = 0
  let totalEstimatedCost = 0

  for (const event of events) {
    const usage = event.message?.usage
    if (!usage) continue
    const eventInput = usage.input_tokens ?? 0
    const eventOutput = usage.output_tokens ?? 0
    const eventCacheRead = usage.cache_read_input_tokens ?? 0
    const eventCacheCreate = usage.cache_creation_input_tokens ?? 0
    if (eventInput + eventOutput + eventCacheRead + eventCacheCreate === 0) {
      continue
    }

    inputTokens += eventInput
    outputTokens += eventOutput
    cacheReadTokens += eventCacheRead
    cacheCreateTokens += eventCacheCreate

    const model = fallbackModel ?? 'unknown'
    const pricing = pricingFor(model)
    const cost = priceCost(
      {
        inputTokens: eventInput,
        outputTokens: eventOutput,
        cacheRead: eventCacheRead,
        cacheCreate: eventCacheCreate,
      },
      pricing,
    )
    totalEstimatedCost += cost

    const existing = byModel.get(model)
    if (existing) {
      existing.inputTokens += eventInput
      existing.outputTokens += eventOutput
      existing.cacheRead += eventCacheRead
      existing.cacheCreate += eventCacheCreate
      existing.estimatedCost += cost
    } else {
      byModel.set(model, {
        model,
        inputTokens: eventInput,
        outputTokens: eventOutput,
        cacheRead: eventCacheRead,
        cacheCreate: eventCacheCreate,
        estimatedCost: cost,
      })
    }
  }

  const sortedModels = [...byModel.values()].sort(
    (first, second) => second.estimatedCost - first.estimatedCost,
  )

  return {
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheCreateTokens,
    totalEstimatedCost,
    byModel: sortedModels,
  }
}

/** One labelled legend row beside the donut — colour swatch, category name, and its cost/token totals — so the chart's slices are readable as numbers, not just arcs. */
function CategoryRow({
  color,
  label,
  tokens,
  cost,
}: {
  color: string
  label: string
  tokens: number
  cost: number
}): React.ReactElement {
  return (
    <div className="flex items-center justify-between text-muted-foreground">
      <span className="flex items-center gap-2">
        <span className={`size-2 rounded-sm ${color}`} aria-hidden />
        {label}
      </span>
      <span className="text-foreground">
        {fmtCost(cost)}{' '}
        <span className="text-muted-foreground/70">
          · {fmtTokens(tokens)} tok
        </span>
      </span>
    </div>
  )
}

/** Conversation response shape narrowed to the events the body needs. */
interface ConversationEventsData {
  events: readonly SessionEvent[]
}

/** Body of the loaded card: donut + per-category legend + per-model list. */
function TokenBreakdownBody({
  data,
  session,
}: {
  data: ConversationEventsData
  session: Session | undefined
}): React.ReactElement {
  const breakdown = aggregateBreakdown(data.events, session?.model ?? null)
  const grandTotal =
    breakdown.inputTokens +
    breakdown.outputTokens +
    breakdown.cacheReadTokens +
    breakdown.cacheCreateTokens
  if (grandTotal === 0) {
    return <EmptyState message="No usage data yet." />
  }

  const referenceModel = session?.model ?? breakdown.byModel[0]?.model ?? null
  const refPricing = referenceModel
    ? pricingFor(referenceModel)
    : DEFAULT_MODEL_PRICING

  const inputCost = (breakdown.inputTokens * refPricing.input) / 1_000_000
  const outputCost = (breakdown.outputTokens * refPricing.output) / 1_000_000
  const cacheReadCost =
    (breakdown.cacheReadTokens * refPricing.cacheRead) / 1_000_000
  const cacheCreateCost =
    (breakdown.cacheCreateTokens * refPricing.cacheWrite) / 1_000_000
  const totalCost =
    inputCost + outputCost + cacheReadCost + cacheCreateCost || 1

  const headlineCost = session?.cost_usd ?? breakdown.totalEstimatedCost

  const slices: CategorySlice[] = (
    [
      {
        key: 'input',
        label: 'Input',
        cost: inputCost,
        tokens: breakdown.inputTokens,
        color: 'var(--primary)',
      },
      {
        key: 'output',
        label: 'Output',
        cost: outputCost,
        tokens: breakdown.outputTokens,
        color: 'var(--color-status-green)',
      },
      {
        key: 'cacheWrite',
        label: 'Cache write',
        cost: cacheCreateCost,
        tokens: breakdown.cacheCreateTokens,
        color: 'var(--color-status-amber)',
      },
      {
        key: 'cacheRead',
        label: 'Cache read',
        cost: cacheReadCost,
        tokens: breakdown.cacheReadTokens,
        color: 'var(--color-status-red)',
      },
    ] satisfies CategorySlice[]
  ).filter((slice) => slice.cost > 0)

  return (
    <>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-[180px_1fr]">
        <div className="relative mx-auto h-45 w-45 md:mx-0">
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <PieChart>
              <Pie
                data={slices}
                dataKey="cost"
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
                content={<CostPieTooltip totalCost={totalCost} />}
                cursor={false}
              />
            </PieChart>
          </ResponsiveContainer>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <span className="font-bold font-mono text-2xl text-foreground tabular-nums leading-none">
              {fmtCost(headlineCost)}
            </span>
            <span className="mt-0.5 font-mono text-[10px] text-muted-foreground uppercase tracking-widest">
              total
            </span>
          </div>
        </div>
        <dl className="flex flex-col justify-center space-y-2 font-mono text-xs">
          <CategoryRow
            color="bg-primary"
            label="Input"
            tokens={breakdown.inputTokens}
            cost={inputCost}
          />
          <CategoryRow
            color="bg-status-green"
            label="Output"
            tokens={breakdown.outputTokens}
            cost={outputCost}
          />
          <CategoryRow
            color="bg-status-amber"
            label="Cache write"
            tokens={breakdown.cacheCreateTokens}
            cost={cacheCreateCost}
          />
          <CategoryRow
            color="bg-status-red"
            label="Cache read"
            tokens={breakdown.cacheReadTokens}
            cost={cacheReadCost}
          />
        </dl>
      </div>
      {breakdown.byModel.length > 0 && (
        <div className="mt-5 border-border border-t pt-4">
          <p className="mb-2 font-mono text-[10px] text-muted-foreground uppercase tracking-widest">
            By model
          </p>
          <dl className="space-y-1.5 font-mono text-xs">
            {breakdown.byModel.map((row) => {
              const totalTokens =
                row.inputTokens +
                row.outputTokens +
                row.cacheRead +
                row.cacheCreate
              return (
                <div
                  key={row.model}
                  className="flex items-center justify-between gap-3"
                >
                  <span className="truncate text-muted-foreground">
                    {shortModel(row.model)}
                  </span>
                  <span className="shrink-0 text-foreground">
                    {fmtCost(row.estimatedCost)}{' '}
                    <span className="text-muted-foreground/70">
                      ({fmtTokens(totalTokens)} tok)
                    </span>
                  </span>
                </div>
              )
            })}
          </dl>
        </div>
      )}
    </>
  )
}

/**
 * Cost + token-flow breakdown card. The headline number prefers
 * {@link Session.cost_usd} when persisted (server truth) and falls back to
 * a per-event estimate when not. Category bar shows the proportion of
 * spend across input / output / cache-read / cache-write so the operator
 * can see *why* a session was expensive — most are dominated by cache
 * writes during long-running work.
 *
 * Self-fetching — owns both `useSessionConversation` (for the events)
 * and `useSessionDetails` (for the session-level model + persisted
 * cost). Both calls dedupe via TanStack's query cache.
 *
 * The subtitle text ("estimated from usage" vs. "recorded by API")
 * lives in chrome so the qualifier on the headline cost number is
 * visible without scrolling into the body.
 *
 * Composes the Magpie card system: {@link MagpieCard} owns chrome,
 * {@link MagpieQueryCard} owns lifecycle.
 */
export function TokenBreakdownCard(
  props: { id: string; sessionId: string } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, sessionId, ...gridProps } = props
  const conversationQuery = useSessionConversation(
    sessionId,
    SESSION_CONVERSATION_LIMIT,
  )
  const { data: detailEnvelope } = useSessionDetails(sessionId)
  const detailParsed = SessionDetailResponseSchema.safeParse(detailEnvelope)
  const session = detailParsed.success ? detailParsed.data.session : undefined

  const subtitle =
    session?.cost_usd == null ? 'estimated from usage' : 'recorded by API'

  return (
    <MagpieCard
      id={id}
      title="Token breakdown"
      subtitle={subtitle}
      defaultColSpan={2}
      defaultRowSpan={2}
      {...gridProps}
    >
      <MagpieQueryCard query={conversationQuery} errorLabel="token breakdown">
        {(loaded: ConversationEventsData): React.ReactElement => (
          <TokenBreakdownBody data={loaded} session={session} />
        )}
      </MagpieQueryCard>
    </MagpieCard>
  )
}
