import { describe, test, expect, beforeEach } from "bun:test";
import { execWrite } from "zqlite";
import { newMemoryDb } from "../db";
import { getMcpServers, getMcpToolStats } from "../lib/mcp_analyzer";
import type { Database } from "bun:sqlite";

let db: Database;
beforeEach(() => { db = newMemoryDb(); });

function insertToolCall(db: Database, name: string, durationMs: number | null, error: string | null = null) {
  execWrite(db, () => {
    db.prepare(`
      INSERT INTO tool_calls (session_id,tool_use_id,tool_name,timestamp,duration_ms,error)
      VALUES ('s1', ?, ?, '2024-01-15T10:00:00Z', ?, ?)
    `).run(`tu-${Math.random()}`, name, durationMs, error);
  });
}

function insertOtelEvent(db: Database, server: string, tool: string, durationMs: number, success: boolean) {
  execWrite(db, () => {
    db.prepare(`
      INSERT INTO otel_events (event_name,mcp_server_name,mcp_tool_name,tool_duration_ms,tool_success,timestamp,received_at)
      VALUES ('tool_result',?,?,?,?,'2024-01-15T10:00:00Z','2024-01-15T10:00:00Z')
    `).run(server, tool, durationMs, success ? 1 : 0);
  });
}

describe("getMcpServers", () => {
  test("returns servers from tool_calls when no OTEL events", () => {
    insertToolCall(db, "mcp__notion__search", 1000);
    insertToolCall(db, "mcp__notion__search", 1200);
    insertToolCall(db, "mcp__github__list_repos", 500);

    const servers = getMcpServers(db, "all");
    const names = servers.map(s => s.server);
    expect(names).toContain("notion");
    expect(names).toContain("github");
  });

  test("OTEL events take precedence over tool_calls for same server", () => {
    insertToolCall(db, "mcp__notion__search", 99999); // high from JSONL
    insertOtelEvent(db, "notion", "search", 500, true); // OTEL should win

    const servers = getMcpServers(db, "all");
    const notion = servers.find(s => s.server === "notion");
    expect(notion).toBeTruthy();
    // OTEL row has 500ms avg, not 99999
    expect(notion!.avgLatencyMs).toBeLessThan(1000);
  });
});

describe("getMcpToolStats", () => {
  test("returns tool breakdown from OTEL when available", () => {
    insertOtelEvent(db, "notion", "search", 800, true);
    insertOtelEvent(db, "notion", "search", 1200, true);
    insertOtelEvent(db, "notion", "get_page", 400, false);

    const tools = getMcpToolStats({ db, server: "notion", range: "all" });
    const search = tools.find(t => t.tool === "search");
    const getPage = tools.find(t => t.tool === "get_page");

    expect(search?.callCount).toBe(2);
    expect(getPage?.errorRate).toBe(1);
  });

  test("falls back to tool_calls for JSONL-sourced MCP data", () => {
    insertToolCall(db, "mcp__github__list_repos", 600);
    insertToolCall(db, "mcp__github__list_repos", 700);
    insertToolCall(db, "mcp__github__create_pr", 300, "timeout");

    const tools = getMcpToolStats({ db, server: "github", range: "all" });
    const list = tools.find(t => t.tool === "list_repos");
    expect(list?.callCount).toBe(2);
  });
});
