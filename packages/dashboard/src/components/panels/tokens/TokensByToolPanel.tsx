import type React from 'react'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { PanelError } from '@/components/ui/PanelError'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import { cn } from '@/components/ui/utils'
import { useTokensByTool } from '@/hooks/useQueries'
import type { TokensQuery } from '@/lib/api'
import { fmtTokens, shortenToolName } from '@/lib/format'

/** How many tools the ranked bar list shows — caps the panel height so the longest tail of rarely-used tools doesn't dominate. */
const TOP_TOOLS_COUNT = 12

/** Tokens-page panel ranking per-tool spend — top {@link TOP_TOOLS_COUNT} tools by total tokens. */
export function TokensByToolPanel({
  query,
}: {
  query: TokensQuery
}): React.ReactElement | null {
  const { data, isLoading, isError, error } = useTokensByTool(query)
  if (isLoading) return <SkeletonCard />
  if (isError) return <PanelError error={error} label="by tool" />
  if (!data || data.tools.length === 0) return null

  const tools = data.tools
  const totalInput = tools.reduce(
    (sum, tool) => sum + tool.total_input_tokens,
    0,
  )
  const allZero = totalInput === 0
  const ranked = [...tools]
    .filter((tool) => tool.total_input_tokens > 0)
    .sort(
      (first, second) => second.total_input_tokens - first.total_input_tokens,
    )
    .slice(0, TOP_TOOLS_COUNT)
  const maxValue = ranked[0]?.total_input_tokens ?? 1

  return (
    <Card className="flex flex-col">
      <CardHeader className="mb-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <CardTitle>Top tools by input tokens</CardTitle>
            <p className="mt-0.5 font-mono text-muted-foreground text-xs">
              Which tools inflate prompts most · requires{' '}
              <span className="text-foreground">OTEL_LOG_TOOL_DETAILS=1</span>
            </p>
          </div>
          <div className="text-right">
            <p className="font-bold font-mono text-3xl text-foreground tabular-nums leading-none">
              {fmtTokens(totalInput)}
            </p>
            <p className="mt-0.5 font-mono text-muted-foreground text-xs">
              total input tokens
            </p>
          </div>
        </div>
      </CardHeader>

      {allZero ? (
        <EmptyState
          message="No per-tool token data"
          detail="Set OTEL_LOG_TOOL_DETAILS=1 in Claude Code's env so each tool call emits input_tokens. Without it, only call counts are captured."
        />
      ) : (
        <div className="space-y-1.5">
          {ranked.map((tool, index) => {
            const share =
              totalInput > 0 ? (tool.total_input_tokens / totalInput) * 100 : 0
            const barPct = (tool.total_input_tokens / maxValue) * 100
            const isTop = index === 0
            return (
              <div
                key={tool.tool_name}
                className="rounded-md px-2 py-1 transition-colors hover:bg-muted/40"
              >
                <div className="mb-1 flex items-baseline justify-between gap-3 font-mono text-xs">
                  <span
                    className="min-w-0 truncate text-foreground"
                    title={tool.tool_name}
                  >
                    {shortenToolName(tool.tool_name)}
                  </span>
                  <span className="shrink-0 text-foreground tabular-nums">
                    {fmtTokens(tool.total_input_tokens)}
                    <span className="ml-2 text-muted-foreground">
                      {share.toFixed(1)}%
                    </span>
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className={cn(
                      'h-full rounded-full',
                      isTop ? 'bg-primary' : 'bg-secondary',
                    )}
                    style={{ width: `${barPct.toFixed(1)}%` }}
                  />
                </div>
                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0 font-mono text-muted-foreground text-xs">
                  <span>
                    {tool.call_count.toLocaleString()} call
                    {tool.call_count === 1 ? '' : 's'}
                  </span>
                  {tool.p50_input_tokens != null && (
                    <span>p50 {fmtTokens(tool.p50_input_tokens)}</span>
                  )}
                  {tool.p95_input_tokens != null && (
                    <span>p95 {fmtTokens(tool.p95_input_tokens)}</span>
                  )}
                  {tool.avg_input_tokens != null && (
                    <span>avg {fmtTokens(tool.avg_input_tokens)}</span>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </Card>
  )
}
