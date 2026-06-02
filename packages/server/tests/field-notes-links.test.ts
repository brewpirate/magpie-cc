/**
 * Field-notes auto-linking tests — covers tier precedence (active-during /
 * adjacent / same-day), still-running session handling, and the boundary
 * cases that decide whether a block links to a session.
 *
 * Timezone gotcha: `bun test` sets `TZ=UTC` for JS but SQLite's `'localtime'`
 * modifier reads the OS TZ — so `Date` math in JS and `DATE(..., 'localtime')`
 * in SQL diverge inside the test runner only. In production both engines
 * use the same TZ. To stay TZ-stable across both interpretations, anchor
 * test session timestamps at UTC midday (~12:00Z) so they fall on the same
 * calendar date in any plausible host TZ.
 */
import { describe, test, expect, beforeEach } from "bun:test";
import { newMemoryDb } from "../db";
import {
  parseBlocks, localToUtcIso, findSessionsForTime, resolveEntry,
} from "../lib/field-notes-links";
import type { Database } from "bun:sqlite";

let db: Database;

beforeEach(() => {
  db = newMemoryDb();
});

function seedSession(args: {
  id: string; started: string | null; ended?: string | null;
  cwd?: string; title?: string;
}) {
  db.prepare(`
    INSERT INTO sessions (session_id, source, cwd, title, started_at, ended_at, synced_at)
    VALUES (?, 'ide', ?, ?, ?, ?, ?)
  `).run(
    args.id, args.cwd ?? null, args.title ?? null,
    args.started, args.ended ?? null, "2026-04-30T00:00:00.000Z",
  );
}
function seedToolCall(sessionId: string, timestamp: string) {
  db.prepare(`
    INSERT INTO tool_calls (session_id, tool_use_id, tool_name, timestamp)
    VALUES (?, ?, ?, ?)
  `).run(sessionId, `tu-${Math.random()}`, "Read", timestamp);
}

describe("parseBlocks", () => {
  test("splits preamble + blocks", () => {
    const { preamble, blocks } = parseBlocks(
      "# 2026-04-30\n\nintro line\n\n## 09:00\n\nfirst block\n\n## 14:32\n\nsecond block\n",
    );
    expect(preamble).toBe("# 2026-04-30\n\nintro line");
    expect(blocks).toEqual([
      { time: "09:00", body: "first block" },
      { time: "14:32", body: "second block" },
    ]);
  });

  test("no preamble when content opens with a heading", () => {
    const { preamble, blocks } = parseBlocks("## 10:00\n\nbody\n");
    expect(preamble).toBe("");
    expect(blocks).toEqual([{ time: "10:00", body: "body" }]);
  });

  test("empty content yields empty result", () => {
    const { preamble, blocks } = parseBlocks("");
    expect(preamble).toBe("");
    expect(blocks).toEqual([]);
  });

  test("ignores `##` headings without HH:MM (e.g., regular markdown headings)", () => {
    const { blocks } = parseBlocks("## Some Title\n\nbody\n## 10:30\n\nreal block");
    expect(blocks).toEqual([{ time: "10:30", body: "real block" }]);
  });

  test("preserves text on the heading line after HH:MM", () => {
    const { blocks } = parseBlocks("## 09:15 inline note\n\nbody");
    expect(blocks).toEqual([{ time: "09:15", body: "inline note\n\nbody" }]);
  });
});

describe("localToUtcIso", () => {
  // bun test forces TZ=UTC, so `new Date("YYYY-MM-DDTHH:MM:00")` (no Z suffix)
  // is interpreted as UTC. localToUtcIso therefore round-trips identically in
  // tests and in a UTC-deployed server. Non-UTC production servers will produce
  // a different UTC offset — that is correct behaviour, not a bug.
  test("round-trips local HH:MM back through UTC parse (TZ=UTC in bun test)", () => {
    const iso = localToUtcIso("2026-04-30", "14:32");
    expect(iso).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/);
    // getHours()/getMinutes() are UTC-relative; under TZ=UTC local == UTC.
    const back = new Date(iso);
    expect(back.getUTCMinutes()).toBe(32);
    expect(back.getUTCHours()).toBe(14);
  });
});

