import type React from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { MagpieQueryCard } from '@/components/magpie/MagpieQueryCard'
import { ChartTooltip } from '@/components/ui/ChartTooltip'
import { EmptyState } from '@/components/ui/Skeleton'
import { mergeClassNames } from '@/components/ui/utils'
import { useTokensPromptDistribution } from '@/hooks/useQueries'
import type { TokensPromptDistributionResponse } from '@/lib/api'
import { fmtTokens } from '@/lib/format'
import { promptSizeTone } from '@/lib/tone'
import { useTokensQuery } from './useTokensQuery'

/**
 * One histogram bin from the prompt-distribution response. Picked off the
 * response schema so any drift surfaces at compile time.
 */
type HistogramRow = TokensPromptDistributionResponse['histogram'][number]

/**
 * A histogram bucket reshaped for the bar chart: the formatted axis `label`,
 * the raw `low`/`high` edges kept for the small/large-share rollups, and flags for
 * whether the p50/p95 markers fall in this bucket (used to recolor the bar).
 */
interface ChartBucket {
  label: string
  count: number
  low: number
  high: number
  contains_p50: boolean
  contains_p95: boolean
}

/**
 * Builds the X-axis label for a histogram bucket. A negative `upperEdge` is the
 * open-ended top bucket, rendered as `N+` rather than a closed range.
 */
function fmtBin(lowerEdge: number, upperEdge: number): string {
  if (upperEdge < 0) return `${fmtTokens(lowerEdge)}+`
  return `${fmtTokens(lowerEdge)}–${fmtTokens(upperEdge)}`
}

/**
 * Tests whether a percentile value lands in a histogram bucket so the bar can
 * be highlighted. A negative `bucket_hi` marks the open-ended top bucket, which
 * matches anything at or above its lower edge.
 */
function bucketContains(value: number | null, row: HistogramRow): boolean {
  if (value == null) return false
  if (row.bucket_hi < 0) return value >= row.bucket_lo
  return value >= row.bucket_lo && value < row.bucket_hi
}

/**
 * Small summary stat above the histogram (p50 / p95 / max). Renders a single
 * token value with an optional tone color and sublabel; falls back to an em
 * dash when the percentile is unavailable.
 */
function StatTile({
  label,
  value,
  tone,
  sublabel,
}: {
  label: string
  value: number | null | undefined
  tone?: string
  sublabel?: string
}): React.ReactElement {
  return (
    <div className="rounded-card border border-border bg-muted/30 px-3 py-2">
      <span className="kicker">{label}</span>
      <p
        className={mergeClassNames(
          'mt-0.5 font-bold font-mono text-lg tabular-nums leading-none',
          tone ?? 'text-foreground',
        )}
      >
        {value != null ? fmtTokens(value) : '—'}
      </p>
      {sublabel && (
        <p className="mt-0.5 font-mono text-muted-foreground text-xs">
          {sublabel}
        </p>
      )}
    </div>
  )
}

/**
 * Hover card for a histogram bar — shows the bucket's token range, prompt
 * count, and whether the p50/p95 percentile falls inside it, so the operator
 * can locate where the "typical" and "watch" prompts land on the distribution.
 */
function CustomTooltip({
  active,
  payload,
}: {
  active?: boolean
  payload?: Array<{ payload?: ChartBucket }>
}): React.ReactElement | null {
  if (!(active && payload) || payload.length === 0) return null
  const bucket = payload[0]?.payload
  if (!bucket) return null
  return (
    <ChartTooltip>
      <p className="mb-1 font-mono text-muted-foreground text-xs">
        {bucket.label} tokens
      </p>
      <p className="font-mono text-foreground">
        {bucket.count.toLocaleString()} prompt
        {bucket.count === 1 ? '' : 's'}
      </p>
      {(bucket.contains_p50 || bucket.contains_p95) && (
        <div className="mt-1 flex gap-2 font-mono text-xs">
          {bucket.contains_p50 && (
            <span className="text-status-green">contains p50</span>
          )}
          {bucket.contains_p95 && (
            <span className="text-status-amber">contains p95</span>
          )}
        </div>
      )}
    </ChartTooltip>
  )
}

