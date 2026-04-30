import { useState } from "react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/Card";
import { SkeletonCard, EmptyState } from "@/components/ui/Skeleton";
import { Badge } from "@/components/ui/Badge";
import {
  useCacheEfficiency, useSessionOutcomes, useToolLatency,
  useHookActivity, useSessionsByProject, useAgentFanout,
  useEditDecisions, useProductivity, usePressure,
} from "@/hooks/useQueries";
import { BarChart, Bar, XAxis, Tooltip as ReTooltip, ResponsiveContainer, LineChart, Line } from "recharts";

type Range = "today"|"7d"|"30d";

function RangeTabs({ range, setRange }: { range: Range; setRange: (r: Range) => void }) {
  return (
    <div className="flex gap-1">
      {(["today","7d","30d"] as Range[]).map(r => (
        <button key={r} onClick={() => setRange(r)}
          className={`px-2 py-1 rounded text-xs font-mono transition-colors ${range===r ? "bg-accent/20 text-accent" : "text-text-subtle hover:text-text-dim"}`}>
          {r}
        </button>
      ))}
    </div>
  );
}

export function CacheEfficiencyCard() {
  const [range, setRange] = useState<Range>("7d");
  const { data, isLoading } = useCacheEfficiency(range);
  if (isLoading) return <SkeletonCard />;
  const pct = data ? Math.round(data.hit_rate * 100) : 0;
  return (
    <Card className="h-full">
      <CardHeader>
        <div className="flex items-center justify-between"><CardTitle>Cache Efficiency</CardTitle><RangeTabs range={range} setRange={setRange} /></div>
        {data?.low_sample && <Badge color="amber" className="mt-1">low sample</Badge>}
      </CardHeader>
      <div className="text-5xl font-bold font-mono text-text">{pct}<span className="text-xl text-text-dim">%</span></div>
      <p className="text-xs text-text-subtle mt-1">target: 70%+</p>
      {data && data.daily.length > 0 && (
        <ResponsiveContainer width="100%" height={60} className="mt-3">
          <LineChart data={data.daily}>
            <Line dataKey="hit_rate" stroke="#4d7cff" dot={false} strokeWidth={2} />
          </LineChart>
        </ResponsiveContainer>
      )}
    </Card>
  );
}

export function SessionOutcomesCard() {
  const [range, setRange] = useState<Range>("7d");
  const { data, isLoading } = useSessionOutcomes(range);
  if (isLoading) return <SkeletonCard />;
  return (
    <Card className="h-full">
      <CardHeader>
        <div className="flex items-center justify-between"><CardTitle>Session Outcomes</CardTitle><RangeTabs range={range} setRange={setRange} /></div>
      </CardHeader>
      {(!data || data.daily.length === 0) ? <EmptyState message="No sessions" detail="Run Claude Code to see outcomes." /> : (
        <ResponsiveContainer width="100%" height={140}>
          <BarChart data={data.daily} barSize={10}>
            <XAxis dataKey="date" tick={{ fontSize: 10, fill: "#5a5a70" }} axisLine={false} tickLine={false} />
            <ReTooltip contentStyle={{ background: "#12121a", border: "1px solid #2a2a3d", borderRadius: 8, fontSize: 11 }} />
            <Bar dataKey="ok" stackId="a" fill="#10b981" />
            <Bar dataKey="unfinished" stackId="a" fill="#8888a0" />
            <Bar dataKey="truncated" stackId="a" fill="#f97316" />
            <Bar dataKey="rate_limited" stackId="a" fill="#f59e0b" />
            <Bar dataKey="errored" stackId="a" fill="#ef4444" />
          </BarChart>
        </ResponsiveContainer>
      )}
    </Card>
  );
}

