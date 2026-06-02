import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execWrite } from "zqlite";
import { newMemoryDb } from "../db";
import { accumulateLines, syncSessions } from "../lib/sync_sessions";
import type { Database } from "bun:sqlite";

let db: Database;
beforeEach(() => { db = newMemoryDb(); });

describe("token_usage rollup", () => {
  test("ON CONFLICT increments existing daily row", () => {
    execWrite(db, () => {
      db.prepare(`
        INSERT INTO token_usage (date,model,source,input_tokens,output_tokens,cache_read_tokens,cache_create_tokens)
        VALUES ('2024-01-01','claude-opus-4-7','ide',100,50,0,0)
      `).run();
    });
    // Simulate second sync adding tokens
    execWrite(db, () => {
      db.prepare(`
        INSERT INTO token_usage (date,model,source,input_tokens,output_tokens,cache_read_tokens,cache_create_tokens)
        VALUES ('2024-01-01','claude-opus-4-7','ide',200,80,30,10)
        ON CONFLICT(date,model,source) DO UPDATE SET
          input_tokens=input_tokens+excluded.input_tokens,
          output_tokens=output_tokens+excluded.output_tokens,
          cache_read_tokens=cache_read_tokens+excluded.cache_read_tokens,
          cache_create_tokens=cache_create_tokens+excluded.cache_create_tokens
      `).run();
    });
    const row = db.prepare(
      "SELECT input_tokens,cache_read_tokens FROM token_usage WHERE date='2024-01-01'"
    ).get() as { input_tokens: number; cache_read_tokens: number };
    expect(row.input_tokens).toBe(300);
    expect(row.cache_read_tokens).toBe(30);
  });
});

describe("tool_calls pairing", () => {
  test("respects 10-minute cap for duration_ms", () => {
    const toolUseTs = "2024-01-01T10:00:00.000Z";
    const toolResultTs = "2024-01-01T10:15:00.000Z"; // 15 min later — exceeds cap
    const durationMs = new Date(toolResultTs).getTime() - new Date(toolUseTs).getTime(); // 900_000
    const capped = durationMs > 10 * 60 * 1000 ? null : durationMs;
    expect(capped).toBeNull();
  });

  test("calculates duration within cap", () => {
    const toolUseTs = "2024-01-01T10:00:00.000Z";
    const toolResultTs = "2024-01-01T10:00:02.000Z"; // 2 seconds
    const durationMs = new Date(toolResultTs).getTime() - new Date(toolUseTs).getTime();
    const capped = durationMs > 10 * 60 * 1000 ? null : durationMs;
    expect(capped).toBe(2000);
  });

  test("tool_calls table accepts upsert with OR REPLACE", () => {
    execWrite(db, () => {
      db.prepare(`
        INSERT OR REPLACE INTO tool_calls (session_id,tool_use_id,tool_name,timestamp,duration_ms,error)
        VALUES ('s1','tu1','Read','2024-01-01T00:00:00Z',500,null)
      `).run();
      // Re-insert same tool_use_id — should not throw
      db.prepare(`
        INSERT OR REPLACE INTO tool_calls (session_id,tool_use_id,tool_name,timestamp,duration_ms,error)
        VALUES ('s1','tu1','Read','2024-01-01T00:00:00Z',600,null)
      `).run();
    });
    const row = db.prepare("SELECT duration_ms FROM tool_calls WHERE tool_use_id='tu1'").get() as { duration_ms: number };
    expect(row.duration_ms).toBe(600);
  });
});

describe("effective_tokens calculation", () => {
  test("effective = input + output + cache_create (excludes cache_read)", () => {
    const input = 1000, output = 200, cacheRead = 5000, cacheCreate = 100;
    const effective = input + output + cacheCreate;
    const total = input + output + cacheRead + cacheCreate;
    expect(effective).toBe(1300);
    expect(total).toBe(6300);
    expect(effective).toBeLessThan(total);
  });
});

interface TestAccum {
  sessionId: string;
  source: string;
  cwd: string | null;
  gitBranch: string | null;
  model: string | null;
  startedAt: string | null;
  lastEventTs: string | null;
  resultEndedAt: string | null;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreateTokens: number;
  costUsd: number | null;
  durationMs: number | null;
  errorCount: number;
  rateLimitHit: number;
  stopReason: string | null;
  title: string | null;
  forkedFromSessionId: string | null;
  forkedFromMessageUuid: string | null;
  gitBranchesSeen: Map<string, { firstTs: string; lastTs: string }>;
  prsSeen: Map<string, { repository: string; number: number; url: string; firstTs: string }>;
  resumeCount: number;
  compactCount: number;
  clearCount: number;
  toolUseMap: Map<string, { name: string; timestamp: string }>;
  tokensByDay: Map<string, { input: number; output: number; cacheRead: number; cacheCreate: number }>;
}

function emptyAccumForTest(sessionId: string): TestAccum {
  return {
    sessionId,
    source: "ide",
    cwd: null,
    gitBranch: null,
    model: null,
    startedAt: null,
    lastEventTs: null,
    resultEndedAt: null,
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheCreateTokens: 0,
    costUsd: null,
    durationMs: null,
    errorCount: 0,
    rateLimitHit: 0,
    stopReason: null,
    title: null,
    forkedFromSessionId: null,
    forkedFromMessageUuid: null,
    gitBranchesSeen: new Map(),
    prsSeen: new Map(),
    resumeCount: 0,
    compactCount: 0,
    clearCount: 0,
    toolUseMap: new Map(),
    tokensByDay: new Map(),
  };
}

