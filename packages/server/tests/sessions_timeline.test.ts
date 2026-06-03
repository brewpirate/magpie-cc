import { describe, test, expect } from "bun:test";
import { newMemoryDb } from "../db";
import { sessionsRouter } from "../routes/sessions";
import type { Database } from "bun:sqlite";
import { noopDispatcher, expectRowValidationError } from "./helpers";

const SID = "11111111-2222-3333-4444-555555555555";
const NOW = "2026-04-30T10:00:00.000Z";

function seedSession(db: Database, opts: { started_at?: string | null; ended_at?: string | null } = {}): void {
  db.prepare(`
    INSERT INTO sessions (session_id, source, started_at, ended_at, synced_at)
    VALUES (?, 'ide', ?, ?, ?)
  `).run(SID, opts.started_at === undefined ? NOW : opts.started_at, opts.ended_at ?? null, NOW);
}

function insertTool(db: Database, args: { tool_use_id: string; tool_name: string; timestamp: string; duration_ms?: number | null; error?: string | null }): void {
  db.prepare(`
    INSERT INTO tool_calls (session_id, tool_use_id, tool_name, timestamp, duration_ms, error)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(SID, args.tool_use_id, args.tool_name, args.timestamp, args.duration_ms ?? null, args.error ?? null);
}

function insertSubagent(db: Database, args: { agent_id: string; parent_tool_use_id: string | null; agent_type?: string | null; description?: string | null; total_tokens?: number }): void {
  db.prepare(`
    INSERT INTO subagent_sessions (
      agent_id, parent_session_id, parent_tool_use_id, agent_type, description,
      total_tokens, jsonl_path, synced_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    args.agent_id, SID, args.parent_tool_use_id, args.agent_type ?? null,
    args.description ?? null, args.total_tokens ?? 0, "/tmp/x.jsonl", NOW,
  );
}

async function get(app: ReturnType<typeof sessionsRouter>, path: string): Promise<Response> {
  return app.fetch(new Request(`http://localhost${path}`));
}

// The GET /:id/timeline response. Lanes/markers are optional because each test
// asserts on the subset it cares about; declared once so the per-test
// `(await res.json()) as { … }` casts collapse to one shape and a lane rename
// surfaces in a single place.
type TimelineResponse = {
  main_lane?: Array<{ tool_use_id: string }>;
  agent_lanes?: Array<{
    tool_use_id?: string;
    label?: string;
    agent_type?: string | null;
    agent_id?: string | null;
    token_cost?: number | null;
  }>;
  skill_markers?: Array<{ tool_use_id: string; skill_name: string | null }>;
  error_markers?: Array<{ tool_use_id: string; message: string }>;
  ended_ms?: number | null;
  duration_ms?: number;
};

// The GET /:id session-detail response (fork lineage + lineage summary). Fields
// optional for the same reason as {@link TimelineResponse}.
type SessionDetailResponse = {
  forked_from?: {
    session_id: string;
    message_uuid: string;
    root_exists: boolean;
  } | null;
  lineage_summary?: {
    ancestor_count: number;
    descendant_count: number;
    max_depth: number;
  };
  branches?: Array<{ session_id: string; nested_count: number }>;
};

// Fetch a GET /:id/timeline response, assert the 200, and return the parsed
// body. Replaces the `get(app, …) + expect(200) + (await res.json()) as { … }`
// block the timeline tests repeat.
async function fetchTimeline(
  app: ReturnType<typeof sessionsRouter>,
  sessionId: string,
): Promise<TimelineResponse> {
  const res = await get(app, `/${sessionId}/timeline`);
  expect(res.status).toBe(200);
  return (await res.json()) as TimelineResponse;
}

// Extract the tool_use_id of each entry in a timeline lane. Replaces the
// repeated `lane.map((e) => e.tool_use_id)` projection the lane-dispatch and
// error-marker tests use when comparing lane membership.
function toolIds(lane: Array<{ tool_use_id?: string }> | undefined): string[] {
  return (lane ?? []).map((entry) => entry.tool_use_id!)
}

// Fetch a session timeline, assert it has exactly one agent lane, and return
// that lane. Replaces the `fetchTimeline + expect(agent_lanes).toHaveLength(1)
// + agent_lanes[0]` preamble the matched / unmatched subagent-join tests share.
async function fetchSingleAgentLane(
  app: ReturnType<typeof sessionsRouter>,
  sessionId: string,
): Promise<NonNullable<TimelineResponse["agent_lanes"]>[number]> {
  const body = await fetchTimeline(app, sessionId);
  expect(body.agent_lanes).toHaveLength(1);
  return body.agent_lanes![0]!;
}

// Fetch a GET /:id session-detail response, assert the 200, and return the
// parsed body. Replaces the `get(app, /:id) + expect(200) + (await res.json())
// as { forked_from | lineage_summary … }` block the lineage tests repeat.
async function fetchSessionDetail(
  app: ReturnType<typeof sessionsRouter>,
  sessionId: string,
): Promise<SessionDetailResponse> {
  const res = await get(app, `/${sessionId}`);
  expect(res.status).toBe(200);
  return (await res.json()) as SessionDetailResponse;
}

describe("GET /:id/timeline", () => {
  test("400 on invalid uuid", async () => {
    const db = newMemoryDb();
    const app = sessionsRouter(db, noopDispatcher());
    const res = await get(app, "/not-a-uuid/timeline");
    expect(res.status).toBe(400);
  });

  test("404 on unknown session", async () => {
    const db = newMemoryDb();
    const app = sessionsRouter(db, noopDispatcher());
    const res = await get(app, `/${SID}/timeline`);
    expect(res.status).toBe(404);
  });

  test("422 when started_at is null (avoid bogus zero anchor)", async () => {
    const db = newMemoryDb();
    seedSession(db, { started_at: null });
    const app = sessionsRouter(db, noopDispatcher());
    const res = await get(app, `/${SID}/timeline`);
    expect(res.status).toBe(422);
  });

  test("500 when started_at is malformed (z.iso.datetime contract rejects)", async () => {
    // Previously returned 422 via the route's `Date.parse → NaN` fallback,
    // back when `SessionTimelineWindowRowSchema.started_at` was the
    // permissive `z.string().nullable()`. Under #238's z.iso.datetime()
    // migration the empty string fails Zod validation at the query
    // boundary, well before the route's Date.parse check runs — bad DB
    // data now surfaces as a 500 (caught by the outer catch), matching
    // the contract every other "row validation failed" path in this file.
    const db = newMemoryDb();
    seedSession(db, { started_at: "" });
    const app = sessionsRouter(db, noopDispatcher());
    const res = await get(app, `/${SID}/timeline`);
    expect(res.status).toBe(500);
  });

  test("500 when a tool_calls row has malformed timestamp (z.iso.datetime contract)", async () => {
    // `timestamp` is `z.iso.datetime()` in the row schema (migrated from `z.string()`),
    // so a non-ISO value fails the array parse and the timeline route surfaces
    // it as 500 — matching the existing strict-contract behavior for bad
    // duration_ms below. Production ingest writes timestamps via
    // `new Date().toISOString()`, so this case should not occur in practice.
    const db = newMemoryDb();
    seedSession(db);
    insertTool(db, { tool_use_id: "tu_good", tool_name: "Bash", timestamp: "2026-04-30T10:00:01Z", duration_ms: 100 });
    insertTool(db, { tool_use_id: "tu_bad", tool_name: "Bash", timestamp: "not-a-date", duration_ms: 100 });
    const app = sessionsRouter(db, noopDispatcher());
    const res = await get(app, `/${SID}/timeline`);
    await expectRowValidationError({ response: res, table: "tool_calls" });
  });

  test("lane dispatch: Agent/Task → agent_lanes, Skill → skill_markers, others → main_lane", async () => {
    const db = newMemoryDb();
    seedSession(db, { ended_at: "2026-04-30T10:01:00.000Z" });
    insertTool(db, { tool_use_id: "tu_bash", tool_name: "Bash", timestamp: "2026-04-30T10:00:05Z", duration_ms: 200 });
    insertTool(db, { tool_use_id: "tu_agent", tool_name: "Agent", timestamp: "2026-04-30T10:00:10Z", duration_ms: 5000 });
    insertTool(db, { tool_use_id: "tu_task", tool_name: "Task", timestamp: "2026-04-30T10:00:15Z", duration_ms: 3000 });
    insertTool(db, { tool_use_id: "tu_skill", tool_name: "Skill", timestamp: "2026-04-30T10:00:20Z" });

    const app = sessionsRouter(db, noopDispatcher());
    const body = await fetchTimeline(app, SID);
    expect(toolIds(body.main_lane)).toEqual(["tu_bash"]);
    expect(toolIds(body.agent_lanes).sort()).toEqual(["tu_agent", "tu_task"]);
    expect(toolIds(body.skill_markers)).toEqual(["tu_skill"]);
    // skill_name nullable contract: tool_calls doesn't store input, so null is honest
    expect(body.skill_markers![0]!.skill_name).toBeNull();
  });

  test("error rows duplicate into error_markers AND remain in their primary lane", async () => {
    const db = newMemoryDb();
    seedSession(db, { ended_at: "2026-04-30T10:01:00.000Z" });
    insertTool(db, { tool_use_id: "tu_main_err", tool_name: "Bash", timestamp: "2026-04-30T10:00:05Z", error: "boom" });
    insertTool(db, { tool_use_id: "tu_agent_err", tool_name: "Agent", timestamp: "2026-04-30T10:00:10Z", duration_ms: 1000, error: "agent boom" });

    const app = sessionsRouter(db, noopDispatcher());
    const body = await fetchTimeline(app, SID);
    expect(toolIds(body.main_lane)).toEqual(["tu_main_err"]);
    expect(toolIds(body.agent_lanes)).toEqual(["tu_agent_err"]);
    expect(toolIds(body.error_markers).sort()).toEqual(["tu_agent_err", "tu_main_err"]);
    expect(body.error_markers!.find((e) => e.tool_use_id === "tu_main_err")!.message).toBe("boom");
  });

  test("subagent join: matched parent_tool_use_id populates label/agent_type/agent_id/token_cost", async () => {
    const db = newMemoryDb();
    seedSession(db, { ended_at: "2026-04-30T10:01:00.000Z" });
    insertTool(db, { tool_use_id: "tu_agent_match", tool_name: "Agent", timestamp: "2026-04-30T10:00:10Z", duration_ms: 5000 });
    insertSubagent(db, {
      agent_id: "abc1234567890abcd",
      parent_tool_use_id: "tu_agent_match",
      agent_type: "Explore",
      description: "investigate auth flow",
      total_tokens: 4321,
    });
    const app = sessionsRouter(db, noopDispatcher());
    const lane = await fetchSingleAgentLane(app, SID);
    expect(lane.label).toBe("investigate auth flow");
    expect(lane.agent_type).toBe("Explore");
    expect(lane.agent_id).toBe("abc1234567890abcd");
    expect(lane.token_cost).toBe(4321);
  });

  test("subagent join: unmatched Agent tool gets explicit unsynced label, nullable fields null", async () => {
    const db = newMemoryDb();
    seedSession(db, { ended_at: "2026-04-30T10:01:00.000Z" });
    insertTool(db, { tool_use_id: "tu_orphan", tool_name: "Agent", timestamp: "2026-04-30T10:00:10Z", duration_ms: 5000 });
    const app = sessionsRouter(db, noopDispatcher());
    const lane = await fetchSingleAgentLane(app, SID);
    expect(lane.label).toBe("agent (unsynced)");
    expect(lane.agent_type).toBeNull();
    expect(lane.agent_id).toBeNull();
    expect(lane.token_cost).toBeNull();
  });

  test("running session (ended_at null) computes positive duration from now()", async () => {
    const db = newMemoryDb();
    seedSession(db, { started_at: new Date(Date.now() - 60_000).toISOString(), ended_at: null });
    const app = sessionsRouter(db, noopDispatcher());
    const body = await fetchTimeline(app, SID);
    expect(body.ended_ms).toBeNull();
    expect(body.duration_ms!).toBeGreaterThan(0);
  });

  test("500 when a tool_calls row has duration_ms as non-numeric text", async () => {
    const db = newMemoryDb();
    seedSession(db, { ended_at: "2026-04-30T10:01:00.000Z" });
    // duration_ms is INTEGER affinity; non-numeric text fails to convert and
    // gets stored as TEXT, which ToolCallSchema (z.number().nullable()) rejects.
    db.prepare(`
      INSERT INTO tool_calls (session_id, tool_use_id, tool_name, timestamp, duration_ms, error)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(SID, "tu_bad", "Bash", "2026-04-30T10:00:01Z", "not_a_number" as unknown as number, null);

    const app = sessionsRouter(db, noopDispatcher());
    const res = await get(app, `/${SID}/timeline`);
    await expectRowValidationError({ response: res, table: "tool_calls" });
  });
});

describe("GET / (sessions list)", () => {
  test("500 when a sessions row has total_tokens as a non-number", async () => {
    const db = newMemoryDb();
    // total_tokens is INTEGER affinity; non-numeric text gets stored as TEXT
    // and bun:sqlite returns it as a string, which SessionSchema rejects.
    // started_at must be recent to land inside the default 30d range filter.
    const recent = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    db.prepare(`
      INSERT INTO sessions (session_id, source, started_at, total_tokens, synced_at)
      VALUES (?, 'ide', ?, ?, ?)
    `).run(SID, recent, "not_a_number" as unknown as number, NOW);

    const app = sessionsRouter(db, noopDispatcher());
    const res = await get(app, "/");
    await expectRowValidationError({ response: res, table: "sessions" });
  });
});

describe("GET /:id/subagents", () => {
  test("500 when a subagent_sessions row has event_count as a non-number", async () => {
    const db = newMemoryDb();
    seedSession(db);
    db.prepare(`
      INSERT INTO subagent_sessions (
        agent_id, parent_session_id, parent_tool_use_id, agent_type, description,
        event_count, jsonl_path, synced_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      "abc",
      SID,
      null,
      null,
      null,
      "not_a_number" as unknown as number,
      "/tmp/x.jsonl",
      NOW,
    );

    const app = sessionsRouter(db, noopDispatcher());
    const res = await get(app, `/${SID}/subagents`);
    await expectRowValidationError({ response: res, table: "subagent_sessions" });
  });
});

describe("GET /:id — fork lineage (#175)", () => {
  const ROOT_ID = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
  const BRANCH_ID = "ffffffff-eeee-dddd-cccc-bbbbbbbbbbbb";
  const MSG_UUID = "msg-cut-uuid-12345";

  function seedRow(db: Database, opts: {
    sid: string;
    forkedFromSessionId?: string | null;
    forkedFromMessageUuid?: string | null;
  }): void {
    db.prepare(`
      INSERT INTO sessions (
        session_id, source, started_at, synced_at,
        forked_from_session_id, forked_from_message_uuid
      ) VALUES (?, 'ide', ?, ?, ?, ?)
    `).run(
      opts.sid,
      NOW,
      NOW,
      opts.forkedFromSessionId ?? null,
      opts.forkedFromMessageUuid ?? null,
    );
  }

  // Seed BRANCH_ID as a fork of ROOT_ID, fetch its detail, and assert the
  // forked_from provenance block. Replaces the seed-branch + fetch + toEqual
  // block shared by the root_exists true/false tests — they encode the same
  // knowledge (branch provenance points back to ROOT_ID/MSG_UUID) and differ
  // only in whether the root row still exists.
  async function expectBranchForkedFromRoot(
    db: Database,
    args: { rootExists: boolean },
  ): Promise<void> {
    const app = sessionsRouter(db, noopDispatcher());
    const body = await fetchSessionDetail(app, BRANCH_ID);
    expect(body.forked_from).toEqual({
      session_id: ROOT_ID,
      message_uuid: MSG_UUID,
      root_exists: args.rootExists,
    });
  }

  test("forked_from.root_exists is true when the parent row exists", async () => {
    const db = newMemoryDb();
    seedRow(db, { sid: ROOT_ID });
    seedRow(db, {
      sid: BRANCH_ID,
      forkedFromSessionId: ROOT_ID,
      forkedFromMessageUuid: MSG_UUID,
    });
    await expectBranchForkedFromRoot(db, { rootExists: true });
  });

  test("forked_from.root_exists is false when the parent row was cleaned up", async () => {
    // Reproduce the 30-day-retention scenario: branch row points at a
    // session id that no longer has a row in `sessions`. The detail route
    // must surface this so the dashboard renders "(no longer available)"
    // instead of a broken link.
    const db = newMemoryDb();
    seedRow(db, {
      sid: BRANCH_ID,
      forkedFromSessionId: ROOT_ID,
      forkedFromMessageUuid: MSG_UUID,
    });
    await expectBranchForkedFromRoot(db, { rootExists: false });
  });

  // Seed a single root session row and fetch its detail. Replaces the
  // newMemoryDb + seedRow(ROOT_ID) + fetchSessionDetail(ROOT_ID) setup shared
  // by the "no provenance" and "no lineage" tests — both exercise a lone root
  // with no fork relationships.
  async function seedRootAndFetchDetail(): Promise<SessionDetailResponse> {
    const db = newMemoryDb();
    seedRow(db, { sid: ROOT_ID });
    const app = sessionsRouter(db, noopDispatcher());
    return fetchSessionDetail(app, ROOT_ID);
  }

  test("forked_from is null for a root session (no provenance)", async () => {
    const body = await seedRootAndFetchDetail();
    expect(body.forked_from).toBeNull();
  });

  test("lineage_summary computes ancestor / descendant counts + max depth (#180)", async () => {
    // Build a 3-level chain:
    //   root → mid → leafA, leafB
    //                leafA → grandchild
    // For `mid`: ancestors = 1 (root), descendants = 3 (leafA, leafB,
    // grandchild), max depth = 2 (grandchild is 2 levels below mid),
    // leafA.nested_count = 1, leafB.nested_count = 0.
    const ROOT = "11111111-1111-1111-1111-111111111111";
    const MID = "22222222-2222-2222-2222-222222222222";
    const LEAF_A = "33333333-3333-3333-3333-333333333333";
    const LEAF_B = "44444444-4444-4444-4444-444444444444";
    const GRANDCHILD = "55555555-5555-5555-5555-555555555555";
    const db = newMemoryDb();
    seedRow(db, { sid: ROOT });
    seedRow(db, {
      sid: MID,
      forkedFromSessionId: ROOT,
      forkedFromMessageUuid: "msg-root-mid",
    });
    seedRow(db, {
      sid: LEAF_A,
      forkedFromSessionId: MID,
      forkedFromMessageUuid: "msg-mid-leafA",
    });
    seedRow(db, {
      sid: LEAF_B,
      forkedFromSessionId: MID,
      forkedFromMessageUuid: "msg-mid-leafB",
    });
    seedRow(db, {
      sid: GRANDCHILD,
      forkedFromSessionId: LEAF_A,
      forkedFromMessageUuid: "msg-leafA-grand",
    });

    const app = sessionsRouter(db, noopDispatcher());
    const body = await fetchSessionDetail(app, MID);

    expect(body.lineage_summary).toEqual({
      ancestor_count: 1,
      descendant_count: 3,
      max_depth: 2,
    });
    const leafA = body.branches!.find((b) => b.session_id === LEAF_A);
    const leafB = body.branches!.find((b) => b.session_id === LEAF_B);
    expect(leafA?.nested_count).toBe(1);
    expect(leafB?.nested_count).toBe(0);
  });

  test("lineage_summary is all zeros for a session with no lineage (#180)", async () => {
    const body = await seedRootAndFetchDetail();
    expect(body.lineage_summary).toEqual({
      ancestor_count: 0,
      descendant_count: 0,
      max_depth: 0,
    });
  });
});

describe("GET /live", () => {
  test("500 when a live session row has total_tokens as a non-number", async () => {
    const db = newMemoryDb();
    db.prepare(`
      INSERT INTO sessions (session_id, source, total_tokens, started_at, ended_at, synced_at)
      VALUES (?, 'ide', ?, ?, ?, ?)
    `).run(
      SID,
      "not_a_number" as unknown as number,
      // ended_at in the future → row qualifies for /live's window
      new Date(Date.now() - 60_000).toISOString(),
      new Date(Date.now() + 60_000).toISOString(),
      NOW,
    );
    const app = sessionsRouter(db, noopDispatcher());
    const res = await get(app, "/live");
    await expectRowValidationError({ response: res, table: "live sessions" });
  });
});
