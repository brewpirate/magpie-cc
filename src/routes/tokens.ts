import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import type { Database } from "bun:sqlite";
import {
  bucketExpr,
  parseWindow,
  windowFilter,
  WindowQuery,
  type ResolvedWindow,
} from "../lib/window";

// Common query schema shared by every endpoint on this router.
const TokensQ = WindowQuery.and(
  z.object({ cwd: z.string().optional() }),
);

const TimelinePoint = z.object({
  ts: z.string(),
  input: z.number(),
  output: z.number(),
  cache_read: z.number(),
  cache_create: z.number(),
  cost_usd: z.number().nullable(),
});

const getTimeline = createRoute({
  method: "get",
  path: "/tokens/timeline",
  tags: ["Tokens"],
  summary:
    "Token usage bucketed by time. Auto-picks hourly buckets for windows ≤7d, daily for >7d. Sub-day branch reads otel_events; daily branch reads sessions (rolled up at session-end — see source-consistency note in the page footer).",
  request: { query: TokensQ },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({
            bucket: z.enum(["hour", "day"]),
            points: z.array(TimelinePoint),
          }),
        },
      },
      description: "OK",
    },
  },
});

const HistogramBin = z.object({
  bucket_lo: z.number(),
  bucket_hi: z.number(),
  count: z.number(),
});

const getPromptDistribution = createRoute({
  method: "get",
  path: "/tokens/prompt-distribution",
  tags: ["Tokens"],
  summary:
    "Distribution of per-prompt input sizes from otel_events.prompt_length. p95 surfaces silent killers like an MCP tool stuffing 80k tokens into every prompt. Requires OTEL_LOG_TOOL_DETAILS=1 to populate prompt_length — low_sample=true when n<50.",
  request: { query: TokensQ },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({
            n: z.number(),
            low_sample: z.boolean(),
            p50: z.number().nullable(),
            p95: z.number().nullable(),
            max: z.number().nullable(),
            histogram: z.array(HistogramBin),
          }),
        },
      },
      description: "OK",
    },
  },
});

const ByModelRow = z.object({
  model: z.string(),
  tokens: z.number(),
  effective_tokens: z.number(),
  cost_usd: z.number().nullable(),
  share: z.number(),
});

const getByModel = createRoute({
  method: "get",
  path: "/tokens/by-model",
  tags: ["Tokens"],
  summary: "Per-model token + cost totals over the window. Sourced from sessions.",
  request: { query: TokensQ },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({ models: z.array(ByModelRow) }),
        },
      },
      description: "OK",
    },
  },
});

const ByProjectRow = z.object({
  cwd: z.string(),
  tokens: z.number(),
  effective_tokens: z.number(),
  cost_usd: z.number().nullable(),
  share: z.number(),
});

const getByProject = createRoute({
  method: "get",
  path: "/tokens/by-project",
  tags: ["Tokens"],
  summary:
    "Per-project token + cost totals over the window. Top 10 cwds by effective tokens, plus an 'other' rollup. Sourced from sessions.",
  request: { query: TokensQ },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({ projects: z.array(ByProjectRow) }),
        },
      },
      description: "OK",
    },
  },
});

const getCacheLeverage = createRoute({
  method: "get",
  path: "/tokens/cache-leverage",
  tags: ["Tokens"],
  summary:
    "Cache hit-rate trend + cache_create spike timestamps. hit_rate = cache_read / (cache_read + input) per bucket. Spike = bucket where cache_create_tokens > 3× the trailing median across the window.",
  request: { query: TokensQ },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({
            bucket: z.enum(["hour", "day"]),
            points: z.array(
              z.object({
                ts: z.string(),
                hit_rate: z.number(),
                billable: z.number(),
              }),
            ),
            create_spikes: z.array(
              z.object({ ts: z.string(), cache_create_tokens: z.number() }),
            ),
          }),
        },
      },
      description: "OK",
    },
  },
});

const SortKey = z.enum(["effective", "tokens", "cost", "started_at"]);
const SessionsQ = TokensQ.and(
  z.object({
    limit: z.coerce.number().int().min(1).max(100).optional().default(20),
    offset: z.coerce.number().int().min(0).optional().default(0),
    sort: SortKey.optional().default("effective"),
  }),
);

const SessionRow = z.object({
  session_id: z.string(),
  title: z.string().nullable(),
  cwd: z.string().nullable(),
  model: z.string().nullable(),
  total_tokens: z.number(),
  effective_tokens: z.number(),
  cost_usd: z.number().nullable(),
  started_at: z.string().nullable(),
});