/** Headline p95-tokens block rendered in actions slot. */
function PromptP95Actions({ p95 }: { p95: number | null }): React.ReactElement {
  return (
    <div className="text-right">
      <p className={mergeClassNames('text-display', promptSizeTone(p95))}>
        {p95 != null ? fmtTokens(p95) : '—'}
      </p>
      <p className="mt-0.5 font-mono text-muted-foreground text-xs">
        p95 tokens
      </p>
    </div>
  )
}

/** Body of the loaded card: percentile tiles, histogram chart, legend, share footer. */
function PromptDistributionBody({
  data,
}: {
  data: TokensPromptDistributionResponse
}): React.ReactElement {
  const histogram = data.histogram
  const chartData: ChartBucket[] = histogram.map((row) => ({
    label: fmtBin(row.bucket_lo, row.bucket_hi),
    count: row.count,
    low: row.bucket_lo,
    high: row.bucket_hi,
    contains_p50: bucketContains(data.p50, row),
    contains_p95: bucketContains(data.p95, row),
  }))
  const maxCount = chartData.reduce(
    (max, bucket) => Math.max(max, bucket.count),
    0,
  )
  const totalCount = chartData.reduce((sum, bucket) => sum + bucket.count, 0)
  const smallBucketCount = chartData
    .filter((bucket) => bucket.high >= 0 && bucket.high <= 1000)
    .reduce((sum, bucket) => sum + bucket.count, 0)
  const smallShare =
    totalCount > 0 ? (smallBucketCount / totalCount) * 100 : null
  const largeBucketCount = chartData
    .filter((bucket) => bucket.low >= 10_000 || bucket.high < 0)
    .reduce((sum, bucket) => sum + bucket.count, 0)
  const largeShare =
    totalCount > 0 ? (largeBucketCount / totalCount) * 100 : null

  return (
    <>
      <div className="mb-3 grid grid-cols-3 gap-2">
        <StatTile
          label="p50"
          value={data.p50 ?? null}
          tone={promptSizeTone(data.p50 ?? null)}
          sublabel="typical"
        />
        <StatTile
          label="p95"
          value={data.p95 ?? null}
          tone={promptSizeTone(data.p95 ?? null)}
          sublabel="watch"
        />
        <StatTile
          label="max"
          value={data.max ?? null}
          tone={promptSizeTone(data.max ?? null)}
          sublabel="worst case"
        />
      </div>

      {data.count === 0 ? (
        <EmptyState
          message="No prompt-level data"
          detail="Set OTEL_LOG_TOOL_DETAILS=1 in Claude Code's env so user_prompt events emit prompt_length."
        />
      ) : (
        <>
          <div className="h-48 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={chartData}
                margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
              >
                <defs>
                  <linearGradient
                    id="prompt-dist-bar"
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="1"
                  >
                    <stop
                      offset="0%"
                      stopColor="var(--secondary)"
                      stopOpacity={0.85}
                    />
                    <stop
                      offset="100%"
                      stopColor="var(--secondary)"
                      stopOpacity={0.2}
                    />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke="var(--border)"
                  strokeOpacity={0.5}
                />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 9, fill: 'var(--muted-foreground)' }}
                  axisLine={false}
                  tickLine={false}
                  interval={0}
                  angle={-25}
                  textAnchor="end"
                  height={42}
                />
                <YAxis
                  tick={{ fontSize: 10, fill: 'var(--muted-foreground)' }}
                  axisLine={false}
                  tickLine={false}
                  width={40}
                  scale="log"
                  domain={[0.5, maxCount > 0 ? 'auto' : 10]}
                  allowDataOverflow
                  tickFormatter={(value: number | string): string =>
                    Number(value).toLocaleString()
                  }
                />
                <Tooltip
                  cursor={{ fill: 'var(--muted)', opacity: 0.3 }}
                  content={<CustomTooltip />}
                />
                <Bar
                  dataKey="count"
                  fill="url(#prompt-dist-bar)"
                  stroke="var(--secondary)"
                  strokeWidth={0.5}
                  radius={[2, 2, 0, 0]}
                  isAnimationActive={false}
                  minPointSize={3}
                >
                  {chartData.map((bucket) => {
                    let fill = 'url(#prompt-dist-bar)'
                    if (bucket.contains_p95) fill = 'var(--color-status-amber)'
                    else if (bucket.contains_p50)
                      fill = 'var(--color-status-green)'
                    return (
                      <Cell
                        key={`${bucket.low}-${bucket.high}`}
                        fill={fill}
                        fillOpacity={
                          bucket.contains_p95 || bucket.contains_p50
                            ? 0.7
                            : 0.85
                        }
                      />
                    )
                  })}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs">
            <div className="flex items-center gap-1.5">
              <span className="size-2 rounded-sm bg-status-green" aria-hidden />
              <span className="text-muted-foreground">contains p50</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="size-2 rounded-sm bg-status-amber" aria-hidden />
              <span className="text-muted-foreground">contains p95</span>
            </div>
            <span className="ml-auto text-muted-foreground">log scale</span>
          </div>
          {(smallShare != null || largeShare != null) && (
            <div className="mt-3 space-y-1 border-border border-t pt-3 font-mono text-xs">
              {smallShare != null && (
                <div className="flex items-baseline justify-between">
                  <span className="text-muted-foreground uppercase tracking-wider">
                    Under 1k tokens
                  </span>
                  <span className="text-foreground tabular-nums">
                    {smallShare.toFixed(1)}%
                    <span className="ml-2 text-muted-foreground">
                      {smallBucketCount.toLocaleString()} prompts
                    </span>
                  </span>
                </div>
              )}
              {largeShare != null && largeBucketCount > 0 && (
                <div className="flex items-baseline justify-between">
                  <span className="text-muted-foreground uppercase tracking-wider">
                    Over 10k tokens
                  </span>
                  <span
                    className={mergeClassNames(
                      'tabular-nums',
                      largeShare >= 5 ? 'text-status-red' : 'text-status-amber',
                    )}
                  >
                    {largeShare.toFixed(1)}%
                    <span className="ml-2 text-muted-foreground">
                      {largeBucketCount.toLocaleString()} prompts
                    </span>
                  </span>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </>
  )
}

/**
 * Tokens-page panel histogramming prompt-size distribution. Surfaces
 * "are most prompts small/large" without staring at the timeline.
 * Composes the Magpie card system: {@link MagpieCard} owns chrome,
 * {@link MagpieQueryCard} owns lifecycle.
 */
export function PromptDistributionChart(
  props: { id: string } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, ...gridProps } = props
  // Active window comes from page context (the page owns the range/window
  // controls), not a prop — the uniform card-library signature (#338).
  const tokensQuery = useTokensQuery()
  const query = useTokensPromptDistribution(tokensQuery)
  const { data } = query

  const sampleCount = data?.count ?? 0
  const subtitle = data
    ? `Per-prompt input_tokens · ${sampleCount.toLocaleString()} sample${sampleCount === 1 ? '' : 's'}${data.low_sample ? ' · low sample' : ''}`
    : undefined
  const actions =
    data !== undefined ? <PromptP95Actions p95={data.p95 ?? null} /> : null

  return (
    <MagpieCard
      id={id}
      title="Prompt size distribution"
      subtitle={subtitle}
      actions={actions}
      defaultColSpan={12}
      defaultRowSpan={4}
      {...gridProps}
    >
      <MagpieQueryCard query={query} errorLabel="prompt distribution">
        {(loaded: TokensPromptDistributionResponse): React.ReactElement => (
          <PromptDistributionBody data={loaded} />
        )}
      </MagpieQueryCard>
    </MagpieCard>
  )
}
