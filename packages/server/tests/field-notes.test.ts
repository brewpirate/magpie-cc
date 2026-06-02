/**
 * Field Notes route tests — exercises the security surface (path traversal),
 * append correctness (new file header, separator handling, same-minute
 * blocks), and the helpers used by /open-in-editor (parseEditor, tail read).
 *
 * The field-notes module reads MAGPIE_FIELD_NOTES_DIR at call time, so each test points
 * it at a fresh tmpdir. No state leaks between tests.
 */
import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { fieldNotesRouter, _internals } from "../routes/field-notes";
import { newMemoryDb } from "../db";
import { mkdtempSync, rmSync, writeFileSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let tmpDir: string;
let app: ReturnType<typeof fieldNotesRouter>;
const originalFieldNotesDir = process.env.MAGPIE_FIELD_NOTES_DIR;
const originalEditor = process.env.EDITOR;

beforeEach(() => {
  tmpDir = mkdtempSync(join(tmpdir(), "cc-field-notes-test-"));
  process.env.MAGPIE_FIELD_NOTES_DIR = tmpDir;
  // Slice 2: fieldNotesRouter takes a db for session-link resolution. The tests
  // that exist here don't seed sessions, so an empty in-memory db is fine —
  // the entry-read tests will see `blocks: [...{ sessions: [] }]` rather
  // than asserting on session content.
  app = fieldNotesRouter(newMemoryDb());
});

afterEach(() => {
  rmSync(tmpDir, { recursive: true, force: true });
  if (originalFieldNotesDir === undefined) delete process.env.MAGPIE_FIELD_NOTES_DIR;
  else process.env.MAGPIE_FIELD_NOTES_DIR = originalFieldNotesDir;
  if (originalEditor === undefined) delete process.env.EDITOR;
  else process.env.EDITOR = originalEditor;
});

async function get(path: string): Promise<Response> {
  return app.fetch(new Request(`http://localhost${path}`));
}
async function post(path: string, body: unknown): Promise<Response> {
  return app.fetch(new Request(`http://localhost${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }));
}

describe("path traversal — defense in depth", () => {
  test("safeFilePath rejects malformed dates", () => {
    expect(_internals.safeFilePath("../../etc/passwd")).toBeNull();
    expect(_internals.safeFilePath("2026-13-99")).not.toBeNull(); // syntactically valid; FS check 404s later
    expect(_internals.safeFilePath("not-a-date")).toBeNull();
    expect(_internals.safeFilePath("")).toBeNull();
    expect(_internals.safeFilePath("2026-04-30/extra")).toBeNull();
  });

  test("safeFilePath returns a path inside FIELD_NOTES_DIR for valid dates", () => {
    const p = _internals.safeFilePath("2026-04-30");
    expect(p).not.toBeNull();
    expect(p!).toBe(join(tmpDir, "2026-04-30.md"));
  });

  test("GET /entries/:date with bad shape returns 400", async () => {
    const res = await get("/entries/foo-bar-baz");
    // OpenAPIHono validates the DATE_RE regex on the param before reaching the handler,
    // so the response body is a ZodError, not our custom {error} shape.
    expect(res.status).toBe(400);
  });

  test("GET /entries/:date with missing file returns 404 (not 200/SPA)", async () => {
    const res = await get("/entries/2026-01-01");
    expect(res.status).toBe(404);
  });
});

describe("append correctness", () => {
  function todayDate(): string {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  test("creates new file with `# YYYY-MM-DD` header on first append", async () => {
    const res = await post("/append", { text: "first entry" });
    expect(res.status).toBe(200);

    const date = todayDate();
    const content = readFileSync(join(tmpDir, `${date}.md`), "utf8");
    expect(content.startsWith(`# ${date}\n\n## `)).toBe(true);
    expect(content).toMatch(/first entry\n$/);
  });

  test("two captures within the same minute land in distinct ## HH:MM blocks", async () => {
    await post("/append", { text: "alpha" });
    await post("/append", { text: "beta" });

    const date = todayDate();
    const content = readFileSync(join(tmpDir, `${date}.md`), "utf8");
    const headings = content.match(/^## \d{2}:\d{2}/gm) ?? [];
    expect(headings.length).toBe(2);
    expect(content).toContain("alpha");
    expect(content).toContain("beta");
    // Even with same HH:MM, both blocks present and ordered as written
    const alphaIdx = content.indexOf("alpha");
    const betaIdx = content.indexOf("beta");
    expect(alphaIdx).toBeLessThan(betaIdx);
  });

  test("file without trailing newline gets a separator added", async () => {
    const date = todayDate();
    // Pre-seed file without trailing newline (simulates user editing externally)
    writeFileSync(join(tmpDir, `${date}.md`), `# ${date}\n\n## 09:00\n\nseed entry`, "utf8");
    const before = readFileSync(join(tmpDir, `${date}.md`), "utf8");
    expect(before.endsWith("\n")).toBe(false);

    await post("/append", { text: "appended" });
    const after = readFileSync(join(tmpDir, `${date}.md`), "utf8");
    // The appended block must be preceded by a blank line, not glued onto "seed entry"
    expect(after).toMatch(/seed entry\n+## \d{2}:\d{2}\n\nappended\n$/);
  });

  test("file ending with single newline gets one more newline (blank-line separator)", async () => {
    const date = todayDate();
    writeFileSync(join(tmpDir, `${date}.md`), `# ${date}\n\n## 09:00\n\nseed\n`, "utf8");
    await post("/append", { text: "appended" });
    const content = readFileSync(join(tmpDir, `${date}.md`), "utf8");
    expect(content).toMatch(/seed\n\n## \d{2}:\d{2}\n\nappended\n$/);
  });

  test("empty / whitespace-only text is rejected with 400", async () => {
    expect((await post("/append", { text: "" })).status).toBe(400);
    expect((await post("/append", { text: "   \n\t  " })).status).toBe(400);
  });

  test("response shape is {date, time, size_bytes} not byte_offset", async () => {
    const res = await post("/append", { text: "x" });
    expect(res.status).toBe(200);
    const body = await res.json() as Record<string, unknown>;
    expect(body).toHaveProperty("date");
    expect(body).toHaveProperty("time");
    expect(body).toHaveProperty("size_bytes");
    expect(body).not.toHaveProperty("byte_offset");

    const date = todayDate();
    const actualSize = statSync(join(tmpDir, `${date}.md`)).size;
    expect(body.size_bytes).toBe(actualSize);
  });
});

describe("listing", () => {
  test("GET /entries with empty dir returns []", async () => {
    const res = await get("/entries");
    expect(res.status).toBe(200);
    const body = await res.json() as { entries: unknown[] };
    expect(body.entries).toEqual([]);
  });

  test("GET /entries returns newest-first with entry_count + preview", async () => {
    writeFileSync(join(tmpDir, "2026-04-28.md"), "# 2026-04-28\n\n## 09:00\n\nold\n", "utf8");
    writeFileSync(join(tmpDir, "2026-04-30.md"), "# 2026-04-30\n\n## 14:00\n\nnewer\n## 16:00\n\nnewest line\n", "utf8");
    writeFileSync(join(tmpDir, "2026-04-29.md"), "# 2026-04-29\n\n## 11:00\n\nmid\n", "utf8");
    // Non-field-notes files in the directory should be ignored
    writeFileSync(join(tmpDir, "notes.md"), "ignored\n", "utf8");
    writeFileSync(join(tmpDir, "2026-04-30.md.bak"), "ignored\n", "utf8");

    const res = await get("/entries");
    const body = await res.json() as { entries: Array<{ date: string; entry_count: number; preview: string }> };
    expect(body.entries.map((e) => e.date)).toEqual(["2026-04-30", "2026-04-29", "2026-04-28"]);
    const apr30 = body.entries[0];
    expect(apr30!.entry_count).toBe(2);
    expect(apr30!.preview).toBe("newest line");
  });
});

describe("read", () => {
  test("returns content + entry_count + size_bytes", async () => {
    writeFileSync(join(tmpDir, "2026-04-30.md"), "# 2026-04-30\n\n## 09:00\n\nfoo\n", "utf8");
    const res = await get("/entries/2026-04-30");
    expect(res.status).toBe(200);
    const body = await res.json() as { date: string; content: string; entry_count: number; size_bytes: number };
    expect(body.date).toBe("2026-04-30");
    expect(body.entry_count).toBe(1);
    expect(body.content).toContain("foo");
    expect(body.size_bytes).toBeGreaterThan(0);
  });

  test("blocks[].sessions links a seeded session to the correct block", async () => {
    const { newMemoryDb } = await import("../db");
    const { fieldNotesRouter: mkRouter } = await import("../routes/field-notes");
    const testDb = newMemoryDb();
    const testApp = mkRouter(testDb);

    // Block is at 12:00. Under TZ=UTC (bun test default), localToUtcIso("2026-04-30","12:00")
    // = "2026-04-30T12:00:00Z". Seed a session bracketing that time.
    testDb.prepare(`
      INSERT INTO sessions (session_id, source, started_at, ended_at, synced_at)
      VALUES ('s-link-test', 'ide', '2026-04-30T11:55:00Z', '2026-04-30T12:05:00Z', '2026-04-30T00:00:00Z')
    `).run();

    writeFileSync(join(tmpDir, "2026-04-30.md"), "# 2026-04-30\n\n## 12:00\n\nlinked entry\n", "utf8");

    const res = await testApp.fetch(new Request("http://localhost/entries/2026-04-30"));
    expect(res.status).toBe(200);
    const body = await res.json() as {
      preamble: string;
      blocks: Array<{ time: string; sessions: Array<{ session_id: string; tier: string }> }>;
    };
    expect(body.preamble).toContain("2026-04-30");
    expect(body.blocks).toHaveLength(1);
    expect(body.blocks[0]!.sessions[0]!.session_id).toBe("s-link-test");
    expect(body.blocks[0]!.sessions[0]!.tier).toBe("active-during");
  });
});

describe("parseEditor (I6)", () => {
  test("plain command, no args", () => {
    expect(_internals.parseEditor("vim")).toEqual({ command: "vim", preArgs: [] });
  });

  test("command with single arg", () => {
    expect(_internals.parseEditor("vim -O")).toEqual({ command: "vim", preArgs: ["-O"] });
  });

  test("command with multiple args", () => {
    expect(_internals.parseEditor("code -n -r")).toEqual({ command: "code", preArgs: ["-n", "-r"] });
  });

  test("trims and collapses whitespace", () => {
    expect(_internals.parseEditor("  subl   -w  ")).toEqual({ command: "subl", preArgs: ["-w"] });
  });

  test("empty / whitespace-only returns null", () => {
    expect(_internals.parseEditor("")).toBeNull();
    expect(_internals.parseEditor("   ")).toBeNull();
  });
});

describe("trySpawnDetached (C1)", () => {
  test("returns false for missing binary instead of throwing or hanging", async () => {
    const ok = await _internals.trySpawnDetached("/nonexistent-binary-asdfghjkl", []);
    expect(ok).toBe(false);
  });

  test("returns true for an existent binary", async () => {
    // /bin/true exists on every POSIX system and exits 0 immediately
    const ok = await _internals.trySpawnDetached("/bin/true", []);
    expect(ok).toBe(true);
  });
});

describe("readTailBytes (I2)", () => {
  test("returns last N bytes as utf8", () => {
    const path = join(tmpDir, "tail.md");
    writeFileSync(path, "abcdefghij", "utf8");
    expect(_internals.readTailBytes(path, 3)).toBe("hij");
  });

  test("returns whole file if shorter than N", () => {
    const path = join(tmpDir, "short.md");
    writeFileSync(path, "ab", "utf8");
    expect(_internals.readTailBytes(path, 100)).toBe("ab");
  });

  test("returns empty string for missing file", () => {
    expect(_internals.readTailBytes(join(tmpDir, "no-such-file"), 10)).toBe("");
  });
});

describe("/open-in-editor", () => {
  test("400 on invalid date", async () => {
    const res = await post("/open-in-editor", { date: "not-a-date" });
    expect(res.status).toBe(400);
  });

  test("404 when file doesn't exist", async () => {
    const res = await post("/open-in-editor", { date: "2026-01-01" });
    expect(res.status).toBe(404);
  });

  test("falls through to vim when no other launcher works (uses /bin/true as fake EDITOR)", async () => {
    const date = "2026-04-30";
    writeFileSync(join(tmpDir, `${date}.md`), "# 2026-04-30\n", "utf8");
    // Use /bin/true as $EDITOR — guaranteed to exist + exits 0 immediately.
    // Whether xdg-open/open is on this box determines which launcher wins;
    // either way the response is 200 and reports the launcher used.
    process.env.EDITOR = "/bin/true";
    const res = await post("/open-in-editor", { date });
    expect(res.status).toBe(200);
    const body = await res.json() as { ok: boolean; launcher: string };
    expect(body.ok).toBe(true);
    expect(body.launcher).toMatch(/xdg-open|open|true|vim/);
  });
});
