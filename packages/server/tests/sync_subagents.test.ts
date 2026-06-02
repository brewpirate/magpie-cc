import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { newMemoryDb } from "../db";
import {
  syncSubagents,
  parseSubagentFile,
  assignParentToolUseIds,
  SUBAGENT_MATCH_WINDOW_MS,
  type SubagentRecord,
  type ParentToolUse,
} from "../lib/sync_subagents";
import type { Database } from "bun:sqlite";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Tests run against a custom HOME-equivalent path passed via env, so the sync
// module sees a controlled subagents tree. Since the module hard-codes
// ~/.claude/projects, we point HOME at a temp dir for the duration of the test.

let db: Database;
let tmpRoot: string;
let originalHome: string | undefined;

function makeAgentJsonl(events: Array<Record<string, unknown>>): string {
  return events.map((e) => JSON.stringify(e)).join("\n") + "\n";
}

function fixedMtime(path: string, when: Date): void {
  utimesSync(path, when, when);
}

beforeEach(() => {
  db = newMemoryDb();
  tmpRoot = mkdtempSync(join(tmpdir(), "cc-subagents-test-"));
  // Stand up the .claude/projects subtree under the temp root and point HOME
  // there. Module-level PROJECTS_ROOT is computed once at import via homedir(),
  // so we re-import sync_subagents inside each test only if HOME shifts.
  originalHome = process.env.HOME;
  process.env.HOME = tmpRoot;
  mkdirSync(join(tmpRoot, ".claude", "projects"), { recursive: true });
});

afterEach(() => {
  if (originalHome !== undefined) process.env.HOME = originalHome;
  else delete process.env.HOME;
  try { rmSync(tmpRoot, { recursive: true, force: true }); } catch { /* ignore */ }
});

// Helpers ──────────────────────────────────────────────────────────────────

function createSubagentFile(opts: {
  projectDir: string;
  parentSessionId: string;
  agentId: string;
  agentType?: string;
  description?: string;
  events: Array<Record<string, unknown>>;
}): string {
  const dir = join(
    tmpRoot,
    ".claude",
    "projects",
    opts.projectDir,
    opts.parentSessionId,
    "subagents",
  );
  mkdirSync(dir, { recursive: true });
  const jsonlPath = join(dir, `agent-${opts.agentId}.jsonl`);
  writeFileSync(jsonlPath, makeAgentJsonl(opts.events));
  if (opts.agentType !== undefined || opts.description !== undefined) {
    const metaPath = join(dir, `agent-${opts.agentId}.meta.json`);
    writeFileSync(
      metaPath,
      JSON.stringify({ agentType: opts.agentType, description: opts.description }),
    );
  }
  return jsonlPath;
}

function insertParentToolUse(opts: {
  parentSessionId: string;
  toolUseId: string;
  timestamp: string;
  toolName?: string;
}): void {
  db.prepare(`
    INSERT INTO tool_calls (session_id, tool_use_id, tool_name, timestamp, duration_ms, error)
    VALUES (?, ?, ?, ?, NULL, NULL)
  `).run(
    opts.parentSessionId,
    opts.toolUseId,
    opts.toolName ?? "Agent",
    opts.timestamp,
  );
}

// Tests ────────────────────────────────────────────────────────────────────