describe("accumulateLines (pure)", () => {
  test("rolls up tokens and pairs tool_use → tool_result without DB", () => {
    const accumulator = emptyAccumForTest("s-pure-1");
    const lines = [
      JSON.stringify({
        type: "assistant",
        timestamp: "2024-01-01T10:00:00.000Z",
        message: {
          model: "claude-opus-4-7",
          usage: { input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 0, cache_creation_input_tokens: 10 },
          content: [{ type: "tool_use", id: "tu-1", name: "Read" }],
        },
      }),
      JSON.stringify({
        type: "user",
        timestamp: "2024-01-01T10:00:02.000Z",
        message: {
          content: [{ type: "tool_result", tool_use_id: "tu-1", is_error: false }],
        },
      }),
      JSON.stringify({
        type: "result",
        timestamp: "2024-01-01T10:00:03.000Z",
        total_cost_usd: 0.001,
        duration_ms: 3000,
        stop_reason: "end_turn",
      }),
    ];

    const { toolCalls, parseErrorCount } = accumulateLines({
      sessionId: "s-pure-1",
      lines,
      accumulator,
    });

    expect(parseErrorCount).toBe(0);
    expect(accumulator.inputTokens).toBe(100);
    expect(accumulator.outputTokens).toBe(50);
    expect(accumulator.cacheCreateTokens).toBe(10);
    expect(accumulator.model).toBe("claude-opus-4-7");
    expect(accumulator.stopReason).toBe("end_turn");
    expect(toolCalls).toHaveLength(1);
    expect(toolCalls[0]?.toolName).toBe("Read");
    expect(toolCalls[0]?.durationMs).toBe(2000);
    expect(toolCalls[0]?.error).toBeNull();
  });

  test("malformed JSONL line is counted, valid lines still processed", () => {
    const accumulator = emptyAccumForTest("s-pure-2");
    const lines = [
      "{not json",
      JSON.stringify({
        type: "assistant",
        timestamp: "2024-01-01T10:00:00.000Z",
        message: {
          model: "claude-opus-4-7",
          usage: { input_tokens: 5, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
        },
      }),
    ];

    const { toolCalls, parseErrorCount } = accumulateLines({
      sessionId: "s-pure-2",
      lines,
      accumulator,
    });

    expect(parseErrorCount).toBe(1);
    expect(accumulator.inputTokens).toBe(5);
    expect(toolCalls).toHaveLength(0);
  });

  test("captures forkedFrom from any line that carries it (issue #175)", () => {
    // The forkedFrom object appears on every line of a forked session that
    // was copied from its root. Capture it once on first sight; later lines
    // reaffirm the same value.
    const accumulator = emptyAccumForTest("s-branch-1");
    const lines = [
      JSON.stringify({
        type: "attachment",
        timestamp: "2024-01-01T10:00:00.000Z",
        forkedFrom: { sessionId: "root-1", messageUuid: "msg-cut-uuid" },
      }),
      JSON.stringify({
        type: "user",
        timestamp: "2024-01-01T10:00:01.000Z",
        forkedFrom: { sessionId: "root-1", messageUuid: "msg-other-uuid" },
        message: { role: "user", content: [] },
      }),
    ];

    accumulateLines({ sessionId: "s-branch-1", lines, accumulator });

    expect(accumulator.forkedFromSessionId).toBe("root-1");
    // Captured from the first sight only; subsequent forkedFrom values on
    // other lines are ignored (they all point at the same root by
    // construction, so this is a clarity choice, not a correctness one).
    expect(accumulator.forkedFromMessageUuid).toBe("msg-cut-uuid");
  });

  test("tracks every unique gitBranch with first/last timestamps (issue #178)", () => {
    // Multi-branch tracking — `accumulator.gitBranchesSeen` records every unique
    // value with the timestamp window it spanned. `accumulator.gitBranch`
    // becomes the LAST value seen (matches what the user's terminal
    // showed at session end), not the first.
    const accumulator = emptyAccumForTest("s-multi-branch");
    const lines = [
      JSON.stringify({
        type: "assistant",
        timestamp: "2024-01-01T10:00:00.000Z",
        gitBranch: "feat/foo",
        message: { model: "claude-opus-4-7", usage: { input_tokens: 1, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } },
      }),
      JSON.stringify({
        type: "assistant",
        timestamp: "2024-01-01T10:00:01.000Z",
        gitBranch: "feat/bar",
        message: { model: "claude-opus-4-7", usage: { input_tokens: 1, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } },
      }),
      JSON.stringify({
        type: "assistant",
        timestamp: "2024-01-01T10:00:02.000Z",
        gitBranch: "feat/foo",
        message: { model: "claude-opus-4-7", usage: { input_tokens: 1, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } },
      }),
    ];

    accumulateLines({ sessionId: "s-multi-branch", lines, accumulator });

    expect(accumulator.gitBranchesSeen.size).toBe(2);
    expect(accumulator.gitBranchesSeen.get("feat/foo")).toEqual({
      firstTs: "2024-01-01T10:00:00.000Z",
      lastTs: "2024-01-01T10:00:02.000Z",
    });
    expect(accumulator.gitBranchesSeen.get("feat/bar")).toEqual({
      firstTs: "2024-01-01T10:00:01.000Z",
      lastTs: "2024-01-01T10:00:01.000Z",
    });
    // Last-sight semantics — feat/foo appears at 10:00:00 and again at
    // 10:00:02 (last); feat/bar at 10:00:01 in between. Final
    // observation overall is feat/foo at 10:00:02.
    expect(accumulator.gitBranch).toBe("feat/foo");
  });

  test("counts SessionStart hook subtypes (issue #176)", () => {
    // Only the suffixed subtypes count — the bare `SessionStart` fires
    // on every session start and carries no signal.
    const accumulator = emptyAccumForTest("s-lifecycle");
    const lines = [
      JSON.stringify({
        type: "attachment",
        timestamp: "2024-01-01T10:00:00.000Z",
        attachment: { hookEvent: "SessionStart", hookName: "SessionStart:startup" },
      }),
      JSON.stringify({
        type: "attachment",
        timestamp: "2024-01-01T10:01:00.000Z",
        attachment: { hookEvent: "SessionStart", hookName: "SessionStart" },
      }),
      JSON.stringify({
        type: "attachment",
        timestamp: "2024-01-01T10:02:00.000Z",
        attachment: { hookEvent: "SessionStart", hookName: "SessionStart:resume" },
      }),
      JSON.stringify({
        type: "attachment",
        timestamp: "2024-01-01T10:03:00.000Z",
        attachment: { hookEvent: "SessionStart", hookName: "SessionStart:compact" },
      }),
      JSON.stringify({
        type: "attachment",
        timestamp: "2024-01-01T10:04:00.000Z",
        attachment: { hookEvent: "SessionStart", hookName: "SessionStart:resume" },
      }),
      JSON.stringify({
        type: "attachment",
        timestamp: "2024-01-01T10:05:00.000Z",
        attachment: { hookEvent: "SessionStart", hookName: "SessionStart:clear" },
      }),
    ];

    accumulateLines({ sessionId: "s-lifecycle", lines, accumulator });

    expect(accumulator.resumeCount).toBe(2);
    expect(accumulator.compactCount).toBe(1);
    expect(accumulator.clearCount).toBe(1);
  });

  test("collects unique PR refs from pr-link events (issue #179)", () => {
    const accumulator = emptyAccumForTest("s-prs");
    const lines = [
      JSON.stringify({
        type: "pr-link",
        timestamp: "2024-01-01T10:00:00.000Z",
        prRepository: "Owner/repo",
        prNumber: 42,
        prUrl: "https://github.com/Owner/repo/pull/42",
      }),
      JSON.stringify({
        type: "pr-link",
        timestamp: "2024-01-01T10:00:05.000Z",
        prRepository: "Owner/repo",
        prNumber: 7,
        prUrl: "https://github.com/Owner/repo/pull/7",
      }),
      // Duplicate of #42 later — must collapse, keeping first-seen ts.
      JSON.stringify({
        type: "pr-link",
        timestamp: "2024-01-01T10:00:09.000Z",
        prRepository: "Owner/repo",
        prNumber: 42,
        prUrl: "https://github.com/Owner/repo/pull/42",
      }),
    ];

    accumulateLines({ sessionId: "s-prs", lines, accumulator });

    expect(accumulator.prsSeen.size).toBe(2);
    expect(accumulator.prsSeen.get("Owner/repo#42")).toEqual({
      repository: "Owner/repo",
      number: 42,
      url: "https://github.com/Owner/repo/pull/42",
      firstTs: "2024-01-01T10:00:00.000Z",
    });
    expect(accumulator.prsSeen.get("Owner/repo#7")?.number).toBe(7);
  });

  test("ignores malformed forkedFrom payloads", () => {
    // Real Claude Code data is well-formed, but the field is metadata, not
    // load-bearing — a bad value must not break the rest of the
    // accumulator.
    const accumulator = emptyAccumForTest("s-bad-fork");
    const lines = [
      JSON.stringify({
        type: "attachment",
        timestamp: "2024-01-01T10:00:00.000Z",
        forkedFrom: "not-an-object",
      }),
      JSON.stringify({
        type: "assistant",
        timestamp: "2024-01-01T10:00:01.000Z",
        message: { model: "claude-opus-4-7", usage: { input_tokens: 1, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } },
      }),
    ];

    accumulateLines({ sessionId: "s-bad-fork", lines, accumulator });

    expect(accumulator.forkedFromSessionId).toBeNull();
    expect(accumulator.forkedFromMessageUuid).toBeNull();
    expect(accumulator.inputTokens).toBe(1);
  });
});

describe("syncSessions end-to-end", () => {
  let tmpDir: string;
  let projDir: string;
  const originalProjectsEnv = process.env.CC_CLAUDE_PROJECTS;

  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), "sync-sessions-test-"));
    projDir = join(tmpDir, "test-project");
    mkdirSync(projDir);
    process.env.CC_CLAUDE_PROJECTS = tmpDir;
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
    if (originalProjectsEnv === undefined) delete process.env.CC_CLAUDE_PROJECTS;
    else process.env.CC_CLAUDE_PROJECTS = originalProjectsEnv;
  });

  test("returns SyncResult with correct counts for one valid session", async () => {
    const sessionId = "abc-123";
    const lines = [
      JSON.stringify({
        type: "assistant",
        timestamp: "2024-01-01T10:00:00.000Z",
        message: {
          model: "claude-opus-4-7",
          usage: { input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
          content: [{ type: "tool_use", id: "tu-1", name: "Read" }],
        },
      }),
      JSON.stringify({
        type: "user",
        timestamp: "2024-01-01T10:00:01.000Z",
        message: {
          content: [{ type: "tool_result", tool_use_id: "tu-1", is_error: false }],
        },
      }),
    ];
    writeFileSync(join(projDir, `${sessionId}.jsonl`), lines.join("\n"));

    const result = await syncSessions(db);

    expect(result.sessionsSynced).toBe(1);
    expect(result.toolCallsSynced).toBe(1);
    expect(result.tokenRecordsSynced).toBe(1);
    expect(result.errorCount).toBe(0);
    expect(result.errors).toHaveLength(0);

    const sessionRow = db.prepare("SELECT input_tokens FROM sessions WHERE session_id=?").get(sessionId) as { input_tokens: number } | null;
    expect(sessionRow?.input_tokens).toBe(100);
  });

  test("malformed line increments errorCount but sync still completes", async () => {
    const sessionId = "abc-456";
    const lines = [
      "{not json",
      JSON.stringify({
        type: "assistant",
        timestamp: "2024-01-01T10:00:00.000Z",
        message: {
          model: "claude-opus-4-7",
          usage: { input_tokens: 7, output_tokens: 3, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
        },
      }),
    ];
    const filePath = join(projDir, `${sessionId}.jsonl`);
    writeFileSync(filePath, lines.join("\n"));

    const result = await syncSessions(db);

    expect(result.errorCount).toBe(1);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]?.file).toBe(filePath);
    expect(result.errors[0]?.message).toContain("malformed");
    expect(result.sessionsSynced).toBe(1);

    const sessionRow = db.prepare("SELECT input_tokens FROM sessions WHERE session_id=?").get(sessionId) as { input_tokens: number } | null;
    expect(sessionRow?.input_tokens).toBe(7);
  });

  test("returns empty SyncResult when projects dir does not exist", async () => {
    process.env.CC_CLAUDE_PROJECTS = join(tmpDir, "does-not-exist");
    const result = await syncSessions(db);
    expect(result.sessionsSynced).toBe(0);
    expect(result.errorCount).toBe(0);
    expect(result.errors).toHaveLength(0);
  });

  // Regression pin (#235 review): pre-migration `readdirSync` was wrapped in
  // a catch-all try/catch that swallowed ENOTDIR if `~/.claude/projects/`
  // contained a stray non-directory file (.DS_Store, .gitignore, etc).
  // facade.listEntriesSync only catches ENOENT, so the sync must explicitly
  // skip non-directory entries to preserve the old robustness.
  test("skips stray non-directory entries in the projects root (.DS_Store etc)", async () => {
    const sessionId = "regression-235";
    const lines = [
      JSON.stringify({
        type: "assistant",
        timestamp: "2024-01-01T10:00:00.000Z",
        message: {
          model: "claude-opus-4-7",
          usage: { input_tokens: 5, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
        },
      }),
    ];
    writeFileSync(join(projDir, `${sessionId}.jsonl`), lines.join("\n"));
    // Stray non-directory siblings alongside the real project dir. Without
    // the isDirectory guard, listEntriesSync on these would throw ENOTDIR
    // and abort the entire sync.
    writeFileSync(join(tmpDir, ".DS_Store"), "garbage");
    writeFileSync(join(tmpDir, "stray.log"), "more garbage");

    const result = await syncSessions(db);

    expect(result.sessionsSynced).toBe(1);
    expect(result.errorCount).toBe(0);
    expect(result.errors).toHaveLength(0);
  });

  // Issue #154 — last_event_ts vs ended_at semantics.
  test("interactive stream: last_event_ts advances, ended_at stays NULL", async () => {
    const sessionId = "live-001";
    const lines = [
      JSON.stringify({
        type: "assistant",
        timestamp: "2024-01-01T10:00:00.000Z",
        message: { model: "claude-opus-4-7", usage: { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } },
      }),
      JSON.stringify({
        type: "assistant",
        timestamp: "2024-01-01T10:05:00.000Z",
        message: { model: "claude-opus-4-7", usage: { input_tokens: 2, output_tokens: 2, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } },
      }),
    ];
    writeFileSync(join(projDir, `${sessionId}.jsonl`), lines.join("\n"));

    await syncSessions(db);

    const row = db.prepare("SELECT ended_at, last_event_ts FROM sessions WHERE session_id=?").get(sessionId) as { ended_at: string | null; last_event_ts: string | null };
    expect(row.ended_at).toBeNull();
    expect(row.last_event_ts).toBe("2024-01-01T10:05:00.000Z");
  });

  test("type:result event populates ended_at while last_event_ts tracks MAX(ts)", async () => {
    const sessionId = "ended-002";
    const lines = [
      JSON.stringify({
        type: "assistant",
        timestamp: "2024-01-01T10:00:00.000Z",
        message: { model: "claude-opus-4-7", usage: { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } },
      }),
      JSON.stringify({
        type: "result",
        timestamp: "2024-01-01T10:00:05.000Z",
        ended_at: "2024-01-01T10:00:05.500Z",
        stop_reason: "end_turn",
        total_cost_usd: 0.01,
        duration_ms: 5000,
      }),
    ];
    writeFileSync(join(projDir, `${sessionId}.jsonl`), lines.join("\n"));

    await syncSessions(db);

    const row = db.prepare("SELECT ended_at, last_event_ts FROM sessions WHERE session_id=?").get(sessionId) as { ended_at: string; last_event_ts: string };
    expect(row.ended_at).toBe("2024-01-01T10:00:05.500Z");
    expect(row.last_event_ts).toBe("2024-01-01T10:00:05.000Z");
  });

  // R2 — perf regression test pinning the mtime skip-check.
  //
  // What this prevents (twice over):
  //   1. The original PR-draft bug: every interactive session had
  //      `ended_at IS NULL`, so a `sessionOpen` clause in the skip-check
  //      always evaluated true and the `continue` never fired. Every poll
  //      cycle re-stat'd, re-SELECTed, and re-read every JSONL.
  //   2. The follow-up reviewer-caught bug: querying `sessionRow` BEFORE
  //      the `continue` meant every skipped file still paid an extra
  //      `SELECT ended_at, last_event_ts FROM sessions WHERE session_id`.
  //      Sessions count grows, queries grow with it.
  //
  // The test instruments db.prepare to count "session-row" SELECTs by SQL
  // shape. On a second sync of an unchanged file the count must stay at 0
  // — the `continue` has to fire before any session-row lookup happens.
  test("unchanged file is fully skipped on second sync (R2 perf gate)", async () => {
    const sessionId = "noop-003";
    const lines = [
      JSON.stringify({
        type: "assistant",
        timestamp: "2024-01-01T10:00:00.000Z",
        message: { model: "claude-opus-4-7", usage: { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } },
      }),
    ];
    const filePath = join(projDir, `${sessionId}.jsonl`);
    writeFileSync(filePath, lines.join("\n"));

    const first = await syncSessions(db);
    expect(first.sessionsSynced).toBe(1);
    const firstOffset = (db.prepare("SELECT offset FROM jsonl_offsets WHERE path=?").get(filePath) as { offset: number }).offset;
    expect(firstOffset).toBeGreaterThan(0);

    // No file mutation between syncs. Wrap db.prepare so we can prove the
    // second sync's skip path didn't touch the sessions table at all.
    const originalPrepare = db.prepare.bind(db);
    let sessionRowSelectCount = 0;
    (db as { prepare: typeof db.prepare }).prepare = ((sql: string) => {
      if (
        sql.includes("FROM sessions WHERE session_id") &&
        sql.includes("ended_at")
      ) {
        sessionRowSelectCount++;
      }
      return originalPrepare(sql);
    }) as typeof db.prepare;
    try {
      const second = await syncSessions(db);
      expect(second.sessionsSynced).toBe(0);
      expect(second.errorCount).toBe(0);
      // The skip-check must fire BEFORE the session-row lookup. Any value
      // other than 0 means a refactor placed the SELECT above the
      // `continue` again — the exact regression the reviewer caught.
      expect(sessionRowSelectCount).toBe(0);
    } finally {
      (db as { prepare: typeof db.prepare }).prepare = originalPrepare;
    }
    const secondOffset = (db.prepare("SELECT offset FROM jsonl_offsets WHERE path=?").get(filePath) as { offset: number }).offset;
    expect(secondOffset).toBe(firstOffset);
  });

  // Issue #155 — placeholder rows from POST /api/sessions/:id need to
  // survive a subsequent sync run that reads the JSONL written by claude.
  // P1's `placeholderNeedsFullRead` gate plus the `cwd` CASE WHEN
  // preservation in the upsert are the two cooperating mechanisms.
  function seedPlaceholder(sessionId: string, cwd: string): void {
    const now = new Date().toISOString();
    execWrite(db, () => {
      db.prepare(`
        INSERT INTO sessions (
          session_id, source, cwd, synced_at,
          total_tokens, effective_tokens,
          input_tokens, output_tokens, cache_read_tokens, cache_create_tokens,
          error_count, rate_limit_hit
        ) VALUES (?, 'ide', ?, ?, 0, 0, 0, 0, 0, 0, 0, 0)
      `).run(sessionId, cwd, now);
    });
  }

  test("placeholder + JSONL with matching cwd: row populated, cwd survives", async () => {
    const sessionId = "ph-001";
    const cwd = "/tmp/projects/abc";
    seedPlaceholder(sessionId, cwd);

    const lines = [
      JSON.stringify({
        type: "assistant",
        timestamp: "2024-01-01T10:00:00.000Z",
        cwd,
        message: { model: "claude-opus-4-7", usage: { input_tokens: 11, output_tokens: 7, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } },
      }),
    ];
    writeFileSync(join(projDir, `${sessionId}.jsonl`), lines.join("\n"));

    await syncSessions(db);

    const row = db.prepare("SELECT cwd, model, input_tokens, last_event_ts FROM sessions WHERE session_id=?").get(sessionId) as { cwd: string; model: string; input_tokens: number; last_event_ts: string };
    expect(row.cwd).toBe(cwd);
    expect(row.model).toBe("claude-opus-4-7");
    expect(row.input_tokens).toBe(11);
    expect(row.last_event_ts).toBe("2024-01-01T10:00:00.000Z");
  });

  test("placeholder + JSONL with no cwd-bearing event: cwd preserved by CASE WHEN", async () => {
    // This is the protective case the CASE WHEN was added for. The JSONL
    // never carries cwd; without the preservation pattern the upsert
    // would null the placeholder cwd.
    const sessionId = "ph-002";
    const placeholderCwd = "/tmp/projects/no-cwd-events";
    seedPlaceholder(sessionId, placeholderCwd);

    const lines = [
      JSON.stringify({
        type: "assistant",
        timestamp: "2024-01-01T10:00:00.000Z",
        // intentionally no cwd field
        message: { model: "claude-opus-4-7", usage: { input_tokens: 3, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } },
      }),
    ];
    writeFileSync(join(projDir, `${sessionId}.jsonl`), lines.join("\n"));

    await syncSessions(db);

    const row = db.prepare("SELECT cwd FROM sessions WHERE session_id=?").get(sessionId) as { cwd: string | null };
    expect(row.cwd).toBe(placeholderCwd);
  });

  test("placeholder + JSONL with different cwd: JSONL wins (upsert is NOT write-forward)", async () => {
    // Confirms cwd preservation kicks in ONLY when the incoming value is
    // null — when the JSONL carries a real cwd, it overrides the
    // placeholder. Without this assertion a future refactor could
    // accidentally make cwd write-forward like ended_at and nobody
    // would notice.
    const sessionId = "ph-003";
    const placeholderCwd = "/tmp/projects/a";
    const jsonlCwd = "/tmp/projects/b-actual";
    seedPlaceholder(sessionId, placeholderCwd);

    const lines = [
      JSON.stringify({
        type: "assistant",
        timestamp: "2024-01-01T10:00:00.000Z",
        cwd: jsonlCwd,
        message: { model: "claude-opus-4-7", usage: { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } },
      }),
    ];
    writeFileSync(join(projDir, `${sessionId}.jsonl`), lines.join("\n"));

    await syncSessions(db);

    const row = db.prepare("SELECT cwd FROM sessions WHERE session_id=?").get(sessionId) as { cwd: string };
    expect(row.cwd).toBe(jsonlCwd);
  });

  test("backfills fork lineage on an unchanged file synced before migration 006 (issue #175)", async () => {
    // Reproduce the live-DB hazard: a session existed in `sessions` with
    // forked_from_session_id = NULL and an EOF offset in jsonl_offsets, so
    // the mtime gate would skip the file forever and the new columns would
    // stay NULL despite the JSONL carrying real forkedFrom data on line 0.
    const sessionId = "branch-1111";
    const jsonlPath = join(projDir, `${sessionId}.jsonl`);
    const lines = [
      JSON.stringify({
        type: "attachment",
        timestamp: "2024-01-01T10:00:00.000Z",
        forkedFrom: { sessionId: "root-1111", messageUuid: "msg-cut" },
        cwd: "/tmp/x",
      }),
      JSON.stringify({
        type: "assistant",
        timestamp: "2024-01-01T10:00:01.000Z",
        forkedFrom: { sessionId: "root-1111", messageUuid: "msg-cut" },
        message: { model: "claude-opus-4-7", usage: { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } },
      }),
    ];
    writeFileSync(jsonlPath, lines.join("\n"));

    // Pre-state: row already exists with NULL fork columns and offset = EOF
    // — exactly what an upgrade from a pre-migration-006 DB looks like.
    const stat = (await import("node:fs")).statSync(jsonlPath);
    const fileSize = stat.size;
    const mtime = stat.mtimeMs;
    execWrite(db, () => {
      db.prepare(
        `INSERT INTO sessions (session_id, source, cwd, synced_at, total_tokens, effective_tokens, input_tokens, output_tokens, cache_read_tokens, cache_create_tokens, error_count, rate_limit_hit)
         VALUES (?, 'ide', '/tmp/x', '2024-01-01T10:00:02.000Z', 0, 0, 0, 0, 0, 0, 0, 0)`,
      ).run(sessionId);
      db.prepare(
        'INSERT INTO jsonl_offsets (path, offset, mtime, session_id) VALUES (?, ?, ?, ?)',
      ).run(jsonlPath, fileSize, mtime, sessionId);
    });

    await syncSessions(db);

    const row = db
      .prepare(
        'SELECT forked_from_session_id, forked_from_message_uuid FROM sessions WHERE session_id = ?',
      )
      .get(sessionId) as {
      forked_from_session_id: string | null;
      forked_from_message_uuid: string | null;
    };
    expect(row.forked_from_session_id).toBe("root-1111");
    expect(row.forked_from_message_uuid).toBe("msg-cut");
  });

  test("does not touch sessions whose fork lineage is already set", async () => {
    // Self-extinguishing check: the backfill SELECT is gated on
    // forked_from_session_id IS NULL, so an already-populated row must not
    // be rewritten on every sync cycle (would generate spurious writes and
    // mask real corruption).
    const sessionId = "branch-2222";
    const jsonlPath = join(projDir, `${sessionId}.jsonl`);
    writeFileSync(
      jsonlPath,
      JSON.stringify({
        type: "attachment",
        timestamp: "2024-01-01T10:00:00.000Z",
        // Different sessionId than what's stored — proves the helper
        // doesn't overwrite when the column is already populated.
        forkedFrom: { sessionId: "different-root", messageUuid: "different-msg" },
      }),
    );
    const stat = (await import("node:fs")).statSync(jsonlPath);
    execWrite(db, () => {
      db.prepare(
        `INSERT INTO sessions (session_id, source, cwd, synced_at, total_tokens, effective_tokens, input_tokens, output_tokens, cache_read_tokens, cache_create_tokens, error_count, rate_limit_hit, forked_from_session_id, forked_from_message_uuid)
         VALUES (?, 'ide', '/tmp/x', '2024-01-01T10:00:02.000Z', 0, 0, 0, 0, 0, 0, 0, 0, 'original-root', 'original-msg')`,
      ).run(sessionId);
      db.prepare(
        'INSERT INTO jsonl_offsets (path, offset, mtime, session_id) VALUES (?, ?, ?, ?)',
      ).run(jsonlPath, stat.size, stat.mtimeMs, sessionId);
    });

    await syncSessions(db);

    const row = db
      .prepare(
        'SELECT forked_from_session_id, forked_from_message_uuid FROM sessions WHERE session_id = ?',
      )
      .get(sessionId) as {
      forked_from_session_id: string;
      forked_from_message_uuid: string;
    };
    expect(row.forked_from_session_id).toBe("original-root");
    expect(row.forked_from_message_uuid).toBe("original-msg");
  });

  test("syncSessions populates session_git_branches from every event (issue #178)", async () => {
    // End-to-end check that the main accumulator path writes one row per
    // unique gitBranch, sets is_last_active on the final value, and
    // merges first/last timestamps with subsequent syncs.
    const sessionId = "fresh-multi-branch";
    const jsonlPath = join(projDir, `${sessionId}.jsonl`);
    writeFileSync(
      jsonlPath,
      [
        JSON.stringify({
          type: "assistant",
          timestamp: "2024-01-01T10:00:00.000Z",
          gitBranch: "feat/foo",
          cwd: "/tmp/x",
          message: { model: "claude-opus-4-7", usage: { input_tokens: 1, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } },
        }),
        JSON.stringify({
          type: "assistant",
          timestamp: "2024-01-01T10:00:01.000Z",
          gitBranch: "feat/bar",
          message: { model: "claude-opus-4-7", usage: { input_tokens: 1, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } },
        }),
      ].join("\n"),
    );

    await syncSessions(db);

    const rows = db
      .prepare(
        "SELECT git_branch, is_last_active FROM session_git_branches WHERE session_id = ? ORDER BY git_branch",
      )
      .all(sessionId) as Array<{ git_branch: string; is_last_active: number }>;
    expect(rows).toEqual([
      { git_branch: "feat/bar", is_last_active: 1 },
      { git_branch: "feat/foo", is_last_active: 0 },
    ]);
  });

  test("backfills session_git_branches on an unchanged file (issue #178)", async () => {
    // Mirror the pre-migration-007 hazard. Pre-state: sessions.git_branch
    // is set but session_git_branches has no rows; jsonl_offsets is at
    // EOF so the mtime gate skips the file. The backfill must scan the
    // whole file and populate the join table without touching the
    // sessions row's tokens / cost / etc.
    const sessionId = "stale-multi-branch";
    const jsonlPath = join(projDir, `${sessionId}.jsonl`);
    writeFileSync(
      jsonlPath,
      [
        JSON.stringify({
          type: "assistant",
          timestamp: "2024-01-01T10:00:00.000Z",
          gitBranch: "feat/foo",
          message: { model: "claude-opus-4-7", usage: { input_tokens: 1, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } },
        }),
        JSON.stringify({
          type: "assistant",
          timestamp: "2024-01-01T10:00:01.000Z",
          gitBranch: "feat/bar",
          message: { model: "claude-opus-4-7", usage: { input_tokens: 1, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } },
        }),
      ].join("\n"),
    );
    const stat = (await import("node:fs")).statSync(jsonlPath);

    execWrite(db, () => {
      db.prepare(
        `INSERT INTO sessions (session_id, source, git_branch, synced_at, total_tokens, effective_tokens, input_tokens, output_tokens, cache_read_tokens, cache_create_tokens, error_count, rate_limit_hit)
         VALUES (?, 'ide', 'feat/bar', '2024-01-01T10:00:02.000Z', 99, 99, 0, 0, 0, 0, 0, 0)`,
      ).run(sessionId);
      db.prepare(
        'INSERT INTO jsonl_offsets (path, offset, mtime, session_id) VALUES (?, ?, ?, ?)',
      ).run(jsonlPath, stat.size, stat.mtimeMs, sessionId);
    });

    await syncSessions(db);

    const rows = db
      .prepare(
        "SELECT git_branch, is_last_active FROM session_git_branches WHERE session_id = ? ORDER BY git_branch",
      )
      .all(sessionId) as Array<{ git_branch: string; is_last_active: number }>;
    expect(rows).toEqual([
      { git_branch: "feat/bar", is_last_active: 1 },
      { git_branch: "feat/foo", is_last_active: 0 },
    ]);

    // Sanity: the sessions row's pre-existing tokens are untouched —
    // backfill writes only to session_git_branches, not to sessions or
    // token_usage.
    const sessionRow = db
      .prepare("SELECT total_tokens FROM sessions WHERE session_id = ?")
      .get(sessionId) as { total_tokens: number };
    expect(sessionRow.total_tokens).toBe(99);
  });

  test("does not re-populate session_git_branches when rows already exist (issue #178)", async () => {
    // Self-extinguishing — once the join table has any rows for this
    // session, the backfill SELECT returns no candidates and the helper
    // short-circuits with no IO.
    const sessionId = "settled-multi-branch";
    const jsonlPath = join(projDir, `${sessionId}.jsonl`);
    writeFileSync(
      jsonlPath,
      JSON.stringify({
        type: "assistant",
        timestamp: "2024-01-01T10:00:00.000Z",
        gitBranch: "feat/should-not-appear",
        message: { model: "claude-opus-4-7", usage: { input_tokens: 1, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } },
      }),
    );
    const stat = (await import("node:fs")).statSync(jsonlPath);

    execWrite(db, () => {
      db.prepare(
        `INSERT INTO sessions (session_id, source, git_branch, synced_at, total_tokens, effective_tokens, input_tokens, output_tokens, cache_read_tokens, cache_create_tokens, error_count, rate_limit_hit)
         VALUES (?, 'ide', 'pre-existing', '2024-01-01T10:00:02.000Z', 0, 0, 0, 0, 0, 0, 0, 0)`,
      ).run(sessionId);
      db.prepare(
        'INSERT INTO jsonl_offsets (path, offset, mtime, session_id) VALUES (?, ?, ?, ?)',
      ).run(jsonlPath, stat.size, stat.mtimeMs, sessionId);
      db.prepare(`
        INSERT INTO session_git_branches (session_id, git_branch, first_seen_at, last_seen_at, is_last_active)
        VALUES (?, 'pre-existing', ?, ?, 1)
      `).run(sessionId, "2024-01-01T10:00:00.000Z", "2024-01-01T10:00:00.000Z");
    });

    await syncSessions(db);

    const rows = db
      .prepare(
        "SELECT git_branch FROM session_git_branches WHERE session_id = ? ORDER BY git_branch",
      )
      .all(sessionId) as Array<{ git_branch: string }>;
    expect(rows).toEqual([{ git_branch: "pre-existing" }]);
  });

  test("syncSessions populates session_prs from pr-link events (issue #179)", async () => {
    const sessionId = "fresh-prs";
    const jsonlPath = join(projDir, `${sessionId}.jsonl`);
    writeFileSync(
      jsonlPath,
      [
        JSON.stringify({
          type: "assistant",
          timestamp: "2024-01-01T10:00:00.000Z",
          cwd: "/tmp/x",
          message: { model: "claude-opus-4-7", usage: { input_tokens: 1, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } },
        }),
        JSON.stringify({
          type: "pr-link",
          timestamp: "2024-01-01T10:00:01.000Z",
          prRepository: "Owner/repo",
          prNumber: 42,
          prUrl: "https://github.com/Owner/repo/pull/42",
        }),
      ].join("\n"),
    );

    await syncSessions(db);

    const rows = db
      .prepare(
        "SELECT pr_repository, pr_number, pr_url FROM session_prs WHERE session_id = ?",
      )
      .all(sessionId) as Array<{ pr_repository: string; pr_number: number; pr_url: string }>;
    expect(rows).toEqual([
      {
        pr_repository: "Owner/repo",
        pr_number: 42,
        pr_url: "https://github.com/Owner/repo/pull/42",
      },
    ]);
  });

  test("backfills session_prs on an unchanged file (issue #179)", async () => {
    const sessionId = "stale-prs";
    const jsonlPath = join(projDir, `${sessionId}.jsonl`);
    writeFileSync(
      jsonlPath,
      JSON.stringify({
        type: "pr-link",
        timestamp: "2024-01-01T10:00:00.000Z",
        prRepository: "Owner/repo",
        prNumber: 99,
        prUrl: "https://github.com/Owner/repo/pull/99",
      }),
    );
    const stat = (await import("node:fs")).statSync(jsonlPath);

    execWrite(db, () => {
      db.prepare(
        `INSERT INTO sessions (session_id, source, synced_at, total_tokens, effective_tokens, input_tokens, output_tokens, cache_read_tokens, cache_create_tokens, error_count, rate_limit_hit)
         VALUES (?, 'ide', '2024-01-01T10:00:02.000Z', 0, 0, 0, 0, 0, 0, 0, 0)`,
      ).run(sessionId);
      db.prepare(
        "INSERT INTO jsonl_offsets (path, offset, mtime, session_id) VALUES (?, ?, ?, ?)",
      ).run(jsonlPath, stat.size, stat.mtimeMs, sessionId);
    });

    await syncSessions(db);

    const rows = db
      .prepare("SELECT pr_number FROM session_prs WHERE session_id = ?")
      .all(sessionId) as Array<{ pr_number: number }>;
    expect(rows).toEqual([{ pr_number: 99 }]);
  });

  test("PR backfill self-extinguishes for a session with zero PR events (issue #179)", async () => {
    // The blocking bug from PR #182 review: a session with no pr-link
    // events would re-scan the whole file every sync cycle because the
    // old `NOT EXISTS(session_prs)` gate stays true forever for it. The
    // `prs_scanned` sentinel must flip to 1 after the first scan so the
    // gate goes false.
    const sessionId = "no-prs";
    const jsonlPath = join(projDir, `${sessionId}.jsonl`);
    writeFileSync(
      jsonlPath,
      JSON.stringify({
        type: "assistant",
        timestamp: "2024-01-01T10:00:00.000Z",
        message: { model: "claude-opus-4-7", usage: { input_tokens: 1, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } },
      }),
    );
    const stat = (await import("node:fs")).statSync(jsonlPath);

    // Pre-008-style row: prs_scanned defaults to 0, offset at EOF.
    execWrite(db, () => {
      db.prepare(
        `INSERT INTO sessions (session_id, source, synced_at, total_tokens, effective_tokens, input_tokens, output_tokens, cache_read_tokens, cache_create_tokens, error_count, rate_limit_hit)
         VALUES (?, 'ide', '2024-01-01T10:00:02.000Z', 0, 0, 0, 0, 0, 0, 0, 0)`,
      ).run(sessionId);
      db.prepare(
        "INSERT INTO jsonl_offsets (path, offset, mtime, session_id) VALUES (?, ?, ?, ?)",
      ).run(jsonlPath, stat.size, stat.mtimeMs, sessionId);
    });

    await syncSessions(db);

    const scanned = db
      .prepare("SELECT prs_scanned FROM sessions WHERE session_id = ?")
      .get(sessionId) as { prs_scanned: number };
    expect(scanned.prs_scanned).toBe(1);
    const prRows = db
      .prepare("SELECT COUNT(*) AS count FROM session_prs WHERE session_id = ?")
      .get(sessionId) as { count: number };
    expect(prRows.count).toBe(0);
  });

  test("does not re-populate session_prs when rows already exist (issue #179)", async () => {
    const sessionId = "settled-prs";
    const jsonlPath = join(projDir, `${sessionId}.jsonl`);
    writeFileSync(
      jsonlPath,
      JSON.stringify({
        type: "pr-link",
        timestamp: "2024-01-01T10:00:00.000Z",
        prRepository: "Owner/repo",
        prNumber: 111,
        prUrl: "https://github.com/Owner/repo/pull/111",
      }),
    );
    const stat = (await import("node:fs")).statSync(jsonlPath);

    // `prs_scanned = 1` marks the session already examined — the backfill
    // gate goes false, so #111 in the file is never read.
    execWrite(db, () => {
      db.prepare(
        `INSERT INTO sessions (session_id, source, synced_at, prs_scanned, total_tokens, effective_tokens, input_tokens, output_tokens, cache_read_tokens, cache_create_tokens, error_count, rate_limit_hit)
         VALUES (?, 'ide', '2024-01-01T10:00:02.000Z', 1, 0, 0, 0, 0, 0, 0, 0, 0)`,
      ).run(sessionId);
      db.prepare(
        "INSERT INTO jsonl_offsets (path, offset, mtime, session_id) VALUES (?, ?, ?, ?)",
      ).run(jsonlPath, stat.size, stat.mtimeMs, sessionId);
      db.prepare(`
        INSERT INTO session_prs (session_id, pr_repository, pr_number, pr_url, first_seen_at)
        VALUES (?, 'Owner/repo', 222, 'https://github.com/Owner/repo/pull/222', '2024-01-01T10:00:00.000Z')
      `).run(sessionId);
    });

    await syncSessions(db);

    const rows = db
      .prepare("SELECT pr_number FROM session_prs WHERE session_id = ? ORDER BY pr_number")
      .all(sessionId) as Array<{ pr_number: number }>;
    // Only the pre-seeded #222 — the backfill self-extinguished (sentinel
    // already 1), so #111 from the file was never inserted.
    expect(rows).toEqual([{ pr_number: 222 }]);
  });

  test("syncSessions populates lifecycle counts from SessionStart hooks (issue #176)", async () => {
    const sessionId = "fresh-lifecycle";
    const jsonlPath = join(projDir, `${sessionId}.jsonl`);
    writeFileSync(
      jsonlPath,
      [
        JSON.stringify({
          type: "attachment",
          timestamp: "2024-01-01T10:00:00.000Z",
          attachment: { hookEvent: "SessionStart", hookName: "SessionStart:startup" },
        }),
        JSON.stringify({
          type: "attachment",
          timestamp: "2024-01-01T10:01:00.000Z",
          attachment: { hookEvent: "SessionStart", hookName: "SessionStart:resume" },
        }),
        JSON.stringify({
          type: "attachment",
          timestamp: "2024-01-01T10:02:00.000Z",
          attachment: { hookEvent: "SessionStart", hookName: "SessionStart:compact" },
        }),
      ].join("\n"),
    );

    await syncSessions(db);

    const row = db
      .prepare("SELECT resume_count, compact_count, clear_count, lifecycle_scanned FROM sessions WHERE session_id = ?")
      .get(sessionId) as {
      resume_count: number;
      compact_count: number;
      clear_count: number;
      lifecycle_scanned: number;
    };
    expect(row).toEqual({
      resume_count: 1,
      compact_count: 1,
      clear_count: 0,
      lifecycle_scanned: 1,
    });
  });

  test("backfills lifecycle counts on an unchanged file (issue #176)", async () => {
    const sessionId = "stale-lifecycle";
    const jsonlPath = join(projDir, `${sessionId}.jsonl`);
    writeFileSync(
      jsonlPath,
      [
        JSON.stringify({
          type: "attachment",
          timestamp: "2024-01-01T10:00:00.000Z",
          attachment: { hookEvent: "SessionStart", hookName: "SessionStart:resume" },
        }),
        JSON.stringify({
          type: "attachment",
          timestamp: "2024-01-01T10:01:00.000Z",
          attachment: { hookEvent: "SessionStart", hookName: "SessionStart:resume" },
        }),
        JSON.stringify({
          type: "attachment",
          timestamp: "2024-01-01T10:02:00.000Z",
          attachment: { hookEvent: "SessionStart", hookName: "SessionStart:clear" },
        }),
      ].join("\n"),
    );
    const stat = (await import("node:fs")).statSync(jsonlPath);

    execWrite(db, () => {
      db.prepare(
        `INSERT INTO sessions (session_id, source, synced_at, total_tokens, effective_tokens, input_tokens, output_tokens, cache_read_tokens, cache_create_tokens, error_count, rate_limit_hit)
         VALUES (?, 'ide', '2024-01-01T10:00:02.000Z', 0, 0, 0, 0, 0, 0, 0, 0)`,
      ).run(sessionId);
      db.prepare(
        "INSERT INTO jsonl_offsets (path, offset, mtime, session_id) VALUES (?, ?, ?, ?)",
      ).run(jsonlPath, stat.size, stat.mtimeMs, sessionId);
    });

    await syncSessions(db);

    const row = db
      .prepare("SELECT resume_count, compact_count, clear_count, lifecycle_scanned FROM sessions WHERE session_id = ?")
      .get(sessionId) as {
      resume_count: number;
      compact_count: number;
      clear_count: number;
      lifecycle_scanned: number;
    };
    expect(row).toEqual({
      resume_count: 2,
      compact_count: 0,
      clear_count: 1,
      lifecycle_scanned: 1,
    });
  });

  test("lifecycle backfill self-extinguishes after one scan (issue #176)", async () => {
    // Reproduces the perf failure mode the #182 review flagged: gate
    // must not stay true forever for sessions with zero matching hook
    // events. Pre-seed a session with zero hook events + lifecycle_scanned=0
    // (default). After one sync the sentinel flips to 1 even though the
    // counters stay zero.
    const sessionId = "no-lifecycle";
    const jsonlPath = join(projDir, `${sessionId}.jsonl`);
    writeFileSync(
      jsonlPath,
      JSON.stringify({
        type: "assistant",
        timestamp: "2024-01-01T10:00:00.000Z",
        message: { model: "claude-opus-4-7", usage: { input_tokens: 1, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } },
      }),
    );
    const stat = (await import("node:fs")).statSync(jsonlPath);

    execWrite(db, () => {
      db.prepare(
        `INSERT INTO sessions (session_id, source, synced_at, total_tokens, effective_tokens, input_tokens, output_tokens, cache_read_tokens, cache_create_tokens, error_count, rate_limit_hit)
         VALUES (?, 'ide', '2024-01-01T10:00:02.000Z', 0, 0, 0, 0, 0, 0, 0, 0)`,
      ).run(sessionId);
      db.prepare(
        "INSERT INTO jsonl_offsets (path, offset, mtime, session_id) VALUES (?, ?, ?, ?)",
      ).run(jsonlPath, stat.size, stat.mtimeMs, sessionId);
    });

    await syncSessions(db);

    const row = db
      .prepare("SELECT resume_count, lifecycle_scanned FROM sessions WHERE session_id = ?")
      .get(sessionId) as { resume_count: number; lifecycle_scanned: number };
    expect(row).toEqual({ resume_count: 0, lifecycle_scanned: 1 });
  });
});
