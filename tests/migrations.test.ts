import { describe, test, expect, beforeEach } from "bun:test";
import { newMemoryDb, migrateAddColumn, execWrite } from "../src/db";
import type { Database } from "bun:sqlite";

let db: Database;
beforeEach(() => { db = newMemoryDb(); });

describe("schema init", () => {
  test("all core tables exist", () => {
    const tables = (db.query("SELECT name FROM sqlite_master WHERE type='table'").all() as Array<{name:string}>).map(r=>r.name);
    for (const t of ["sessions","token_usage","tool_calls","otel_events","otel_metrics","skills","system_state","jsonl_offsets"]) {
      expect(tables).toContain(t);
    }
  });

  test("init is idempotent (no error on second call)", async () => {
    const { initSchema } = await import("../src/db");
    expect(() => initSchema(db)).not.toThrow();
  });
});

describe("migrateAddColumn", () => {
  test("adds missing column", () => {
    migrateAddColumn({ db, table: "sessions", column: "test_col", definition: "TEXT" });
    const cols = (db.query("PRAGMA table_info(sessions)").all() as Array<{name:string}>).map(r=>r.name);
    expect(cols).toContain("test_col");
  });

  test("no-op if column already exists", () => {
    migrateAddColumn({ db, table: "sessions", column: "title", definition: "TEXT" });
    // Should not throw
    const cols = (db.query("PRAGMA table_info(sessions)").all() as Array<{name:string}>).filter(r=>r.name==="title");
    expect(cols).toHaveLength(1);
  });
});

describe("execWrite", () => {
  test("commits on success", () => {
    execWrite(db, () => {
      db.prepare("INSERT INTO system_state (key,value,updated_at) VALUES (?,?,?)").run("k","v","2024-01-01T00:00:00Z");
    });
    const row = db.prepare("SELECT value FROM system_state WHERE key='k'").get() as {value:string};
    expect(row.value).toBe("v");
  });

  test("rolls back on error", () => {
    expect(() => execWrite(db, () => {
      db.prepare("INSERT INTO system_state (key,value,updated_at) VALUES (?,?,?)").run("k2","v2","2024-01-01");
      throw new Error("deliberate");
    })).toThrow("deliberate");
    const row = db.prepare("SELECT value FROM system_state WHERE key='k2'").get();
    expect(row).toBeNull();
  });
});