describe("syncSubagents — basics", () => {
  test("empty ~/.claude/projects: no errors, empty result", async () => {
    const r = await syncSubagents(db, join(tmpRoot, ".claude", "projects"));
    expect(r).toEqual({ upserted: 0, skipped_unchanged: 0, skipped_invalid: 0, errors: 0 });
  });

  test("single subagent without parent tool_calls — links as null", async () => {
    createSubagentFile({
      projectDir: "-foo-bar",
      parentSessionId: "PARENT-1",
      agentId: "abc1234567890abcd",
      agentType: "Explore",
      description: "test description",
      events: [
        { type: "user", timestamp: "2026-01-01T00:00:00Z", message: { role: "user", content: "hi" } },
        { type: "assistant", timestamp: "2026-01-01T00:00:01Z", message: { role: "assistant", model: "claude-haiku-4-5", content: [], usage: { input_tokens: 10, output_tokens: 20 } } },
      ],
    });
    const r = await syncSubagents(db, join(tmpRoot, ".claude", "projects"));
    expect(r.upserted).toBe(1);
    expect(r.errors).toBe(0);
    const row = db.query(`SELECT * FROM subagent_sessions`).get() as Record<string, unknown>;
    expect(row.agent_id).toBe("abc1234567890abcd");
    expect(row.parent_session_id).toBe("PARENT-1");
    expect(row.parent_tool_use_id).toBeNull();
    expect(row.agent_type).toBe("Explore");
    expect(row.description).toBe("test description");
    expect(row.input_tokens).toBe(10);
    expect(row.output_tokens).toBe(20);
    expect(row.event_count).toBe(2);
  });

  test("links to parent Agent tool_use within tolerance", async () => {
    insertParentToolUse({
      parentSessionId: "PARENT-1",
      toolUseId: "toolu_AAA",
      timestamp: "2026-01-01T00:00:00.000Z",
    });
    createSubagentFile({
      projectDir: "-foo-bar",
      parentSessionId: "PARENT-1",
      agentId: "abc1234567890abcd",
      agentType: "Explore",
      events: [
        { type: "user", timestamp: "2026-01-01T00:00:00.005Z", message: { role: "user", content: "hi" } },
      ],
    });
    await syncSubagents(db, join(tmpRoot, ".claude", "projects"));
    const row = db.query(`SELECT parent_tool_use_id FROM subagent_sessions WHERE agent_id = ?`).get("abc1234567890abcd") as { parent_tool_use_id: string };
    expect(row.parent_tool_use_id).toBe("toolu_AAA");
  });

  test("missing .meta.json: agent_type null, description falls back to first user text", async () => {
    createSubagentFile({
      projectDir: "-foo-bar",
      parentSessionId: "PARENT-1",
      agentId: "def4567890abcdef0",
      // No agentType / description → no meta file written
      events: [
        { type: "user", timestamp: "2026-01-01T00:00:00Z", message: { role: "user", content: "Lorem ipsum dolor sit amet" } },
      ],
    });
    await syncSubagents(db, join(tmpRoot, ".claude", "projects"));
    const row = db.query(`SELECT agent_type, description FROM subagent_sessions WHERE agent_id = ?`).get("def4567890abcdef0") as { agent_type: string | null; description: string | null };
    expect(row.agent_type).toBeNull();
    expect(row.description).toBe("Lorem ipsum dolor sit amet");
  });

  test("invalid filename: does not match agent-<hex>.jsonl", async () => {
    const dir = join(tmpRoot, ".claude", "projects", "-foo", "PARENT-X", "subagents");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "weird-not-agent.jsonl"), '{"type":"user","timestamp":"2026-01-01T00:00:00Z"}\n');
    writeFileSync(join(dir, "agent-NOT_HEX.jsonl"), '{"type":"user","timestamp":"2026-01-01T00:00:00Z"}\n');
    const r = await syncSubagents(db, join(tmpRoot, ".claude", "projects"));
    expect(r.upserted).toBe(0);
    expect(r.skipped_invalid).toBe(2);
  });

  test(".meta.json sibling does not count as skipped_invalid", async () => {
    createSubagentFile({
      projectDir: "-foo",
      parentSessionId: "P1",
      agentId: "1234567890abcdef0",
      events: [{ type: "user", timestamp: "2026-01-01T00:00:00Z" }],
      agentType: "Explore",
    });
    const r = await syncSubagents(db, join(tmpRoot, ".claude", "projects"));
    expect(r.upserted).toBe(1);
    expect(r.skipped_invalid).toBe(0); // .meta.json is silently skipped
  });
});