describe("findSessionsForTime — active-during", () => {
  test("ended session containing T", () => {
    const t = localToUtcIso("2026-04-30", "14:30");
    const before = new Date(Date.parse(t) - 10 * 60_000).toISOString();
    const after = new Date(Date.parse(t) + 10 * 60_000).toISOString();
    seedSession({ id: "s-active", started: before, ended: after });

    const out = findSessionsForTime(db, "2026-04-30", "14:30");
    expect(out).toHaveLength(1);
    expect(out[0]!.session_id).toBe("s-active");
    expect(out[0]!.tier).toBe("active-during");
  });

  test("still-running session: uses last tool_call.ts as effective end", () => {
    const t = localToUtcIso("2026-04-30", "14:30");
    const before = new Date(Date.parse(t) - 10 * 60_000).toISOString();
    const after = new Date(Date.parse(t) + 10 * 60_000).toISOString();
    seedSession({ id: "s-running", started: before });
    seedToolCall("s-running", after);

    const out = findSessionsForTime(db, "2026-04-30", "14:30");
    expect(out.find((s) => s.session_id === "s-running")?.tier).toBe("active-during");
  });

  test("brand-new session with no tool calls: 24h grace", () => {
    const t = localToUtcIso("2026-04-30", "14:30");
    const before = new Date(Date.parse(t) - 5 * 60_000).toISOString();
    seedSession({ id: "s-fresh", started: before }); // no tool calls

    const out = findSessionsForTime(db, "2026-04-30", "14:30");
    expect(out.find((s) => s.session_id === "s-fresh")?.tier).toBe("active-during");
  });

  test("session ended before T: NOT active-during", () => {
    const t = localToUtcIso("2026-04-30", "14:30");
    const before = new Date(Date.parse(t) - 10 * 60_000).toISOString();
    const ended = new Date(Date.parse(t) - 1 * 60_000).toISOString(); // 1m before T
    seedSession({ id: "s-ended", started: before, ended });

    const out = findSessionsForTime(db, "2026-04-30", "14:30");
    expect(out.find((s) => s.session_id === "s-ended")?.tier).not.toBe("active-during");
  });

  test("stalled running session: last tool_call is before T → NOT active-during", () => {
    // The session is still open (no ended_at) but tools went silent 30m before T.
    // effective_end = last tool_call.ts < T, so COALESCE resolves before T.
    const t = localToUtcIso("2026-04-30", "14:30");
    const tMs = Date.parse(t);
    const started = new Date(tMs - 60 * 60_000).toISOString();
    const lastTool = new Date(tMs - 30 * 60_000).toISOString(); // 30m before T
    seedSession({ id: "s-stalled", started });
    seedToolCall("s-stalled", lastTool);

    const out = findSessionsForTime(db, "2026-04-30", "14:30");
    const link = out.find((s) => s.session_id === "s-stalled");
    expect(link?.tier).not.toBe("active-during");
  });
});

describe("findSessionsForTime — adjacent (±5min)", () => {
  test("session ending 3 minutes before T qualifies as adjacent", () => {
    const t = localToUtcIso("2026-04-30", "14:30");
    const tMs = Date.parse(t);
    const start = new Date(tMs - 30 * 60_000).toISOString();
    const ended = new Date(tMs - 3 * 60_000).toISOString();
    seedSession({ id: "s-adj", started: start, ended });

    const out = findSessionsForTime(db, "2026-04-30", "14:30");
    const link = out.find((s) => s.session_id === "s-adj");
    expect(link?.tier).toBe("adjacent");
    expect((link as { delta_seconds?: number })?.delta_seconds).toBe(180);
  });

  test("session starting 4m59s after T also qualifies as adjacent", () => {
    const t = localToUtcIso("2026-04-30", "14:30");
    const tMs = Date.parse(t);
    const start = new Date(tMs + 4 * 60_000 + 59_000).toISOString();
    const ended = new Date(tMs + 30 * 60_000).toISOString();
    seedSession({ id: "s-adj-after", started: start, ended });

    const out = findSessionsForTime(db, "2026-04-30", "14:30");
    expect(out.find((s) => s.session_id === "s-adj-after")?.tier).toBe("adjacent");
  });

  test("session ending exactly 5min before T: NOT adjacent (boundary is strict <)", () => {
    const t = localToUtcIso("2026-04-30", "14:30");
    const tMs = Date.parse(t);
    const start = new Date(tMs - 30 * 60_000).toISOString();
    const ended = new Date(tMs - 5 * 60_000).toISOString();
    seedSession({ id: "s-boundary", started: start, ended });
    // Add an active-during session so the same-day fallback doesn't fire
    // and absorb our boundary session into a less-specific tier.
    seedSession({
      id: "s-noise-active",
      started: new Date(tMs - 60_000).toISOString(),
      ended: new Date(tMs + 60_000).toISOString(),
    });

    const out = findSessionsForTime(db, "2026-04-30", "14:30");
    // Boundary session must NOT appear — neither active-during nor adjacent.
    // The active-during noise session is the only expected match.
    expect(out.find((s) => s.session_id === "s-boundary")).toBeUndefined();
    expect(out.map((s) => s.session_id)).toEqual(["s-noise-active"]);
  });

  test("active-during session is NOT also reported as adjacent", () => {
    const t = localToUtcIso("2026-04-30", "14:30");
    const tMs = Date.parse(t);
    const start = new Date(tMs - 1 * 60_000).toISOString();
    const ended = new Date(tMs + 1 * 60_000).toISOString();
    seedSession({ id: "s-act", started: start, ended });

    const out = findSessionsForTime(db, "2026-04-30", "14:30");
    expect(out).toHaveLength(1);
    expect(out[0]!.tier).toBe("active-during");
  });

  test("adjacent results sorted by delta_seconds ascending", () => {
    const t = localToUtcIso("2026-04-30", "14:30");
    const tMs = Date.parse(t);
    seedSession({
      id: "s-far", started: new Date(tMs - 30 * 60_000).toISOString(),
      ended: new Date(tMs - 4 * 60_000).toISOString(),
    });
    seedSession({
      id: "s-near", started: new Date(tMs - 30 * 60_000).toISOString(),
      ended: new Date(tMs - 1 * 60_000).toISOString(),
    });

    const out = findSessionsForTime(db, "2026-04-30", "14:30");
    expect(out.map((s) => s.session_id)).toEqual(["s-near", "s-far"]);
  });

  test("session starting exactly 5min after T: NOT adjacent (boundary is strict <)", () => {
    const t = localToUtcIso("2026-04-30", "14:30");
    const tMs = Date.parse(t);
    const start = new Date(tMs + 5 * 60_000).toISOString(); // exactly 5min after
    const ended = new Date(tMs + 30 * 60_000).toISOString();
    seedSession({ id: "s-start-boundary", started: start, ended });
    // Add active-during noise so same-day fallback can't absorb the boundary session.
    seedSession({
      id: "s-noise-active",
      started: new Date(tMs - 60_000).toISOString(),
      ended: new Date(tMs + 60_000).toISOString(),
    });

    const out = findSessionsForTime(db, "2026-04-30", "14:30");
    expect(out.find((s) => s.session_id === "s-start-boundary")).toBeUndefined();
    expect(out.map((s) => s.session_id)).toEqual(["s-noise-active"]);
  });
});

