import { useState } from 'react'
import {
  Bar,
  BarChart,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip as ReTooltip,
  XAxis,
} from 'recharts'
import { Badge } from '@/components/ui/Badge'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import {
  useAgentFanout,
  useCacheEfficiency,
  useCacheRegression,
  useCompactionCliff,
  useCostByOutcome,
  useEditDecisions,
  useEditMisses,
  useHookActivity,
  usePressure,
  useProductivity,
  useSessionOutcomes,
  useSessionsByProject,
  useToolLatency,
  useToolSequences,
} from '@/hooks/useQueries'

type Range = 'today' | '7d' | '30d'

function RangeTabs({
  range,
  setRange,
}: {
  range: Range
  setRange: (r: Range) => void
}) {
  return (
    <div className="flex gap-1">
      {(['today', '7d', '30d'] as Range[]).map((r) => (
        <button
          type="button"
          key={r}
          onClick={() => setRange(r)}
          className={`rounded px-2 py-1 font-mono text-xs transition-colors ${range === r ? 'bg-accent/20 text-accent' : 'text-text-subtle hover:text-text-dim'}`}
        >
          {r}
        </button>
      ))}
    </div>
  )
}

export function CacheEfficiencyCard() {
  const [range, setRange] = useState<Range>('7d')
  const { data, isLoading } = useCacheEfficiency(range)
  const { data: regData } = useCacheRegression()
  if (isLoading) return <SkeletonCard />
  const pct = data ? Math.round(data.hit_rate * 100) : 0
  const regColorMap: Record<string, string> = {
    alert: 'text-status-red',
    warn: 'text-status-amber',
  }
  const regColor = regColorMap[regData?.severity ?? ''] ?? 'text-status-green'
  const regLabel =
    regData && regData.severity !== 'ok'
      ? `▼ ${Math.abs(regData.delta_pct).toFixed(1)}pp${regData.regression_start_date ? ` since ${regData.regression_start_date}` : ''}`
      : null
  return (
    <Card className="h-full">
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle>Cache Efficiency</CardTitle>
          <RangeTabs range={range} setRange={setRange} />
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          {data?.low_sample && <Badge color="amber">low sample</Badge>}
          {regData && !regData.low_sample && (
            <span className={`font-mono text-xs ${regColor}`}>
              {regLabel ?? '✓ stable'}
            </span>
          )}
        </div>
      </CardHeader>
      <div className="font-bold font-mono text-5xl text-text">
        {pct}
        <span className="text-text-dim text-xl">%</span>
      </div>
      <p className="mt-1 text-text-subtle text-xs">target: 70%+</p>
      {data && data.daily.length > 0 && (
        <ResponsiveContainer width="100%" height={60} className="mt-3">
          <LineChart data={data.daily}>
            <Line
              dataKey="hit_rate"
              stroke="#4d7cff"
              dot={false}
              strokeWidth={2}
            />
          </LineChart>
        </ResponsiveContainer>
      )}
    </Card>
  )
}

export function SessionOutcomesCard() {
  const [range, setRange] = useState<Range>('7d')
  const { data, isLoading } = useSessionOutcomes(range)
  if (isLoading) return <SkeletonCard />
  return (
    <Card className="h-full">
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle>Session Outcomes</CardTitle>
          <RangeTabs range={range} setRange={setRange} />
        </div>
      </CardHeader>
      {!data || data.daily.length === 0 ? (
        <EmptyState
          message="No sessions"
          detail="Run Claude Code to see outcomes."
        />
      ) : (
        <ResponsiveContainer width="100%" height={140}>
          <BarChart data={data.daily} barSize={10}>
            <XAxis
              dataKey="date"
              tick={{ fontSize: 10, fill: '#5a5a70' }}
              axisLine={false}
              tickLine={false}
            />
            <ReTooltip
              contentStyle={{
                background: '#12121a',
                border: '1px solid #2a2a3d',
                borderRadius: 8,
                fontSize: 11,
              }}
            />
            <Bar dataKey="ok" stackId="a" fill="#10b981" />
            <Bar dataKey="unfinished" stackId="a" fill="#8888a0" />
            <Bar dataKey="truncated" stackId="a" fill="#f97316" />
            <Bar dataKey="rate_limited" stackId="a" fill="#f59e0b" />
            <Bar dataKey="errored" stackId="a" fill="#ef4444" />
          </BarChart>
        </ResponsiveContainer>
      )}
    </Card>
  )
}

