import { describe, test, expect, beforeEach } from "bun:test";
import type { Database } from "bun:sqlite";
import { newMemoryDb, initSchema } from "../db";

let db: Database;
beforeEach(() => { db = newMemoryDb(); });

describe("schema init", () => {
  test("all core tables exist", () => {
    const tables = (db.query("SELECT name FROM sqlite_master WHERE type='table'").all() as Array<{name:string}>).map(r=>r.name);
    for (const t of ["sessions","token_usage","tool_calls","otel_events","otel_metrics","skills","system_state","jsonl_offsets"]) {
      expect(tables).toContain(t);
    }
  });

  test("init is idempotent (no error on second call)", () => {
    expect(() => initSchema(db)).not.toThrow();
  });

  test("records the latest schema_version after first initSchema", () => {
    // Confirms versioned-migrate adoption: zqlite.migrate stamps every
    // applied migration in schema_version. The exact MAX(version) tracks
    // the highest version registered in db.ts; bump alongside new
    // migrations.
    const row = db
      .prepare("SELECT MAX(version) AS version FROM schema_version")
      .get() as { version: number };
    expect(row.version).toBe(15);
  });

  test("second initSchema call stamps each migration exactly once", () => {
    // Idempotency at the migration layer — already-applied versions are
    // skipped, so the version-row count equals the number of registered
    // migrations regardless of how many times initSchema runs.
    initSchema(db);
    initSchema(db);
    const row = db
      .prepare("SELECT COUNT(*) AS count FROM schema_version")
      .get() as { count: number };
    expect(row.count).toBe(15);
  });

  test("migration 005 adds last_event_ts and backfills from ended_at without clobbering", () => {
    // Issue #154. The migration is intentionally minimal — it copies the
    // legacy MAX-ts value into last_event_ts but leaves ended_at alone (the
    // resync script is responsible for restoring true-end semantics). This
    // test pins both halves of that contract.
    //
    // Setup: pretend the DB is pre-migration-005 by clearing the version
    // rows from 5 upward (migrate uses MAX(version) as the gate, so leaving
    // any later version present would short-circuit re-runs of 5), dropping
    // the column, and inserting a row with the old shape.
    db.exec("DELETE FROM schema_version WHERE version >= 5");
    // SQLite cannot drop columns in older versions; recreate the table
    // without last_event_ts to simulate the pre-migration state.
    db.exec("ALTER TABLE sessions DROP COLUMN last_event_ts");
    const preMigrationCols = db
      .prepare("PRAGMA table_info(sessions)")
      .all() as Array<{ name: string }>;
    expect(preMigrationCols.find((c) => c.name === "last_event_ts")).toBeUndefined();

    db.prepare(`
      INSERT INTO sessions (session_id, source, cwd, started_at, ended_at, synced_at)
      VALUES (?, 'ide', '/tmp/x', '2024-01-01T10:00:00.000Z', '2024-01-01T10:05:00.000Z', '2024-01-01T10:05:01.000Z')
    `).run("legacy-row");

    initSchema(db);

    const cols = db
      .prepare("PRAGMA table_info(sessions)")
      .all() as Array<{ name: string; type: string }>;
    const lastEventTsCol = cols.find((c) => c.name === "last_event_ts");
    expect(lastEventTsCol).toMatchObject({ type: "TEXT" });

    const row = db
      .prepare("SELECT ended_at, last_event_ts FROM sessions WHERE session_id = ?")
      .get("legacy-row") as { ended_at: string; last_event_ts: string };
    expect(row.last_event_ts).toBe("2024-01-01T10:05:00.000Z");
    // ended_at must NOT be cleared by the migration (per V1 review — the
    // resync script handles that explicitly to avoid heuristically nulling
    // a legitimate claude -p end).
    expect(row.ended_at).toBe("2024-01-01T10:05:00.000Z");
  });

  test("migration 013 re-adds accounts.credentials on a DB stuck without it", () => {
    // Reproduces the dev-DB state where migration 010 was applied in its
    // pre-credentials-pivot form: an accounts table at a recorded version but
    // missing the `credentials` column. Migration 013 must heal it.
    db.exec("DELETE FROM schema_version WHERE version >= 13");
    db.exec("ALTER TABLE accounts DROP COLUMN credentials");
    const before = (db.prepare("PRAGMA table_info(accounts)").all() as Array<{ name: string }>)
      .map((c) => c.name);
    expect(before).not.toContain("credentials");

    initSchema(db);

    const after = (db.prepare("PRAGMA table_info(accounts)").all() as Array<{ name: string }>)
      .map((c) => c.name);
    expect(after).toContain("credentials");
  });

  test("ops_tasks DDL has expected columns and types", () => {
    // Sanity check on a representative table — guards against a row schema
    // accidentally being dropped from the baseline migration array, or a
    // column being renamed/omitted in core's row-schema export.
    const cols = db
      .prepare("PRAGMA table_info(ops_tasks)")
      .all() as Array<{ name: string; type: string; notnull: number; pk: number }>;
    const byName = Object.fromEntries(cols.map((c) => [c.name, c]));
    expect(byName["task_id"]).toMatchObject({ type: "TEXT", pk: 1 });
    expect(byName["status"]).toMatchObject({ type: "TEXT", notnull: 1 });
    expect(byName["consecutive_failures"]).toMatchObject({ type: "INTEGER", notnull: 1 });
    expect(byName["duration_ms"]).toMatchObject({ type: "INTEGER", notnull: 0 });
  });
});