describe("syncSubagents — parallel Task linkage (the review #2 case)", () => {
  test("two parallel subagents claim distinct parent tool_use_ids", async () => {
    // Two Task dispatches at t and t+1ms in the parent
    insertParentToolUse({ parentSessionId: "P", toolUseId: "toolu_A", timestamp: "2026-01-01T00:00:00.000Z" });
    insertParentToolUse({ parentSessionId: "P", toolUseId: "toolu_B", timestamp: "2026-01-01T00:00:00.001Z" });

    // Two subagents starting at t+5ms and t+8ms
    createSubagentFile({
      projectDir: "-foo",
      parentSessionId: "P",
      agentId: "aaaa11111111aaaa1",
      events: [{ type: "user", timestamp: "2026-01-01T00:00:00.005Z" }],
    });
    createSubagentFile({
      projectDir: "-foo",
      parentSessionId: "P",
      agentId: "bbbb22222222bbbb2",
      events: [{ type: "user", timestamp: "2026-01-01T00:00:00.008Z" }],
    });

    await syncSubagents(db, join(tmpRoot, ".claude", "projects"));

    const rows = db.query(`SELECT agent_id, parent_tool_use_id FROM subagent_sessions ORDER BY agent_id`).all() as Array<{ agent_id: string; parent_tool_use_id: string }>;
    const aLink = rows.find((r) => r.agent_id === "aaaa11111111aaaa1")!.parent_tool_use_id;
    const bLink = rows.find((r) => r.agent_id === "bbbb22222222bbbb2")!.parent_tool_use_id;

    // Each subagent must claim a distinct tool_use_id, no double-binding
    expect(aLink).not.toBeNull();
    expect(bLink).not.toBeNull();
    expect(aLink).not.toBe(bLink);
    // Earlier subagent (5ms) gets the earlier tool_use (0ms) — nearest match
    expect(aLink).toBe("toolu_A");
    expect(bLink).toBe("toolu_B");
  });
});

describe("syncSubagents — idempotency + mtime-skip", () => {
  test("re-running with no file changes leaves rows identical and skips work", async () => {
    const path = createSubagentFile({
      projectDir: "-foo",
      parentSessionId: "P",
      agentId: "cccc33333333cccc3",
      agentType: "Explore",
      events: [
        { type: "user", timestamp: "2026-01-01T00:00:00Z", message: { role: "user", content: "x" } },
      ],
    });
    fixedMtime(path, new Date("2026-01-01T00:00:00Z"));

    const r1 = await syncSubagents(db, join(tmpRoot, ".claude", "projects"));
    expect(r1.upserted).toBe(1);
    expect(r1.skipped_unchanged).toBe(0);

    const before = db.query(`SELECT * FROM subagent_sessions WHERE agent_id = ?`).get("cccc33333333cccc3");

    const r2 = await syncSubagents(db, join(tmpRoot, ".claude", "projects"));
    expect(r2.upserted).toBe(0);
    expect(r2.skipped_unchanged).toBe(1);

    const after = db.query(`SELECT * FROM subagent_sessions WHERE agent_id = ?`).get("cccc33333333cccc3");
    // synced_at can move forward but everything else is identical
    expect(after).toEqual(before);
  });

  test("file modified after first sync is re-parsed", async () => {
    const path = createSubagentFile({
      projectDir: "-foo",
      parentSessionId: "P",
      agentId: "dddd44444444dddd4",
      events: [{ type: "user", timestamp: "2026-01-01T00:00:00Z", message: { role: "user", content: "v1" } }],
    });
    fixedMtime(path, new Date("2026-01-01T00:00:00Z"));
    await syncSubagents(db, join(tmpRoot, ".claude", "projects"));

    const r1 = db.query(`SELECT description FROM subagent_sessions WHERE agent_id = ?`).get("dddd44444444dddd4") as { description: string | null };
    expect(r1.description).toBe("v1");

    // Rewrite the file with new content + advance mtime
    writeFileSync(
      path,
      makeAgentJsonl([
        { type: "user", timestamp: "2026-01-01T00:00:00Z", message: { role: "user", content: "v2 changed!" } },
      ]),
    );
    fixedMtime(path, new Date("2026-01-01T00:01:00Z"));

    const r2 = await syncSubagents(db, join(tmpRoot, ".claude", "projects"));
    expect(r2.upserted).toBe(1);
    expect(r2.skipped_unchanged).toBe(0);
    const r3 = db.query(`SELECT description FROM subagent_sessions WHERE agent_id = ?`).get("dddd44444444dddd4") as { description: string };
    expect(r3.description).toBe("v2 changed!");
  });
});