export function ToolLatencyCard() {
  const [range, setRange] = useState<Range>('7d')
  const { data, isLoading } = useToolLatency(range)
  if (isLoading) return <SkeletonCard />
  const tools = data?.tools ?? []
  return (
    <Card className="h-full">
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle>Tool Latency</CardTitle>
          <RangeTabs range={range} setRange={setRange} />
        </div>
      </CardHeader>
      {tools.length === 0 ? (
        <EmptyState message="No tool call data yet" />
      ) : (
        <div className="max-h-56 overflow-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-border border-b text-text-subtle">
                <th className="pb-2 text-left font-mono">Tool</th>
                <th className="pb-2 text-right font-mono">p50</th>
                <th className="pb-2 text-right font-mono">p95</th>
                <th className="pb-2 text-right font-mono">max</th>
                <th className="pb-2 text-right font-mono">err%</th>
                <th className="pb-2 text-right font-mono">N</th>
              </tr>
            </thead>
            <tbody>
              {tools.map((t) => {
                const p95Val = t.p95_ms ?? 0
                let p95Color = 'text-text'
                if (p95Val >= 10000) p95Color = 'text-status-red'
                else if (p95Val < 500) p95Color = 'text-status-green'
                return (
                  <tr
                    key={t.tool_name}
                    className="border-border/50 border-b hover:bg-surface-2/50"
                  >
                    <td className="py-1.5 pr-4 font-mono text-text-dim">
                      {t.tool_name}
                    </td>
                    <td className="text-right font-mono text-text">
                      {t.p50_ms != null ? `${t.p50_ms}ms` : '—'}
                    </td>
                    <td className={`text-right font-mono ${p95Color}`}>
                      {t.p95_ms != null ? `${t.p95_ms}ms` : '—'}
                    </td>
                    <td className="text-right font-mono text-text-dim">
                      {t.max_ms != null ? `${t.max_ms}ms` : '—'}
                    </td>
                    <td className="text-right font-mono text-text-dim">
                      {Math.round(t.error_rate * 100)}%
                    </td>
                    <td className="text-right font-mono text-text-subtle">
                      {t.call_count}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  )
}

export function HookActivityCard() {
  const [range, setRange] = useState<Range>('7d')
  const { data, isLoading } = useHookActivity(range)
  if (isLoading) return <SkeletonCard />
  const d = data as
    | {
        totalFires: number
        daily: Array<{ hook_name: string; date: string; fires: number }>
      }
    | undefined
  if (!d || d.totalFires === 0)
    return (
      <Card className="h-full">
        <CardHeader>
          <CardTitle>Hook Activity</CardTitle>
        </CardHeader>
        <EmptyState
          message="No hook data"
          detail="Enable OTEL to see hook execution data."
        />
      </Card>
    )
  return (
    <Card className="h-full">
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle>Hook Activity</CardTitle>
          <RangeTabs range={range} setRange={setRange} />
        </div>
      </CardHeader>
      <p className="mb-3 font-bold font-mono text-2xl text-text">
        {d.totalFires} <span className="text-sm text-text-dim">fires</span>
      </p>
      <div className="space-y-1 text-xs">
        {Object.entries(
          d.daily.reduce((acc: Record<string, number>, r) => {
            acc[r.hook_name] = (acc[r.hook_name] ?? 0) + r.fires
            return acc
          }, {}),
        ).map(([name, fires]) => (
          <div key={name} className="flex justify-between text-text-dim">
            <span className="truncate font-mono">{name}</span>
            <span className="ml-4 font-mono text-text">{fires}</span>
          </div>
        ))}
      </div>
    </Card>
  )
}

export function ProjectBreakdownCard() {
  const [range, setRange] = useState<Range>('7d')
  const { data, isLoading } = useSessionsByProject(range)
  if (isLoading) return <SkeletonCard />
  const projects = (data?.projects ?? []) as Array<{
    cwd: string
    session_count: number
    effective_tokens: number
  }>
  const totalTokens = projects.reduce(
    (a, p) => a + (p.effective_tokens ?? 0),
    0,
  )
  return (
    <Card className="h-full">
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle>Projects</CardTitle>
          <RangeTabs range={range} setRange={setRange} />
        </div>
      </CardHeader>
      {projects.length === 0 ? (
        <EmptyState message="No sessions" />
      ) : (
        <div className="space-y-2">
          {projects.map((p) => {
            const name = p.cwd.replace(/^\/(?:home|Users)\/[^/]+/, '~')
            const pct =
              totalTokens > 0
                ? Math.round((p.effective_tokens / totalTokens) * 100)
                : 0
            return (
              <div key={p.cwd} className="flex items-center gap-2">
                <span
                  className="flex-1 truncate font-mono text-text-dim text-xs"
                  title={p.cwd}
                >
                  {name}
                </span>
                <span className="font-mono text-text-subtle text-xs">
                  {p.session_count}s
                </span>
                <div className="h-1.5 w-16 overflow-hidden rounded-full bg-surface-2">
                  <div
                    className="h-full rounded-full bg-accent"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <span className="w-7 text-right font-mono text-text-subtle text-xs">
                  {pct}%
                </span>
              </div>
            )
          })}
        </div>
      )}
    </Card>
  )
}

export function AgentFanoutCard() {
  const [range, setRange] = useState<Range>('7d')
  const { data, isLoading } = useAgentFanout(range)
  if (isLoading) return <SkeletonCard />
  const sessions =
    (
      data as
        | {
            sessions: Array<{
              session_id: string
              title: string | null
              agent_calls: number
            }>
          }
        | undefined
    )?.sessions ?? []
  return (
    <Card className="h-full">
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle>Agent Fanout</CardTitle>
          <RangeTabs range={range} setRange={setRange} />
        </div>
      </CardHeader>
      {sessions.length === 0 ? (
        <EmptyState message="No Agent tool calls" />
      ) : (
        <div className="space-y-2">
          {sessions.map((s) => (
            <div
              key={s.session_id}
              className="flex items-center justify-between gap-2"
            >
              <span className="flex-1 truncate font-mono text-text-dim text-xs">
                {s.title ?? (
                  <span className="text-text-subtle">
                    session:{s.session_id.slice(0, 8)}
                  </span>
                )}
              </span>
              <span className="shrink-0 font-mono text-accent text-xs">
                {s.agent_calls} calls
              </span>
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}

export function EditAcceptanceCard() {
  const [range, setRange] = useState<Range>('7d')
  const { data, isLoading } = useEditDecisions(range)
  const { data: missData } = useEditMisses(range)
  if (isLoading) return <SkeletonCard />
  const d = data as
    | {
        total: number
        accepted: number
        accept_rate: number | null
        low_sample: boolean
        by_tool: Array<{ tool_name: string; decision: string; count: number }>
      }
    | undefined
  const pct = d?.accept_rate != null ? Math.round(d.accept_rate * 100) : null
  const failRatePct =
    missData?.failure_rate != null ? missData.failure_rate * 100 : null
  let missColor = 'text-text-subtle'
  if (failRatePct != null && failRatePct > 5) missColor = 'text-status-red'
  else if (failRatePct != null && failRatePct > 1)
    missColor = 'text-status-amber'

  const editBody =
    pct == null ? (
      <EmptyState
        message="No edit decisions yet"
        detail="Enable OTEL to see acceptance data."
      />
    ) : (
      <div>
        <p className="font-bold font-mono text-5xl text-text">
          {pct}
          <span className="text-text-dim text-xl">%</span>
        </p>
        <p className="mt-1 text-text-subtle text-xs">
          accepted ({d?.accepted}/{d?.total})
        </p>
        {missData && !missData.low_sample && failRatePct != null && (
          <p className={`mt-2 font-mono text-xs ${missColor}`}>
            failures: {failRatePct.toFixed(1)}% ({missData.failure_count} /{' '}
            {missData.total_edits})
          </p>
        )}
      </div>
    )
  const editContent = d?.low_sample ? (
    <EmptyState
      message="Low sample"
      detail="Need at least 10 tool_decision events."
    />
  ) : (
    editBody
  )
  return (
    <Card className="h-full">
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle>Edit Acceptance</CardTitle>
          <RangeTabs range={range} setRange={setRange} />
        </div>
      </CardHeader>
      {editContent}
    </Card>
  )
}

export function ProductivityCard() {
  const [range, setRange] = useState<Range>('7d')
  const { data, isLoading } = useProductivity(range)
  if (isLoading) return <SkeletonCard />
  const d = data as
    | {
        totals: Record<string, number>
        daily: Array<{ date: string; metric_name: string; total: number }>
      }
    | undefined
  const commits = d?.totals['claude_code.commit.count'] ?? 0
  const prs = d?.totals['claude_code.pull_request.count'] ?? 0
  const lines = d?.totals['claude_code.lines_of_code.count'] ?? 0
  const allZero = commits === 0 && prs === 0 && lines === 0
  if (allZero)
    return (
      <Card className="h-full">
        <CardHeader>
          <CardTitle>Productivity</CardTitle>
        </CardHeader>
        <EmptyState
          message="No productivity data"
          detail="Enable OTEL to track commits and PRs."
        />
      </Card>
    )
  return (
    <Card className="h-full">
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle>Productivity</CardTitle>
          <RangeTabs range={range} setRange={setRange} />
        </div>
      </CardHeader>
      <div className="grid grid-cols-3 gap-3">
        {[
          ['Commits', commits, 'text-status-green'],
          ['PRs', prs, 'text-accent'],
          ['Lines', lines, 'text-accent-purple'],
        ].map(([l, v, c]) => (
          <div key={l as string} className="flex flex-col">
            <span className="kicker">{l}</span>
            <span className={`font-bold font-mono text-2xl ${c}`}>{v}</span>
          </div>
        ))}
      </div>
    </Card>
  )
}

export function PressurePanel() {
  const { data, isLoading } = usePressure()
  const { data: cliffData } = useCompactionCliff('7d')
  if (isLoading) return <SkeletonCard />
  const d = data as
    | {
        retry_exhaustion_count: number
        retry_threshold: number
        compaction_count: number
        recent_api_errors: Array<{
          event_name: string
          error_message: string
          timestamp: string
          attempt_count: number
        }>
      }
    | undefined
  const cliffSessions = cliffData?.sessions ?? []
  return (
    <Card>
      <CardHeader>
        <CardTitle>System Pressure (7d)</CardTitle>
      </CardHeader>
      <div className="mb-4 grid grid-cols-2 gap-4">
        <div>
          <span className="kicker">Retry exhaustion</span>
          <p
            className={`font-bold font-mono text-2xl ${(d?.retry_exhaustion_count ?? 0) > 0 ? 'text-status-amber' : 'text-text'}`}
          >
            {d?.retry_exhaustion_count ?? 0}
            <span className="ml-1 text-text-subtle text-xs">
              ≥{d?.retry_threshold ?? 10} attempts
            </span>
          </p>
        </div>
        <div>
          <span className="kicker">Compactions</span>
          <p className="font-bold font-mono text-2xl text-text">
            {d?.compaction_count ?? 0}
          </p>
        </div>
      </div>
      {(d?.recent_api_errors.length ?? 0) > 0 && (
        <div className="mb-4">
          <p className="kicker mb-2">Recent API errors</p>
          <div className="space-y-1">
            {d?.recent_api_errors.map((e) => (
              <div
                key={`${e.timestamp}-${e.event_name}`}
                className="flex items-start gap-2 text-xs"
              >
                <span className="shrink-0 font-mono text-text-subtle">
                  {new Date(e.timestamp).toLocaleTimeString()}
                </span>
                <span className="truncate text-status-red">
                  {e.error_message ?? e.event_name}
                </span>
                <span className="shrink-0 text-text-subtle">
                  ×{e.attempt_count}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
      {cliffSessions.length > 0 && (
        <div>
          <p className="kicker mb-2">Multi-compaction sessions</p>
          <div className="max-h-40 overflow-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-border border-b text-text-subtle">
                  <th className="pb-1 text-left font-mono">Session</th>
                  <th className="pb-1 text-right font-mono">×</th>
                  <th className="pb-1 text-right font-mono">Cost</th>
                  <th className="pb-1 text-right font-mono">Tokens</th>
                </tr>
              </thead>
              <tbody>
                {cliffSessions.map((s) => (
                  <tr key={s.session_id} className="border-border/50 border-b">
                    <td className="max-w-[120px] truncate py-1 font-mono text-text-dim">
                      {s.title ?? s.session_id.slice(0, 8)}
                    </td>
                    <td className="text-right font-mono text-status-amber">
                      {s.compaction_count}
                    </td>
                    <td className="text-right font-mono text-text-dim">
                      {s.cost_usd != null ? `$${s.cost_usd.toFixed(3)}` : '—'}
                    </td>
                    <td className="text-right font-mono text-text-subtle">
                      {s.total_tokens != null
                        ? `${(s.total_tokens / 1000).toFixed(0)}k`
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Card>
  )
}

export function CostByOutcomeCard() {
  const [range, setRange] = useState<Range>('7d')
  const { data, isLoading } = useCostByOutcome(range)
  if (isLoading) return <SkeletonCard />
  const daily = data?.daily ?? []
  const COLORS: Record<string, string> = {
    ok: '#10b981',
    unfinished: '#8888a0',
    truncated: '#f97316',
    rate_limited: '#f59e0b',
    errored: '#ef4444',
  }
  const totalCost = data?.by_outcome.reduce((s, b) => s + b.total_cost, 0) ?? 0
  return (
    <Card className="h-full">
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle>Cost by Outcome</CardTitle>
          <RangeTabs range={range} setRange={setRange} />
        </div>
      </CardHeader>
      {daily.length === 0 ? (
        <EmptyState
          message="No cost data"
          detail="Sessions with cost_usd needed."
        />
      ) : (
        <>
          <ResponsiveContainer width="100%" height={120}>
            <BarChart data={daily} barSize={10}>
              <XAxis
                dataKey="date"
                tick={{ fontSize: 10, fill: '#5a5a70' }}
                axisLine={false}
                tickLine={false}
              />
              <ReTooltip
                contentStyle={{
                  background: '#12121a',
                  border: '1px solid #2a2a3d',
                  borderRadius: 8,
                  fontSize: 11,
                }}
                formatter={(v, name) => [
                  `$${(typeof v === 'number' ? v : 0).toFixed(4)}`,
                  name,
                ]}
              />
              <Bar dataKey="ok" stackId="a" fill={COLORS.ok} />
              <Bar dataKey="unfinished" stackId="a" fill={COLORS.unfinished} />
              <Bar dataKey="truncated" stackId="a" fill={COLORS.truncated} />
              <Bar
                dataKey="rate_limited"
                stackId="a"
                fill={COLORS.rate_limited}
              />
              <Bar dataKey="errored" stackId="a" fill={COLORS.errored} />
            </BarChart>
          </ResponsiveContainer>
          <div className="mt-2 space-y-1">
            {(data?.by_outcome ?? [])
              .filter((b) => b.total_cost > 0)
              .sort((a, b) => b.total_cost - a.total_cost)
              .map((b) => (
                <div
                  key={b.outcome}
                  className="flex items-center justify-between text-xs"
                >
                  <span className="flex items-center gap-1.5">
                    <span
                      className="inline-block h-2 w-2 rounded-sm"
                      style={{ background: COLORS[b.outcome] ?? '#888' }}
                    />
                    <span className="font-mono text-text-dim">{b.outcome}</span>
                    <span className="text-text-subtle">
                      ({b.session_count})
                    </span>
                  </span>
                  <span className="font-mono text-text">
                    ${b.total_cost.toFixed(3)}
                  </span>
                </div>
              ))}
            <div className="mt-1 flex justify-between border-border border-t pt-1 font-mono text-xs">
              <span className="text-text-subtle">total</span>
              <span className="text-text">${totalCost.toFixed(3)}</span>
            </div>
          </div>
        </>
      )}
    </Card>
  )
}

export function ToolSequenceCard() {
  const [range, setRange] = useState<Range>('7d')
  const { data, isLoading } = useToolSequences(range)
  if (isLoading) return <SkeletonCard />
  const transitions = data?.transitions ?? []
  const thrashing = data?.thrashing_sessions ?? []
  const maxCount = transitions[0]?.count ?? 1
  return (
    <Card className="h-full">
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle>Tool Sequences</CardTitle>
          <RangeTabs range={range} setRange={setRange} />
        </div>
        {data?.low_sample && (
          <Badge color="amber" className="mt-1">
            low sample (&lt;100 calls)
          </Badge>
        )}
      </CardHeader>
      {transitions.length === 0 ? (
        <EmptyState
          message="No tool call data"
          detail="Run Claude Code to see sequences."
        />
      ) : (
        <div className="space-y-4">
          <div className="space-y-1">
            {transitions.slice(0, 10).map((t) => (
              <div
                key={`${t.from}-${t.to}`}
                className="flex items-center gap-2 text-xs"
              >
                <span className="w-40 shrink-0 truncate font-mono text-text-dim">
                  {t.from}
                  <span className="text-text-subtle">→</span>
                  {t.to}
                </span>
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2">
                  <div
                    className="h-full rounded-full bg-accent"
                    style={{
                      width: `${Math.round((t.count / maxCount) * 100)}%`,
                    }}
                  />
                </div>
                <span className="w-12 shrink-0 text-right font-mono text-text-subtle">
                  {t.count.toLocaleString()}
                </span>
              </div>
            ))}
          </div>
          {thrashing.length > 0 && (
            <div>
              <p className="kicker mb-1">
                Thrashing sessions ({thrashing.length})
              </p>
              <div className="space-y-1">
                {thrashing.slice(0, 5).map((s) => (
                  <div
                    key={`${s.session_id}-${s.pair}`}
                    className="flex items-center justify-between text-xs"
                  >
                    <span className="font-mono text-status-amber">
                      {s.pair}
                    </span>
                    <span className="font-mono text-text-subtle">
                      {s.session_id.slice(0, 8)} ×{s.cycles}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </Card>
  )
}
