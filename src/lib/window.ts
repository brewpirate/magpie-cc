// Window resolver for the /tokens page. Parallel to daybucket.ts — kept
// separate so we don't widen the existing `Range` type and break every
// `switch (range)` in observability/health/firehose/mcp_analyzer/retention.

import { z } from "@hono/zod-openapi";

export type Bucket = "hour" | "day";
export type Preset = "today" | "24h" | "7d" | "30d";

export interface ResolvedWindow {
  fromIso: string;
  toIso: string;
  bucket: Bucket;
  windowSeconds: number;
}

// Zod schema for query validation. Discriminated by presence: provide either
// `range` OR `from`+`to` (not both). Both branches are optional so callers
// can default to "7d" when nothing is supplied.
export const WindowQuery = z
  .object({
    range: z.enum(["today", "24h", "7d", "30d"]).optional(),
    from: z.string().datetime().optional(),
    to: z.string().datetime().optional(),
  })
  .refine((q) => !(q.from && !q.to) && !(q.to && !q.from), {
    message: "from and to must be provided together",
  })
  .refine((q) => !(q.range && (q.from || q.to)), {
    message: "use range OR from/to, not both",
  })
  .refine(
    (q) => !(q.from && q.to) || Date.parse(q.from) < Date.parse(q.to),
    { message: "from must be earlier than to" },
  );

export type WindowQueryInput = z.infer<typeof WindowQuery>;

const HOUR = 3600;
const DAY = 86_400;
// Bucket boundary: hourly for ≤7d, daily for >7d. +60s slack so that
// "exactly 7d" requests still resolve to hourly (the natural reading of "≤7d").
const HOURLY_MAX_SECONDS = 7 * DAY + 60;
// Cap custom windows to a year and change. Without this, an attacker (or a
// curious user) can type from=1970-01-01 and trigger a full table scan.
const MAX_WINDOW_SECONDS = 366 * DAY;

export function parseWindow(q: WindowQueryInput): ResolvedWindow {
  const now = new Date();
  let fromIso: string;
  let toIso: string;

  if (q.from && q.to) {
    fromIso = q.from;
    toIso = q.to;
  } else {
    const preset: Preset = (q.range as Preset | undefined) ?? "7d";
    toIso = now.toISOString();
    fromIso = computePresetFrom(now, preset);
  }

  let windowSeconds = Math.max(
    1,
    Math.round((Date.parse(toIso) - Date.parse(fromIso)) / 1000),
  );
  if (windowSeconds > MAX_WINDOW_SECONDS) {
    // Clamp by pulling `from` forward — preserves the "to" anchor the user
    // typed, which is what they actually care about.
    fromIso = new Date(
      Date.parse(toIso) - MAX_WINDOW_SECONDS * 1000,
    ).toISOString();
    windowSeconds = MAX_WINDOW_SECONDS;
  }
  const bucket: Bucket = windowSeconds <= HOURLY_MAX_SECONDS ? "hour" : "day";
  return { fromIso, toIso, bucket, windowSeconds };
}

function computePresetFrom(now: Date, preset: Preset): string {
  switch (preset) {
    case "today": {
      // Local-midnight start. Compute it via the timezone offset so the page
      // matches every other "today" filter in the app (which uses SQLite
      // DATE('now','localtime')).
      const offsetMs = now.getTimezoneOffset() * 60_000;
      const localMidnight = new Date(now.getTime() - offsetMs);
      localMidnight.setUTCHours(0, 0, 0, 0);
      return new Date(localMidnight.getTime() + offsetMs).toISOString();
    }
    case "24h":
      return new Date(now.getTime() - 24 * HOUR * 1000).toISOString();
    case "7d":
      return new Date(now.getTime() - 7 * DAY * 1000).toISOString();
    case "30d":
      return new Date(now.getTime() - 30 * DAY * 1000).toISOString();
  }
}

/**
 * SQL bucket expression for grouping. Returns local-time bucketed strings:
 *   hour → 'YYYY-MM-DD HH:00'
 *   day  → 'YYYY-MM-DD'
 *
 * Caller supplies the column name. Safe for hand-built SQL because the column
 * name is never user-supplied — it's a constant in the route.
 */
export function bucketExpr(col: string, b: Bucket): string {
  return b === "hour"
    ? `strftime('%Y-%m-%d %H:00', ${col}, 'localtime')`
    : `DATE(${col}, 'localtime')`;
}

/**
 * Parameter-bound window filter clause. Caller appends to WHERE and spreads
 * `binds` into prepared-statement args. The from/to values come from user
 * input so they MUST stay as `?` placeholders, never inlined.
 */
export function windowFilter(
  col: string,
  w: ResolvedWindow,
): { clause: string; binds: string[] } {
  return {
    clause: `${col} >= ? AND ${col} < ?`,
    binds: [w.fromIso, w.toIso],
  };
}
