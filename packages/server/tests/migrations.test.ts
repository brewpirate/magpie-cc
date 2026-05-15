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
      .prepare("SELECT MAX(version) AS v FROM schema_version")
      .get() as { v: number };
    expect(row.v).toBe(4);
  });

  test("second initSchema call stamps each migration exactly once", () => {
    // Idempotency at the migration layer — already-applied versions are
    // skipped, so the version-row count equals the number of registered
    // migrations regardless of how many times initSchema runs.
    initSchema(db);
    initSchema(db);
    const row = db
      .prepare("SELECT COUNT(*) AS n FROM schema_version")
      .get() as { n: number };
    expect(row.n).toBe(4);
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
