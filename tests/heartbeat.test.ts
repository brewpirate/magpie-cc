import { describe, test, expect } from "bun:test";
import { newMemoryDb } from "../src/db";
import { processHeartbeatLine } from "../src/lib/heartbeat";
import { randomUUID } from "crypto";

describe("processHeartbeatLine", () => {
  test("inserts DECISION into ops_decisions", () => {
    const db = newMemoryDb();
    const sid = randomUUID();
    processHeartbeatLine(db, sid, "DECISION: Should I refactor the auth module?");
    const rows = db.prepare(`SELECT * FROM ops_decisions WHERE session_id=?`).all(sid) as Array<{ prompt: string; status: string }>;
    expect(rows.length).toBe(1);
    expect(rows[0]!.prompt).toBe("Should I refactor the auth module?");
    expect(rows[0]!.status).toBe("pending");
  });

  test("inserts INBOX message", () => {
    const db = newMemoryDb();
    const sid = randomUUID();
    processHeartbeatLine(db, sid, "INBOX: Build complete, 3 tests failed");
    const rows = db.prepare(`SELECT * FROM ops_inbox WHERE session_id=?`).all(sid) as Array<{ body: string; read: number }>;
    expect(rows.length).toBe(1);
    expect(rows[0]!.body).toBe("Build complete, 3 tests failed");
    expect(rows[0]!.read).toBe(0);
  });

  test("INSERT OR IGNORE deduplicates DECISION on same prompt", () => {
    const db = newMemoryDb();
    const sid = randomUUID();
    processHeartbeatLine(db, sid, "DECISION: proceed with migration?");
    processHeartbeatLine(db, sid, "DECISION: proceed with migration?");
    const rows = db.prepare(`SELECT * FROM ops_decisions WHERE session_id=?`).all(sid);
    expect(rows.length).toBe(1);
  });

  test("INSERT OR IGNORE deduplicates INBOX on same body", () => {
    const db = newMemoryDb();
    const sid = randomUUID();
    processHeartbeatLine(db, sid, "INBOX: done");
    processHeartbeatLine(db, sid, "INBOX: done");
    const rows = db.prepare(`SELECT * FROM ops_inbox WHERE session_id=?`).all(sid);
    expect(rows.length).toBe(1);
  });

  test("ignores non-matching lines", () => {
    const db = newMemoryDb();
    const sid = randomUUID();
    processHeartbeatLine(db, sid, "some random output line");
    processHeartbeatLine(db, sid, "  DECISION without colon");
    const decisions = db.prepare(`SELECT COUNT(*) AS n FROM ops_decisions WHERE session_id=?`).get(sid) as { n: number };
    expect(decisions.n).toBe(0);
  });

  test("trims whitespace from prompt and body", () => {
    const db = newMemoryDb();
    const sid = randomUUID();
    processHeartbeatLine(db, sid, "DECISION:   lots of spaces   ");
    const row = db.prepare(`SELECT prompt FROM ops_decisions WHERE session_id=?`).get(sid) as { prompt: string };
    expect(row.prompt).toBe("lots of spaces");
  });
});