export function ToolLatencyCard() {
  const [range, setRange] = useState<Range>("7d");
  const { data, isLoading } = useToolLatency(range);
  if (isLoading) return <SkeletonCard />;
  const tools = data?.tools ?? [];
  return (
    <Card className="h-full">
      <CardHeader>
        <div className="flex items-center justify-between"><CardTitle>Tool Latency</CardTitle><RangeTabs range={range} setRange={setRange} /></div>
      </CardHeader>
      {tools.length === 0 ? <EmptyState message="No tool call data yet" /> : (
        <div className="overflow-auto max-h-56">
          <table className="w-full text-xs">
            <thead><tr className="text-text-subtle border-b border-border">
              <th className="text-left pb-2 font-mono">Tool</th>
              <th className="text-right pb-2 font-mono">p50</th>
              <th className="text-right pb-2 font-mono">p95</th>
              <th className="text-right pb-2 font-mono">max</th>
              <th className="text-right pb-2 font-mono">err%</th>
              <th className="text-right pb-2 font-mono">N</th>
            </tr></thead>
            <tbody>
              {tools.map(t => (
                <tr key={t.tool_name} className="border-b border-border/50 hover:bg-surface-2/50">
                  <td className="py-1.5 font-mono text-text-dim pr-4">{t.tool_name}</td>
                  <td className="text-right font-mono text-text">{t.p50_ms != null ? `${t.p50_ms}ms` : "—"}</td>
                  <td className={`text-right font-mono ${(t.p95_ms ?? 0) >= 10000 ? "text-status-red" : (t.p95_ms ?? 0) < 500 ? "text-status-green" : "text-text"}`}>{t.p95_ms != null ? `${t.p95_ms}ms` : "—"}</td>
                  <td className="text-right font-mono text-text-dim">{t.max_ms != null ? `${t.max_ms}ms` : "—"}</td>
                  <td className="text-right font-mono text-text-dim">{Math.round(t.error_rate * 100)}%</td>
                  <td className="text-right font-mono text-text-subtle">{t.call_count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

export function HookActivityCard() {
  const [range, setRange] = useState<Range>("7d");
  const { data, isLoading } = useHookActivity(range);
  if (isLoading) return <SkeletonCard />;
  const d = data as { totalFires: number; daily: Array<{hook_name:string;date:string;fires:number}> } | undefined;
  if (!d || d.totalFires === 0) return (
    <Card className="h-full">
      <CardHeader><CardTitle>Hook Activity</CardTitle></CardHeader>
      <EmptyState message="No hook data" detail="Enable OTEL to see hook execution data." />
    </Card>
  );
  return (
    <Card className="h-full">
      <CardHeader><div className="flex items-center justify-between"><CardTitle>Hook Activity</CardTitle><RangeTabs range={range} setRange={setRange} /></div></CardHeader>
      <p className="text-2xl font-bold font-mono text-text mb-3">{d.totalFires} <span className="text-sm text-text-dim">fires</span></p>
      <div className="space-y-1 text-xs">
        {Object.entries(d.daily.reduce((acc: Record<string,number>, r) => { acc[r.hook_name] = (acc[r.hook_name]??0)+r.fires; return acc; }, {})).map(([name,fires])=>(
          <div key={name} className="flex justify-between text-text-dim"><span className="font-mono truncate">{name}</span><span className="font-mono text-text ml-4">{fires}</span></div>
        ))}
      </div>
    </Card>
  );
}

export function ProjectBreakdownCard() {
  const [range, setRange] = useState<Range>("7d");
  const { data, isLoading } = useSessionsByProject(range);
  if (isLoading) return <SkeletonCard />;
  const projects = (data?.projects ?? []) as Array<{cwd:string;session_count:number;effective_tokens:number}>;
  const totalTokens = projects.reduce((a,p) => a+(p.effective_tokens??0), 0);
  return (
    <Card className="h-full">
      <CardHeader><div className="flex items-center justify-between"><CardTitle>Projects</CardTitle><RangeTabs range={range} setRange={setRange} /></div></CardHeader>
      {projects.length === 0 ? <EmptyState message="No sessions" /> : (
        <div className="space-y-2">
          {projects.map(p => {
            const name = p.cwd.replace(/^\/(?:home|Users)\/[^/]+/, "~");
            const pct = totalTokens > 0 ? Math.round((p.effective_tokens/totalTokens)*100) : 0;
            return (
              <div key={p.cwd} className="flex items-center gap-2">
                <span className="flex-1 text-xs font-mono text-text-dim truncate" title={p.cwd}>{name}</span>
                <span className="text-xs text-text-subtle font-mono">{p.session_count}s</span>
                <div className="w-16 h-1.5 bg-surface-2 rounded-full overflow-hidden">
                  <div className="h-full bg-accent rounded-full" style={{width:`${pct}%`}} />
                </div>
                <span className="text-xs font-mono text-text-subtle w-7 text-right">{pct}%</span>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}

export function AgentFanoutCard() {
  const [range, setRange] = useState<Range>("7d");
  const { data, isLoading } = useAgentFanout(range);
  if (isLoading) return <SkeletonCard />;
  const sessions = (data as {sessions:Array<{session_id:string;title:string|null;agent_calls:number}>}|undefined)?.sessions ?? [];
  return (
    <Card className="h-full">
      <CardHeader><div className="flex items-center justify-between"><CardTitle>Agent Fanout</CardTitle><RangeTabs range={range} setRange={setRange} /></div></CardHeader>
      {sessions.length === 0 ? <EmptyState message="No Agent tool calls" /> : (
        <div className="space-y-2">
          {sessions.map(s => (
            <div key={s.session_id} className="flex items-center justify-between gap-2">
              <span className="text-xs font-mono text-text-dim truncate flex-1">
                {s.title ?? <span className="text-text-subtle">session:{s.session_id.slice(0,8)}</span>}
              </span>
              <span className="text-xs font-mono text-accent shrink-0">{s.agent_calls} calls</span>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

export function EditAcceptanceCard() {
  const [range, setRange] = useState<Range>("7d");
  const { data, isLoading } = useEditDecisions(range);
  if (isLoading) return <SkeletonCard />;
  const d = data as {total:number;accepted:number;accept_rate:number|null;low_sample:boolean;by_tool:Array<{tool_name:string;decision:string;count:number}>}|undefined;
  const pct = d?.accept_rate != null ? Math.round(d.accept_rate * 100) : null;
  return (
    <Card className="h-full">
      <CardHeader><div className="flex items-center justify-between"><CardTitle>Edit Acceptance</CardTitle><RangeTabs range={range} setRange={setRange} /></div></CardHeader>
      {d?.low_sample ? <EmptyState message="Low sample" detail="Need at least 10 tool_decision events." /> : (
        pct == null ? <EmptyState message="No edit decisions yet" detail="Enable OTEL to see acceptance data." /> : (
          <div>
            <p className="text-5xl font-bold font-mono text-text">{pct}<span className="text-xl text-text-dim">%</span></p>
            <p className="text-xs text-text-subtle mt-1">accepted ({d?.accepted}/{d?.total})</p>
          </div>
        )
      )}
    </Card>
  );
}

export function ProductivityCard() {
  const [range, setRange] = useState<Range>("7d");
  const { data, isLoading } = useProductivity(range);
  if (isLoading) return <SkeletonCard />;
  const d = data as {totals:Record<string,number>;daily:Array<{date:string;metric_name:string;total:number}>}|undefined;
  const commits = d?.totals["claude_code.commit.count"] ?? 0;
  const prs = d?.totals["claude_code.pull_request.count"] ?? 0;
  const lines = d?.totals["claude_code.lines_of_code.count"] ?? 0;
  const allZero = commits === 0 && prs === 0 && lines === 0;
  if (allZero) return (
    <Card className="h-full">
      <CardHeader><CardTitle>Productivity</CardTitle></CardHeader>
      <EmptyState message="No productivity data" detail="Enable OTEL to track commits and PRs." />
    </Card>
  );
  return (
    <Card className="h-full">
      <CardHeader><div className="flex items-center justify-between"><CardTitle>Productivity</CardTitle><RangeTabs range={range} setRange={setRange} /></div></CardHeader>
      <div className="grid grid-cols-3 gap-3">
        {[["Commits",commits,"text-status-green"],["PRs",prs,"text-accent"],["Lines",lines,"text-accent-purple"]].map(([l,v,c])=>(
          <div key={l as string} className="flex flex-col"><span className="kicker">{l}</span><span className={`text-2xl font-bold font-mono ${c}`}>{v}</span></div>
        ))}
      </div>
    </Card>
  );
}

export function PressurePanel() {
  const { data, isLoading } = usePressure();
  if (isLoading) return <SkeletonCard />;
  const d = data as {retry_exhaustion_count:number;retry_threshold:number;compaction_count:number;recent_api_errors:Array<{event_name:string;error_message:string;timestamp:string;attempt_count:number}>}|undefined;
  return (
    <Card>
      <CardHeader><CardTitle>System Pressure (7d)</CardTitle></CardHeader>
      <div className="grid grid-cols-2 gap-4 mb-4">
        <div><span className="kicker">Retry exhaustion</span><p className={`text-2xl font-bold font-mono ${(d?.retry_exhaustion_count??0)>0?"text-status-amber":"text-text"}`}>{d?.retry_exhaustion_count??0}<span className="text-xs text-text-subtle ml-1">≥{d?.retry_threshold??10} attempts</span></p></div>
        <div><span className="kicker">Compactions</span><p className="text-2xl font-bold font-mono text-text">{d?.compaction_count??0}</p></div>
      </div>
      {(d?.recent_api_errors.length ?? 0) > 0 && (
        <div>
          <p className="kicker mb-2">Recent API errors</p>
          <div className="space-y-1">
            {d?.recent_api_errors.map((e, i) => (
              <div key={i} className="flex items-start gap-2 text-xs">
                <span className="font-mono text-text-subtle shrink-0">{new Date(e.timestamp).toLocaleTimeString()}</span>
                <span className="text-status-red truncate">{e.error_message ?? e.event_name}</span>
                <span className="shrink-0 text-text-subtle">×{e.attempt_count}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
}