const getSessions = createRoute({
  method: "get",
  path: "/tokens/sessions",
  tags: ["Tokens"],
  summary:
    "Top sessions in the window, ordered by effective_tokens by default. Server-side sortable via ?sort= so paginated rows reflect the true ordering, not just the visible page.",
  request: { query: SessionsQ },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({
            items: z.array(SessionRow),
            total: z.number(),
          }),
        },
      },
      description: "OK",
    },
  },
});

const getSummary = createRoute({
  method: "get",
  path: "/tokens/summary",
  tags: ["Tokens"],
  summary:
    "KPI strip values for the window. effective_tokens matches sessions.effective_tokens semantics: input + output + cache_create. The cache_read 10%-billed component shows up in cost_usd, not effective_tokens. Peak burn-rate computed over 5-minute buckets.",
  request: { query: TokensQ },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({
            total_tokens: z.number(),
            effective_tokens: z.number(),
            savings_pct: z.number().nullable(),
            cost_usd: z.number(),
            peak_burn_rate: z
              .object({ tok_per_min: z.number(), ts: z.string() })
              .nullable(),
          }),
        },
      },
      description: "OK",
    },
  },
});

// Build the timeline points. Sub-day → otel_events (with optional cwd JOIN);
// daily → sessions grouped by DATE(started_at). Both produce the same shape.
function queryTimeline(
  db: Database,
  w: ResolvedWindow,
  cwd: string | undefined,
): Array<{
  ts: string;
  input: number;
  output: number;
  cache_read: number;
  cache_create: number;
  cost_usd: number | null;
}> {
  if (w.bucket === "hour") {
    const bx = bucketExpr("e.timestamp", "hour");
    const wf = windowFilter("e.timestamp", w);
    const join = cwd ? "JOIN sessions s USING (session_id)" : "";
    const cwdClause = cwd ? "AND s.cwd = ?" : "";
    const sql = `
      SELECT ${bx} AS ts,
        COALESCE(SUM(e.input_tokens),0) AS input,
        COALESCE(SUM(e.output_tokens),0) AS output,
        COALESCE(SUM(e.cache_read_tokens),0) AS cache_read,
        COALESCE(SUM(e.cache_create_tokens),0) AS cache_create,
        SUM(e.cost_usd) AS cost_usd
      FROM otel_events e
      ${join}
      WHERE ${wf.clause}
        ${cwdClause}
      GROUP BY ts
      ORDER BY ts
    `;
    const binds = cwd ? [...wf.binds, cwd] : wf.binds;
    return db.prepare(sql).all(...binds) as Array<{
      ts: string;
      input: number;
      output: number;
      cache_read: number;
      cache_create: number;
      cost_usd: number | null;
    }>;
  }
  // daily branch — sessions
  const bx = bucketExpr("started_at", "day");
  const wf = windowFilter("started_at", w);
  const cwdClause = cwd ? "AND cwd = ?" : "";
  const sql = `
    SELECT ${bx} AS ts,
      COALESCE(SUM(input_tokens),0) AS input,
      COALESCE(SUM(output_tokens),0) AS output,
      COALESCE(SUM(cache_read_tokens),0) AS cache_read,
      COALESCE(SUM(cache_create_tokens),0) AS cache_create,
      SUM(cost_usd) AS cost_usd
    FROM sessions
    WHERE ${wf.clause}
      ${cwdClause}
    GROUP BY ts
    ORDER BY ts
  `;
  const binds = cwd ? [...wf.binds, cwd] : wf.binds;
  return db.prepare(sql).all(...binds) as Array<{
    ts: string;
    input: number;
    output: number;
    cache_read: number;
    cache_create: number;
    cost_usd: number | null;
  }>;
}

// Peak burn rate over the window: max(input+output) per 5-minute bucket on
// otel_events. Returns null if no events. Always reads otel_events regardless
// of window size — the daily branch can't measure sub-hour bursts anyway.
function queryPeakBurn(
  db: Database,
  w: ResolvedWindow,
  cwd: string | undefined,
): { tok_per_min: number; ts: string } | null {
  const wf = windowFilter("e.timestamp", w);
  const join = cwd ? "JOIN sessions s USING (session_id)" : "";
  const cwdClause = cwd ? "AND s.cwd = ?" : "";
  const sql = `
    SELECT strftime('%Y-%m-%d %H:%M', e.timestamp, 'localtime',
             '-' || (CAST(strftime('%M', e.timestamp, 'localtime') AS INTEGER) % 5) || ' minutes'
           ) AS bucket,
      COALESCE(SUM(e.input_tokens),0) + COALESCE(SUM(e.output_tokens),0) AS toks
    FROM otel_events e
    ${join}
    WHERE ${wf.clause}
      ${cwdClause}
    GROUP BY bucket
    ORDER BY toks DESC
    LIMIT 1
  `;
  const binds = cwd ? [...wf.binds, cwd] : wf.binds;
  const row = db.prepare(sql).get(...binds) as
    | { bucket: string; toks: number }
    | undefined;
  if (!row || row.toks === 0) return null;
  // toks is over 5 minutes → divide for tokens/minute
  return { tok_per_min: Math.round(row.toks / 5), ts: row.bucket };
}

