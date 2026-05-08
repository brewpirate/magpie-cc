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
});

describe("legacy result_summary backfill", () => {
  // Simulates an existing production DB that still has the legacy
  // `result_summary` column on ops_tasks. The `migrateDropColumn` invocation
  // in `initSchema` must copy populated values into output_summary, then drop
  // the legacy column.
  //
  // Setup strategy: build the modern schema first, then re-introduce the
  // legacy column and clear output_summary so the second `initSchema` call
  // sees the production-style legacy state (modern indexes intact + legacy
  // column present).
  function makeLegacyDb(): Database {
    const legacyDb = newMemoryDb();
    legacyDb.exec("ALTER TABLE ops_tasks ADD COLUMN result_summary TEXT");
    return legacyDb;
  }

  test("backfills output_summary from result_summary, then drops the legacy column", () => {
    const legacyDb = makeLegacyDb();
    legacyDb.exec(
      `INSERT INTO ops_tasks (task_id, title, prompt, status, created_at, output_summary, result_summary)
       VALUES ('t1', 'Title', 'Prompt', 'completed', '2026-01-01T00:00:00Z', NULL, 'preserved-value')`
    );

    // Re-run initSchema — this is the post-deploy startup that triggers the
    // backfill+drop migration.
    initSchema(legacyDb);

    const row = legacyDb
      .prepare("SELECT output_summary FROM ops_tasks WHERE task_id = 't1'")
      .get() as { output_summary: string };
    expect(row.output_summary).toBe("preserved-value");

    const cols = (
      legacyDb.query("PRAGMA table_info(ops_tasks)").all() as Array<{ name: string }>
    ).map((c) => c.name);
    expect(cols).not.toContain("result_summary");
    expect(cols).toContain("output_summary");
  });

  test("does not overwrite output_summary when both columns are populated", () => {
    const legacyDb = makeLegacyDb();
    legacyDb.exec(
      `INSERT INTO ops_tasks (task_id, title, prompt, status, created_at, output_summary, result_summary)
       VALUES ('t1', 'Title', 'Prompt', 'completed', '2026-01-01T00:00:00Z', 'new-value', 'legacy-value')`
    );

    initSchema(legacyDb);

    const row = legacyDb
      .prepare("SELECT output_summary FROM ops_tasks WHERE task_id = 't1'")
      .get() as { output_summary: string };
    expect(row.output_summary).toBe("new-value");
    // Drop must still happen even when the WHERE guard skips every row.
    const cols = (
      legacyDb.query("PRAGMA table_info(ops_tasks)").all() as Array<{ name: string }>
    ).map((c) => c.name);
    expect(cols).not.toContain("result_summary");
  });

  test("leaves output_summary NULL when result_summary is NULL", () => {
    const legacyDb = makeLegacyDb();
    legacyDb.exec(
      `INSERT INTO ops_tasks (task_id, title, prompt, status, created_at, output_summary, result_summary)
       VALUES ('t1', 'Title', 'Prompt', 'completed', '2026-01-01T00:00:00Z', NULL, NULL)`
    );

    initSchema(legacyDb);

    const row = legacyDb
      .prepare("SELECT output_summary FROM ops_tasks WHERE task_id = 't1'")
      .get() as { output_summary: string | null };
    expect(row.output_summary).toBeNull();
  });
});