describe("parseSubagentFile — direct unit tests", () => {
  test("rejects filenames that don't match the regex", async () => {
    const dir = join(tmpRoot, ".claude", "projects", "x", "y", "subagents");
    mkdirSync(dir, { recursive: true });
    const badPath = join(dir, "agent-NOT_HEX.jsonl");
    writeFileSync(badPath, '{"type":"user","timestamp":"2026-01-01T00:00:00Z"}\n');
    expect(await parseSubagentFile(badPath, "PARENT", 0)).toBeNull();
  });

  test("model is captured from first assistant message", async () => {
    const dir = join(tmpRoot, ".claude", "projects", "x", "y", "subagents");
    mkdirSync(dir, { recursive: true });
    const path = join(dir, "agent-deadbeef00000000.jsonl");
    writeFileSync(
      path,
      makeAgentJsonl([
        { type: "user", timestamp: "2026-01-01T00:00:00Z", message: { role: "user", content: "x" } },
        { type: "assistant", timestamp: "2026-01-01T00:00:01Z", message: { role: "assistant", model: "claude-sonnet-4-6-20251010", content: [], usage: { input_tokens: 5, output_tokens: 5 } } },
      ]),
    );
    const r = await parseSubagentFile(path, "P", 1234);
    expect(r).not.toBeNull();
    expect(r!.model).toBe("claude-sonnet-4-6-20251010");
    expect(r!.cost_usd).toBeGreaterThan(0);
  });

  test("cost_usd null when model is unknown", async () => {
    const dir = join(tmpRoot, ".claude", "projects", "x", "y", "subagents");
    mkdirSync(dir, { recursive: true });
    const path = join(dir, "agent-cafebabe00000000.jsonl");
    writeFileSync(
      path,
      makeAgentJsonl([
        { type: "assistant", timestamp: "2026-01-01T00:00:01Z", message: { role: "assistant", model: "claude-experimental-future", content: [], usage: { input_tokens: 5, output_tokens: 5 } } },
      ]),
    );
    const r = await parseSubagentFile(path, "P", 0);
    expect(r!.cost_usd).toBeNull();
  });

  test("file_mtime_ms is preserved on the rollup", async () => {
    const dir = join(tmpRoot, ".claude", "projects", "x", "y", "subagents");
    mkdirSync(dir, { recursive: true });
    const path = join(dir, "agent-1234567890abcdef0.jsonl");
    writeFileSync(path, makeAgentJsonl([{ type: "user", timestamp: "2026-01-01T00:00:00Z" }]));
    const r = await parseSubagentFile(path, "P", 7777);
    expect(r!.file_mtime_ms).toBe(7777);
  });
});

