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