describe("findSessionsForTime — same-day fallback", () => {
  test("fires only when active+adjacent are both empty", () => {
    // Anchor at UTC midday so DATE(started_at,'localtime') resolves to the
    // same calendar date in both UTC (JS test env) and the host TZ that
    // SQLite reads. The session runs ~12-13 UTC; entry is at 22:00 LOCAL.
    seedSession({
      id: "s-sameday",
      started: "2026-04-30T12:00:00.000Z",
      ended: "2026-04-30T13:00:00.000Z",
    });

    const out = findSessionsForTime(db, "2026-04-30", "22:00");
    expect(out).toHaveLength(1);
    expect(out[0]!.session_id).toBe("s-sameday");
    expect(out[0]!.tier).toBe("same-day");
  });

  test("does NOT fire when an active-during match exists", () => {
    const t = localToUtcIso("2026-04-30", "14:30");
    const tMs = Date.parse(t);
    seedSession({
      id: "s-act",
      started: new Date(tMs - 1 * 60_000).toISOString(),
      ended: new Date(tMs + 1 * 60_000).toISOString(),
    });
    // Add a sibling same-day session that should NOT appear because we have a tighter match.
    seedSession({
      id: "s-sameday-noise",
      started: "2026-04-30T12:00:00.000Z",
      ended: "2026-04-30T13:00:00.000Z",
    });

    const out = findSessionsForTime(db, "2026-04-30", "14:30");
    expect(out.map((s) => s.session_id)).toEqual(["s-act"]);
  });

  test("returns nothing when no session ran that day", () => {
    seedSession({
      id: "s-yesterday",
      started: "2026-04-29T12:00:00.000Z",
      ended: "2026-04-29T13:00:00.000Z",
    });
    const out = findSessionsForTime(db, "2026-04-30", "10:00");
    expect(out).toEqual([]);
  });
});

describe("resolveEntry — end-to-end", () => {
  test("parses entry + resolves sessions per block", () => {
    const t1 = localToUtcIso("2026-04-30", "10:00");
    const t2 = localToUtcIso("2026-04-30", "16:00");
    seedSession({
      id: "s-morning",
      started: new Date(Date.parse(t1) - 60_000).toISOString(),
      ended: new Date(Date.parse(t1) + 60_000).toISOString(),
    });
    seedSession({
      id: "s-afternoon",
      started: new Date(Date.parse(t2) - 60_000).toISOString(),
      ended: new Date(Date.parse(t2) + 60_000).toISOString(),
    });

    const content =
      "# 2026-04-30\n\n## 10:00\n\nmorning thoughts\n\n## 16:00\n\nafternoon thoughts\n";
    const { preamble, blocks } = resolveEntry(db, "2026-04-30", content);

    expect(preamble).toBe("# 2026-04-30");
    expect(blocks).toHaveLength(2);
    expect(blocks[0]!.time).toBe("10:00");
    expect(blocks[0]!.sessions[0]!.session_id).toBe("s-morning");
    expect(blocks[1]!.time).toBe("16:00");
    expect(blocks[1]!.sessions[0]!.session_id).toBe("s-afternoon");
  });

  test("entry with no blocks (preamble only) returns empty blocks", () => {
    const { preamble, blocks } = resolveEntry(db, "2026-04-30", "# 2026-04-30\n\nnothing yet\n");
    expect(preamble).toBe("# 2026-04-30\n\nnothing yet");
    expect(blocks).toEqual([]);
  });
});