// Pure-function tests for the timestamp-matching algorithm. No DB, no
// filesystem — these exercise assignParentToolUseIds in isolation so the
// collision and ordering edge cases are directly testable.
describe("assignParentToolUseIds — pure function", () => {
  test("happy path: 1 subagent + 1 parent tool_use within window → assigned", () => {
    const subagents: SubagentRecord[] = [
      { agent_id: "a1", started_at: "2026-01-01T00:00:00.005Z" },
    ];
    const parentToolUses: ParentToolUse[] = [
      { tool_use_id: "toolu_X", timestamp: "2026-01-01T00:00:00.000Z" },
    ];
    expect(assignParentToolUseIds(subagents, parentToolUses)).toEqual([
      { agent_id: "a1", parent_tool_use_id: "toolu_X" },
    ]);
  });

  test("collision: 2 subagents within 2s + 2 parents → unique binding, no double-bind", () => {
    const subagents: SubagentRecord[] = [
      { agent_id: "a1", started_at: "2026-01-01T00:00:00.005Z" },
      { agent_id: "a2", started_at: "2026-01-01T00:00:00.008Z" },
    ];
    const parentToolUses: ParentToolUse[] = [
      { tool_use_id: "toolu_A", timestamp: "2026-01-01T00:00:00.000Z" },
      { tool_use_id: "toolu_B", timestamp: "2026-01-01T00:00:00.001Z" },
    ];
    const result = assignParentToolUseIds(subagents, parentToolUses);
    const links = result.map((assignment) => assignment.parent_tool_use_id);
    expect(new Set(links).size).toBe(2);
    expect(links).not.toContain(null);
    // Sequential zip: earliest subagent claims earliest tool_use.
    const byAgent = new Map(
      result.map((assignment) => [
        assignment.agent_id,
        assignment.parent_tool_use_id,
      ]),
    );
    expect(byAgent.get("a1")).toBe("toolu_A");
    expect(byAgent.get("a2")).toBe("toolu_B");
  });

  test("no-match: subagent 10s after all parents → null assignment, no crash", () => {
    const subagents: SubagentRecord[] = [
      { agent_id: "a1", started_at: "2026-01-01T00:00:10.000Z" },
    ];
    const parentToolUses: ParentToolUse[] = [
      { tool_use_id: "toolu_X", timestamp: "2026-01-01T00:00:00.000Z" },
    ];
    expect(assignParentToolUseIds(subagents, parentToolUses)).toEqual([
      { agent_id: "a1", parent_tool_use_id: null },
    ]);
  });

  test("many-to-one guard: 2 subagents, 1 parent → exactly 1 wins (the earliest)", () => {
    const subagents: SubagentRecord[] = [
      { agent_id: "a1", started_at: "2026-01-01T00:00:00.005Z" },
      { agent_id: "a2", started_at: "2026-01-01T00:00:00.010Z" },
    ];
    const parentToolUses: ParentToolUse[] = [
      { tool_use_id: "toolu_X", timestamp: "2026-01-01T00:00:00.000Z" },
    ];
    const result = assignParentToolUseIds(subagents, parentToolUses);
    const bound = result.filter(
      (assignment) => assignment.parent_tool_use_id !== null,
    );
    expect(bound).toHaveLength(1);
    expect(bound[0]!.parent_tool_use_id).toBe("toolu_X");
    expect(bound[0]!.agent_id).toBe("a1");
  });

  test("order independence: shuffled inputs produce the same assignment set", () => {
    const subagents: SubagentRecord[] = [
      { agent_id: "a1", started_at: "2026-01-01T00:00:00.005Z" },
      { agent_id: "a2", started_at: "2026-01-01T00:00:00.008Z" },
      { agent_id: "a3", started_at: "2026-01-01T00:00:00.012Z" },
    ];
    const parentToolUses: ParentToolUse[] = [
      { tool_use_id: "toolu_A", timestamp: "2026-01-01T00:00:00.000Z" },
      { tool_use_id: "toolu_B", timestamp: "2026-01-01T00:00:00.001Z" },
      { tool_use_id: "toolu_C", timestamp: "2026-01-01T00:00:00.003Z" },
    ];
    const refSet = new Set(
      assignParentToolUseIds(subagents, parentToolUses).map(
        (assignment) =>
          `${assignment.agent_id}:${assignment.parent_tool_use_id}`,
      ),
    );
    const reversedSet = new Set(
      assignParentToolUseIds(
        [...subagents].reverse(),
        [...parentToolUses].reverse(),
      ).map(
        (assignment) =>
          `${assignment.agent_id}:${assignment.parent_tool_use_id}`,
      ),
    );
    expect(reversedSet).toEqual(refSet);
    expect(refSet.has("a1:toolu_A")).toBe(true);
    expect(refSet.has("a2:toolu_B")).toBe(true);
    expect(refSet.has("a3:toolu_C")).toBe(true);
  });

  test("empty inputs → empty result", () => {
    expect(assignParentToolUseIds([], [])).toEqual([]);
  });

  test("subagent with null started_at → null assignment, no crash", () => {
    const result = assignParentToolUseIds(
      [{ agent_id: "a1", started_at: null }],
      [{ tool_use_id: "toolu_X", timestamp: "2026-01-01T00:00:00.000Z" }],
    );
    expect(result).toEqual([{ agent_id: "a1", parent_tool_use_id: null }]);
  });

  test("SUBAGENT_MATCH_WINDOW_MS is 2000", () => {
    expect(SUBAGENT_MATCH_WINDOW_MS).toBe(2000);
  });
});
