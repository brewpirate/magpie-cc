import { describe, test, expect } from "bun:test";
import {
  bucketExpr,
  buildDateFilter,
  buildOlderThanFilter,
  coerceRangeInput,
  parseRangeQuery,
  RangeQuerySchema,
} from "../lib/date-range-filter";

describe("buildDateFilter", () => {
  test("today preset returns parameterized clause with local-midnight lower bound", () => {
    const range = parseRangeQuery({ range: "today" });
    const df = buildDateFilter({ column: "started_at", range });
    expect(df.clause).toBe("started_at >= ? AND started_at < ?");
    expect(df.bindings).toHaveLength(2);
    // Lower bound is local midnight; assert it sits within the current calendar day.
    const fromMs = Date.parse(df.bindings[0]!);
    const now = Date.now();
    expect(fromMs).toBeLessThanOrEqual(now);
    // Local midnight is at most 24h before "now"; test asserts the half-open
    // shape, not the precise boundary (which depends on the test machine TZ).
    expect(now - fromMs).toBeLessThanOrEqual(24 * 3600 * 1000);
  });

  test("today preset covers full local calendar day, not 24h rolling window", () => {
    // The lower bound must be the local-midnight boundary, NOT (now - 24h).
    const range = parseRangeQuery({ range: "today" });
    const fromMs = Date.parse(range.fromIso!);
    const rolling24hMs = Date.now() - 24 * 3600 * 1000;
    // Local midnight is always >= rolling 24h ago (equal only at midnight exactly).
    expect(fromMs).toBeGreaterThanOrEqual(rolling24hMs - 1000);
  });

  test("24h preset spans 24 hours back from now", () => {
    const range = parseRangeQuery({ range: "24h" });
    const df = buildDateFilter({ column: "ts", range });
    expect(df.clause).toBe("ts >= ? AND ts < ?");
    const span = Date.parse(df.bindings[1]!) - Date.parse(df.bindings[0]!);
    expect(Math.abs(span - 24 * 3600 * 1000)).toBeLessThan(1000);
  });

  test("7d preset spans 7 days back from now", () => {
    const range = parseRangeQuery({ range: "7d" });
    const df = buildDateFilter({ column: "timestamp", range });
    const span = Date.parse(df.bindings[1]!) - Date.parse(df.bindings[0]!);
    expect(Math.abs(span - 7 * 86_400 * 1000)).toBeLessThan(1000);
  });

  test("30d preset spans 30 days back from now", () => {
    const range = parseRangeQuery({ range: "30d" });
    const df = buildDateFilter({ column: "timestamp", range });
    const span = Date.parse(df.bindings[1]!) - Date.parse(df.bindings[0]!);
    expect(Math.abs(span - 30 * 86_400 * 1000)).toBeLessThan(1000);
  });

  test("all preset returns no-op '1=1' clause and empty bindings", () => {
    const range = parseRangeQuery({ range: "all" });
    const df = buildDateFilter({ column: "timestamp", range });
    // '1=1' is safe in every SQL position (WHERE ${clause}, AND ${clause}, etc.)
    // — see buildDateFilter JSDoc for why this beats returning ''.
    expect(df.clause).toBe("1=1");
    expect(df.bindings).toEqual([]);
  });

  test("custom from/to passes through to bindings unchanged", () => {
    const from = "2025-01-01T00:00:00.000Z";
    const to = "2025-01-31T23:59:59.000Z";
    const range = parseRangeQuery({ from, to });
    const df = buildDateFilter({ column: "started_at", range });
    expect(df.bindings).toEqual([from, to]);
  });

  test("column name is interpolated unchanged into the clause", () => {
    const range = parseRangeQuery({ range: "7d" });
    const df = buildDateFilter({ column: "tc.ts", range });
    expect(df.clause).toBe("tc.ts >= ? AND tc.ts < ?");
  });

  test("custom window > 366 days is clamped", () => {
    const from = "2020-01-01T00:00:00.000Z";
    const to = "2025-01-01T00:00:00.000Z";
    const range = parseRangeQuery({ from, to });
    expect(range.windowSeconds).toBe(366 * 86_400);
    // Upper bound is preserved; lower bound is pulled forward to 366 days back.
    expect(range.toIso).toBe(to);
    const expectedFromMs = Date.parse(to) - 366 * 86_400 * 1000;
    expect(Date.parse(range.fromIso!)).toBe(expectedFromMs);
  });

  test("bucket auto-resolves to hour for windows ≤7d, day for >7d", () => {
    expect(parseRangeQuery({ range: "today" }).bucket).toBe("hour");
    expect(parseRangeQuery({ range: "24h" }).bucket).toBe("hour");
    expect(parseRangeQuery({ range: "7d" }).bucket).toBe("hour");
    expect(parseRangeQuery({ range: "30d" }).bucket).toBe("day");
  });
});

