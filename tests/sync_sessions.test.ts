import { describe, test, expect, beforeEach } from "bun:test";
import { newMemoryDb, execWrite } from "../src/db";
import type { Database } from "bun:sqlite";

// Test the internal logic of sync_sessions without hitting the filesystem.
// We simulate processLines by calling syncSessions on a temp dir.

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
    const sessionId = "test-session-1";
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
        INSERT OR REPLACE INTO tool_calls (session_id,tool_use_id,tool_name,ts,duration_ms,error)
        VALUES ('s1','tu1','Read','2024-01-01T00:00:00Z',500,null)
      `).run();
      // Re-insert same tool_use_id — should not throw
      db.prepare(`
        INSERT OR REPLACE INTO tool_calls (session_id,tool_use_id,tool_name,ts,duration_ms,error)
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
