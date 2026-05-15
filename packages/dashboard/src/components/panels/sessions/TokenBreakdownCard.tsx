import { useMemo } from 'react'
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts'
import type { Session } from '@helios/core'
import type { SessionEvent } from '@/lib/api'
import { fmtCost, fmtTokens, shortModel } from '@/lib/format'

interface CategorySlice {
  key: 'input' | 'output' | 'cacheWrite' | 'cacheRead'
  label: string
  cost: number
  tokens: number
  color: string
}

function CostPieTooltip({
  active,
  payload,
  totalCost,
}: {
  active?: boolean
  payload?: Array<{ payload?: CategorySlice }>
  totalCost: number
}) {
  if (!(active && payload) || payload.length === 0) return null
  const slice = payload[0]?.payload
  if (!slice) return null
  const share = totalCost > 0 ? (slice.cost / totalCost) * 100 : 0
  return (
    <div className="rounded-md border border-border bg-popover px-2.5 py-2 text-xs shadow-md">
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
    </div>
  )
}

/**
 * Approximate USD-per-million-tokens table for the models the dashboard
 * sees today. Used only as a fallback when {@link Session.cost_usd} is
 * absent — the persisted value is authoritative for the headline number
 * because the API may have surfaced a different effective price than ours.
 */
interface ModelPricing {
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
}

const PRICING_PER_MILLION_TOKENS: Record<string, ModelPricing> = {
  'claude-opus-4-7': {
    input: 15,
    output: 75,
    cacheRead: 1.5,
    cacheWrite: 18.75,
  },
  'claude-sonnet-4-6': {
    input: 3,
    output: 15,
    cacheRead: 0.3,
    cacheWrite: 3.75,
  },
  'claude-haiku-4-5': {
    input: 1,
    output: 5,
    cacheRead: 0.1,
    cacheWrite: 1.25,
  },
}

const DEFAULT_PRICING: ModelPricing = {
  input: 3,
  output: 15,
  cacheRead: 0.3,
  cacheWrite: 3.75,
}

interface ModelTotals {
  model: string
  inputTokens: number
  outputTokens: number
  cacheRead: number
  cacheCreate: number
  estimatedCost: number
}

interface Breakdown {
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheCreateTokens: number
  totalEstimatedCost: number
  byModel: ModelTotals[]
}

function pricingFor(model: string): ModelPricing {
  // Trim datestamp suffixes like '-20251001' so canonical lookups hit.
  const canonical = model.replace(/-\d{8}$/u, '')
  return PRICING_PER_MILLION_TOKENS[canonical] ?? DEFAULT_PRICING
}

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
    const inp = usage.input_tokens ?? 0
    const out = usage.output_tokens ?? 0
    const cr = usage.cache_read_input_tokens ?? 0
    const cc = usage.cache_creation_input_tokens ?? 0
    if (inp + out + cr + cc === 0) continue

    inputTokens += inp
    outputTokens += out
    cacheReadTokens += cr
    cacheCreateTokens += cc

    const model = fallbackModel ?? 'unknown'
    const pricing = pricingFor(model)
    const cost = priceCost(
      { inputTokens: inp, outputTokens: out, cacheRead: cr, cacheCreate: cc },
      pricing,
    )
    totalEstimatedCost += cost

    const existing = byModel.get(model)
    if (existing) {
      existing.inputTokens += inp
      existing.outputTokens += out
      existing.cacheRead += cr
      existing.cacheCreate += cc
      existing.estimatedCost += cost
    } else {
      byModel.set(model, {
        model,
        inputTokens: inp,
        outputTokens: out,
        cacheRead: cr,
        cacheCreate: cc,
        estimatedCost: cost,
      })
    }
  }

  const sortedModels = [...byModel.values()].sort(
    (a, b) => b.estimatedCost - a.estimatedCost,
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

export interface TokenBreakdownCardProps {
  events: readonly SessionEvent[]
  session: Session | undefined
}

/**
 * Cost + token-flow breakdown card. The headline number prefers
 * {@link Session.cost_usd} when persisted (server truth) and falls back to
 * a per-event estimate when not. Category bar shows the proportion of
 * spend across input / output / cache-read / cache-write so the operator
 * can see *why* a session was expensive — most are dominated by cache
 * writes during long-running work.
 */
export function TokenBreakdownCard({
  events,
  session,
}: TokenBreakdownCardProps) {
  const breakdown = useMemo(
    () => aggregateBreakdown(events, session?.model ?? null),
    [events, session?.model],
  )

  if (
    breakdown.inputTokens +
      breakdown.outputTokens +
      breakdown.cacheReadTokens +
      breakdown.cacheCreateTokens ===
    0
  ) {
    return (
      <div
        id="card-token-breakdown"
        className="scroll-mt-4 rounded-xl border border-border bg-card p-5"
      >
        <CardKicker>Token breakdown</CardKicker>
        <p className="mt-2 font-mono text-muted-foreground text-xs">
          No usage data yet.
        </p>
      </div>
    )
  }

  // Per-row pricing breakdown uses the dominant model's rates as the
  // reference for "what did each category cost" so the bar segment widths
  // reflect proportional spend, not raw token counts.
  const referenceModel = session?.model ?? breakdown.byModel[0]?.model ?? null
  const refPricing = referenceModel
    ? pricingFor(referenceModel)
    : DEFAULT_PRICING

  const inputCost = (breakdown.inputTokens * refPricing.input) / 1_000_000
  const outputCost = (breakdown.outputTokens * refPricing.output) / 1_000_000
  const cacheReadCost =
    (breakdown.cacheReadTokens * refPricing.cacheRead) / 1_000_000
  const cacheCreateCost =
    (breakdown.cacheCreateTokens * refPricing.cacheWrite) / 1_000_000
  const totalCost =
    inputCost + outputCost + cacheReadCost + cacheCreateCost || 1

  const headlineCost = session?.cost_usd ?? breakdown.totalEstimatedCost
  const isEstimated = session?.cost_usd == null

  // Filter zero-cost slices so the donut doesn't draw 0px arcs (which
  // recharts renders as tiny visual artefacts at the edges).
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
    <div
      id="card-token-breakdown"
      className="scroll-mt-4 rounded-xl border border-border bg-card p-5"
    >
      <div className="flex items-baseline justify-between">
        <CardKicker>Token breakdown</CardKicker>
        <div className="font-mono text-[10px] text-muted-foreground/70">
          {isEstimated ? 'estimated from usage' : 'recorded by API'}
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-[180px_1fr]">
        <div className="relative mx-auto h-[180px] w-[180px] md:mx-0">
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
            <span className="font-bold font-mono text-2xl text-foreground leading-none tabular-nums">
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
    </div>
  )
}

function CardKicker({ children }: { children: React.ReactNode }) {
  return (
    <span className="font-mono text-[10px] text-muted-foreground uppercase tracking-widest">
      {children}
    </span>
  )
}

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
}) {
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