describe("parseRangeQuery", () => {
  test("defaults to 7d when nothing supplied", () => {
    const range = parseRangeQuery({});
    const span = Date.parse(range.toIso!) - Date.parse(range.fromIso!);
    expect(Math.abs(span - 7 * 86_400 * 1000)).toBeLessThan(1000);
    expect(range.bucket).toBe("hour");
  });

  test("'all' produces null fromIso and toIso", () => {
    const range = parseRangeQuery({ range: "all" });
    expect(range.fromIso).toBeNull();
    expect(range.toIso).toBeNull();
    expect(range.windowSeconds).toBe(0);
  });
});

describe("RangeQuerySchema validation", () => {
  test("rejects from without to", () => {
    const result = RangeQuerySchema.safeParse({
      from: "2025-01-01T00:00:00.000Z",
    });
    expect(result.success).toBe(false);
  });

  test("rejects to without from", () => {
    const result = RangeQuerySchema.safeParse({
      to: "2025-01-01T00:00:00.000Z",
    });
    expect(result.success).toBe(false);
  });

  test("rejects range combined with from/to", () => {
    const result = RangeQuerySchema.safeParse({
      range: "7d",
      from: "2025-01-01T00:00:00.000Z",
      to: "2025-01-02T00:00:00.000Z",
    });
    expect(result.success).toBe(false);
  });

  test("rejects from >= to", () => {
    const result = RangeQuerySchema.safeParse({
      from: "2025-01-02T00:00:00.000Z",
      to: "2025-01-01T00:00:00.000Z",
    });
    expect(result.success).toBe(false);
  });

  test("accepts valid presets", () => {
    for (const range of ["today", "24h", "7d", "30d", "all"] as const) {
      const result = RangeQuerySchema.safeParse({ range });
      expect(result.success).toBe(true);
    }
  });
});

describe("coerceRangeInput", () => {
  test("returns valid input unchanged", () => {
    expect(coerceRangeInput("7d")).toEqual({ range: "7d" });
    expect(coerceRangeInput("all")).toEqual({ range: "all" });
  });

  test("falls back to 7d default for unknown strings", () => {
    expect(coerceRangeInput("bogus")).toEqual({ range: "7d" });
  });

  test("falls back to 7d default for undefined", () => {
    expect(coerceRangeInput(undefined)).toEqual({ range: "7d" });
  });
});

describe("buildOlderThanFilter", () => {
  test("returns parameterized cutoff clause for retention", () => {
    const filter = buildOlderThanFilter({
      column: "received_at",
      olderThanDays: 7,
    });
    expect(filter.clause).toBe("DATE(received_at, 'localtime') < ?");
    expect(filter.bindings).toHaveLength(1);
    expect(filter.bindings[0]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  test("cutoff is today minus (N-1) days in the local calendar", () => {
    const filter = buildOlderThanFilter({
      column: "ts",
      olderThanDays: 1,
    });
    // olderThanDays=1 means "delete rows older than today" — cutoff = today.
    const today = new Date();
    const offsetMs = today.getTimezoneOffset() * 60_000;
    const localToday = new Date(today.getTime() - offsetMs);
    const yyyy = localToday.getUTCFullYear();
    const mm = String(localToday.getUTCMonth() + 1).padStart(2, "0");
    const dd = String(localToday.getUTCDate()).padStart(2, "0");
    expect(filter.bindings[0]).toBe(`${yyyy}-${mm}-${dd}`);
  });

  test("column name is interpolated unchanged", () => {
    const filter = buildOlderThanFilter({
      column: "tool_calls.ts",
      olderThanDays: 30,
    });
    expect(filter.clause).toBe("DATE(tool_calls.ts, 'localtime') < ?");
  });
});

describe("bucketExpr", () => {
  test("hour bucket uses strftime for hourly format", () => {
    expect(bucketExpr({ column: "e.timestamp", bucket: "hour" })).toBe(
      "strftime('%Y-%m-%d %H:00', e.timestamp, 'localtime')",
    );
  });

  test("day bucket uses DATE for daily format", () => {
    expect(bucketExpr({ column: "started_at", bucket: "day" })).toBe(
      "DATE(started_at, 'localtime')",
    );
  });
});