export function tokensRouter(db: Database) {
  const app = new OpenAPIHono();

  app.openapi(getTimeline, (c) => {
    const q = c.req.valid("query");
    const w = parseWindow(q);
    const points = queryTimeline(db, w, q.cwd);
    return c.json({ bucket: w.bucket, points }, 200);
  });

  app.openapi(getPromptDistribution, (c) => {
    const q = c.req.valid("query");
    const w = parseWindow(q);
    const wf = windowFilter("e.timestamp", w);
    const join = q.cwd ? "JOIN sessions s USING (session_id)" : "";
    const cwdClause = q.cwd ? "AND s.cwd = ?" : "";
    const binds = q.cwd ? [...wf.binds, q.cwd] : wf.binds;
    const lengths = (
      db
        .prepare(
          `SELECT prompt_length AS n FROM otel_events e
           ${join}
           WHERE prompt_length IS NOT NULL AND prompt_length > 0
             AND ${wf.clause} ${cwdClause}
           ORDER BY prompt_length`,
        )
        .all(...binds) as Array<{ n: number }>
    ).map((r) => r.n);
    const n = lengths.length;
    const pick = (p: number) =>
      n === 0 ? null : lengths[Math.min(Math.floor(n * p), n - 1)];

    // Fixed log-bin boundaries — chosen so a "normal" prompt sits in the
    // middle bins and the silent-killer 80k+ MCP-stuffer lands in the top.
    const edges = [0, 500, 1_000, 2_000, 5_000, 10_000, 20_000, 50_000, 100_000];
    const histogram: Array<{ bucket_lo: number; bucket_hi: number; count: number }> = [];
    for (let i = 0; i < edges.length; i++) {
      const lo = edges[i];
      const hi = i + 1 < edges.length ? edges[i + 1] : Number.POSITIVE_INFINITY;
      let count = 0;
      for (const v of lengths) {
        if (v >= lo && v < hi) count++;
      }
      histogram.push({
        bucket_lo: lo,
        bucket_hi: i + 1 < edges.length ? hi : -1, // -1 sentinel = open-ended
        count,
      });
    }
    return c.json(
      {
        n,
        low_sample: n < 50,
        p50: pick(0.5),
        p95: pick(0.95),
        max: n === 0 ? null : lengths[n - 1],
        histogram,
      },
      200,
    );
  });

  app.openapi(getByModel, (c) => {
    const q = c.req.valid("query");
    const w = parseWindow(q);
    const wf = windowFilter("started_at", w);
    const cwdClause = q.cwd ? "AND cwd = ?" : "";
    const binds = q.cwd ? [...wf.binds, q.cwd] : wf.binds;
    const rows = db
      .prepare(
        `SELECT COALESCE(model, 'unknown') AS model,
           SUM(total_tokens) AS tokens,
           SUM(effective_tokens) AS effective_tokens,
           SUM(cost_usd) AS cost_usd
         FROM sessions
         WHERE ${wf.clause} ${cwdClause}
         GROUP BY model
         ORDER BY effective_tokens DESC NULLS LAST`,
      )
      .all(...binds) as Array<{
      model: string;
      tokens: number;
      effective_tokens: number;
      cost_usd: number | null;
    }>;
    const totalEff = rows.reduce((a, r) => a + (r.effective_tokens ?? 0), 0);
    const models = rows.map((r) => ({
      ...r,
      share: totalEff > 0 ? (r.effective_tokens ?? 0) / totalEff : 0,
    }));
    return c.json({ models }, 200);
  });

  app.openapi(getByProject, (c) => {
    const q = c.req.valid("query");
    const w = parseWindow(q);
    const wf = windowFilter("started_at", w);
    // by-project ignores its own cwd filter (would always return one row).
    // The page's cwd filter is for cross-panel filtering, not for narrowing
    // this panel.
    const rows = db
      .prepare(
        `SELECT COALESCE(cwd, '(no cwd)') AS cwd,
           SUM(total_tokens) AS tokens,
           SUM(effective_tokens) AS effective_tokens,
           SUM(cost_usd) AS cost_usd
         FROM sessions
         WHERE ${wf.clause}
         GROUP BY cwd
         ORDER BY effective_tokens DESC NULLS LAST`,
      )
      .all(...wf.binds) as Array<{
      cwd: string;
      tokens: number;
      effective_tokens: number;
      cost_usd: number | null;
    }>;
    const totalEff = rows.reduce((a, r) => a + (r.effective_tokens ?? 0), 0);
    const top = rows.slice(0, 10);
    const rest = rows.slice(10);
    const projects = top.map((r) => ({
      ...r,
      share: totalEff > 0 ? (r.effective_tokens ?? 0) / totalEff : 0,
    }));
    if (rest.length > 0) {
      const other = rest.reduce(
        (a, r) => ({
          tokens: a.tokens + (r.tokens ?? 0),
          effective_tokens: a.effective_tokens + (r.effective_tokens ?? 0),
          cost_usd:
            r.cost_usd != null ? (a.cost_usd ?? 0) + r.cost_usd : a.cost_usd,
        }),
        { tokens: 0, effective_tokens: 0, cost_usd: null as number | null },
      );
      projects.push({
        cwd: "other",
        tokens: other.tokens,
        effective_tokens: other.effective_tokens,
        cost_usd: other.cost_usd,
        share: totalEff > 0 ? other.effective_tokens / totalEff : 0,
      });
    }
    return c.json({ projects }, 200);
  });

  app.openapi(getCacheLeverage, (c) => {
    const q = c.req.valid("query");
    const w = parseWindow(q);
    const points = queryTimeline(db, w, q.cwd).map((p) => {
      const billable = p.input + p.cache_read + p.cache_create;
      const hit = p.cache_read + p.input;
      return {
        ts: p.ts,
        hit_rate: hit > 0 ? p.cache_read / hit : 0,
        billable,
        cache_create: p.cache_create,
      };
    });
    // Spike detection: a bucket whose cache_create exceeds 3× the trailing
    // median (median of all positive cache_create values in the window). Skip
    // if too few non-zero points to be meaningful.
    const positives = points
      .map((p) => p.cache_create)
      .filter((v) => v > 0)
      .sort((a, b) => a - b);
    const median =
      positives.length > 0
        ? positives[Math.floor(positives.length / 2)]
        : 0;
    const spikes =
      positives.length >= 5
        ? points
            .filter((p) => p.cache_create > 3 * median)
            .map((p) => ({ ts: p.ts, cache_create_tokens: p.cache_create }))
        : [];
    return c.json(
      {
        bucket: w.bucket,
        points: points.map(({ ts, hit_rate, billable }) => ({
          ts,
          hit_rate,
          billable,
        })),
        create_spikes: spikes,
      },
      200,
    );
  });

  app.openapi(getSessions, (c) => {
    const q = c.req.valid("query");
    const w = parseWindow(q);
    const wf = windowFilter("started_at", w);
    const cwdClause = q.cwd ? "AND cwd = ?" : "";
    const orderCol =
      q.sort === "tokens"
        ? "total_tokens"
        : q.sort === "cost"
          ? "cost_usd"
          : q.sort === "started_at"
            ? "started_at"
            : "effective_tokens";
    const itemsBinds = q.cwd ? [...wf.binds, q.cwd] : wf.binds;
    const items = db
      .prepare(
        `SELECT session_id, title, cwd, model, total_tokens, effective_tokens, cost_usd, started_at
         FROM sessions
         WHERE ${wf.clause} ${cwdClause}
         ORDER BY ${orderCol} DESC NULLS LAST
         LIMIT ? OFFSET ?`,
      )
      .all(...itemsBinds, q.limit, q.offset) as Array<{
      session_id: string;
      title: string | null;
      cwd: string | null;
      model: string | null;
      total_tokens: number;
      effective_tokens: number;
      cost_usd: number | null;
      started_at: string | null;
    }>;
    const total = (
      db
        .prepare(
          `SELECT COUNT(*) AS n FROM sessions WHERE ${wf.clause} ${cwdClause}`,
        )
        .get(...itemsBinds) as { n: number }
    ).n;
    return c.json({ items, total }, 200);
  });

  app.openapi(getSummary, (c) => {
    const q = c.req.valid("query");
    const w = parseWindow(q);
    const points = queryTimeline(db, w, q.cwd);
    let input = 0,
      output = 0,
      cacheRead = 0,
      cacheCreate = 0,
      cost = 0;
    for (const p of points) {
      input += p.input ?? 0;
      output += p.output ?? 0;
      cacheRead += p.cache_read ?? 0;
      cacheCreate += p.cache_create ?? 0;
      cost += p.cost_usd ?? 0;
    }
    const total = input + output + cacheRead + cacheCreate;
    const effective = input + output + cacheCreate;
    const savings = total > 0 ? 1 - effective / total : null;
    const peak = queryPeakBurn(db, w, q.cwd);
    return c.json(
      {
        total_tokens: total,
        effective_tokens: effective,
        savings_pct: savings,
        cost_usd: cost,
        peak_burn_rate: peak,
      },
      200,
    );
  });

  return app;
}
