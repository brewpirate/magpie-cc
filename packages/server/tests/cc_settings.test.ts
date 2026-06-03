/**
 * Unit tests for the cc_settings route: GET/PUT settings, backup listing,
 * backup restore, and backup pruning. Uses CLAUDE_SETTINGS_PATH to redirect
 * all file I/O to a temp directory so no real ~/.claude is touched.
 */
import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { ccSettingsRouter, _internals } from "../routes/cc_settings";
import {
  mkdtempSync,
  rmSync,
  writeFileSync,
  readFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  utimesSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let tmpDir: string;
let settingsFile: string;
const originalSettingsPath = process.env.CLAUDE_SETTINGS_PATH;

beforeEach(() => {
  tmpDir = mkdtempSync(join(tmpdir(), "cc-settings-test-"));
  settingsFile = join(tmpDir, "settings.json");
  process.env.CLAUDE_SETTINGS_PATH = settingsFile;
});

afterEach(() => {
  rmSync(tmpDir, { recursive: true, force: true });
  if (originalSettingsPath === undefined) delete process.env.CLAUDE_SETTINGS_PATH;
  else process.env.CLAUDE_SETTINGS_PATH = originalSettingsPath;
});

function makeApp() {
  return ccSettingsRouter();
}

async function get(path: string) {
  const app = makeApp();
  return app.fetch(new Request(`http://localhost${path}`));
}

async function put(body: unknown) {
  const app = makeApp();
  return app.fetch(
    new Request("http://localhost/", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

async function restore(filename: string) {
  const app = makeApp();
  return app.fetch(
    new Request(`http://localhost/backups/${filename}/restore`, { method: "POST" }),
  );
}

// The fixed backup filename the restore tests operate on (a single dated
// snapshot). Extracted so the timestamp format lives in one place.
const BACKUP_FNAME = "settings.2026-01-01T10-00-00-000Z.json";

// Write a current settings file plus one backup file (each with the given
// `model` value) into the temp settings_backups dir, returning the backup
// filename. Replaces the writeFileSync(settings) + mkdirSync(backupDir) +
// writeFileSync(backup) block the restore tests open with.
function seedSettingsAndBackup(args: {
  settingsModel: string;
  backupModel: string;
}): string {
  writeFileSync(settingsFile, JSON.stringify({ model: args.settingsModel }), "utf-8");
  const backupDir = join(tmpDir, "settings_backups");
  mkdirSync(backupDir, { recursive: true });
  writeFileSync(join(backupDir, BACKUP_FNAME), JSON.stringify({ model: args.backupModel }), "utf-8");
  return BACKUP_FNAME;
}

// Create `count` dated backup files (one per day) in the settings_backups dir,
// returning the dir path and the created filenames (oldest first). Replaces the
// `for (…) writeFileSync(`settings.2026-01-DD…json`)` loop the prune tests
// repeat. When `stagger` is set, each file's mtime is bumped a second later
// than the previous so the prune logic's mtime ordering is deterministic.
function seedDatedBackups(args: {
  count: number;
  stagger?: boolean;
}): { backupDir: string; files: string[] } {
  const backupDir = join(tmpDir, "settings_backups");
  mkdirSync(backupDir, { recursive: true });
  const files: string[] = [];
  for (let dayIndex = 0; dayIndex < args.count; dayIndex++) {
    const name = `settings.2026-01-${String(dayIndex + 1).padStart(2, "0")}T00-00-00-000Z.json`;
    const path = join(backupDir, name);
    writeFileSync(path, "{}", "utf-8");
    if (args.stagger === true) {
      // mtime increases with dayIndex — the last file is the newest.
      const ts = Date.now() / 1000 + dayIndex;
      utimesSync(path, ts, ts);
    }
    files.push(name);
  }
  return { backupDir, files };
}

// Run pruneBackups over the dir and assert how many .json backups survive.
// Replaces the `pruneBackups + readdirSync(...).filter(.json) + expect(length)`
// tail the two prune tests share.
async function pruneAndExpectRemaining(
  backupDir: string,
  expectedRemaining: number,
): Promise<void> {
  await _internals.pruneBackups(backupDir);
  const remaining = readdirSync(backupDir).filter((f) => f.endsWith(".json"));
  expect(remaining.length).toBe(expectedRemaining);
}

// ---- GET / ----

describe("GET /", () => {
  test("returns { settings: {} } when file does not exist", async () => {
    const res = await get("/");
    expect(res.status).toBe(200);
    const body = await res.json() as { settings: unknown };
    expect(body.settings).toEqual({});
  });

  test("returns parsed settings when file exists", async () => {
    writeFileSync(settingsFile, JSON.stringify({ model: "claude-opus-4-7", env: { FOO: "bar" } }), "utf-8");
    const res = await get("/");
    expect(res.status).toBe(200);
    const body = await res.json() as { settings: { model: string; env: Record<string, string> } };
    expect(body.settings.model).toBe("claude-opus-4-7");
    expect(body.settings.env).toEqual({ FOO: "bar" });
  });

  test("returns parseError: true (not 500) when file contains malformed JSON", async () => {
    writeFileSync(settingsFile, "this is not json {{}", "utf-8");
    const res = await get("/");
    expect(res.status).toBe(200);
    const body = await res.json() as { settings: unknown; parseError?: boolean };
    expect(body.settings).toEqual({});
    expect(body.parseError).toBe(true);
  });

  test("does not set parseError when file is valid", async () => {
    writeFileSync(settingsFile, JSON.stringify({ model: "claude-sonnet-4-6" }), "utf-8");
    const res = await get("/");
    const body = await res.json() as { parseError?: boolean };
    expect(body.parseError).toBeUndefined();
  });
});

// ---- PUT / ----

describe("PUT /", () => {
  test("returns { ok: true } on success", async () => {
    const res = await put({ model: "claude-haiku-4-5" });
    expect(res.status).toBe(200);
    const body = await res.json() as { ok: boolean };
    expect(body.ok).toBe(true);
  });

  test("creates parent directory if it does not exist", async () => {
    const nested = join(tmpDir, "deeply", "nested", "settings.json");
    process.env.CLAUDE_SETTINGS_PATH = nested;
    const app = makeApp();
    const res = await app.fetch(
      new Request("http://localhost/", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: "claude-sonnet-4-6" }),
      }),
    );
    expect(res.status).toBe(200);
    expect(existsSync(nested)).toBe(true);
  });

  test("writes pretty-printed JSON to the settings file", async () => {
    await put({ model: "claude-sonnet-4-6", env: { HOME: "/root" } });
    const written = readFileSync(settingsFile, "utf-8");
    // Must be valid JSON and pretty-printed (indented)
    const parsed = JSON.parse(written) as { model: string; env: Record<string, string> };
    expect(parsed.model).toBe("claude-sonnet-4-6");
    expect(parsed.env).toEqual({ HOME: "/root" });
    expect(written).toContain("\n"); // pretty-printed
  });

  test("creates a backup of the existing file before overwriting", async () => {
    writeFileSync(settingsFile, JSON.stringify({ model: "old-model" }), "utf-8");
    await put({ model: "new-model" });

    const backupDir = join(tmpDir, "settings_backups");
    expect(existsSync(backupDir)).toBe(true);
    const backups = readdirSync(backupDir).filter((f) => f.endsWith(".json"));
    expect(backups.length).toBe(1);

    const backupContent = JSON.parse(readFileSync(join(backupDir, backups[0]!), "utf-8")) as { model: string };
    expect(backupContent.model).toBe("old-model");
  });

  test("does not create a backup when the settings file does not exist yet", async () => {
    await put({ model: "first-write" });
    const backupDir = join(tmpDir, "settings_backups");
    if (existsSync(backupDir)) {
      const backups = readdirSync(backupDir).filter((f) => f.endsWith(".json"));
      expect(backups.length).toBe(0);
    }
    // File was still written
    expect(existsSync(settingsFile)).toBe(true);
  });
});

// ---- GET /backups ----

describe("GET /backups", () => {
  test("returns { backups: [] } when backup directory does not exist", async () => {
    const res = await get("/backups");
    expect(res.status).toBe(200);
    const body = await res.json() as { backups: unknown[] };
    expect(body.backups).toEqual([]);
  });

  test("returns backup entries sorted newest-first", async () => {
    const backupDir = join(tmpDir, "settings_backups");
    mkdirSync(backupDir, { recursive: true });

    const names = [
      "settings.2026-01-01T10-00-00-000Z.json",
      "settings.2026-01-03T10-00-00-000Z.json",
      "settings.2026-01-02T10-00-00-000Z.json",
    ];
    for (const name of names) writeFileSync(join(backupDir, name), "{}", "utf-8");

    const res = await get("/backups");
    const body = await res.json() as { backups: Array<{ filename: string }> };
    expect(body.backups.map((b) => b.filename)).toEqual([
      "settings.2026-01-03T10-00-00-000Z.json",
      "settings.2026-01-02T10-00-00-000Z.json",
      "settings.2026-01-01T10-00-00-000Z.json",
    ]);
  });

  test("returns filename, timestamp, and size_bytes for each backup", async () => {
    const backupDir = join(tmpDir, "settings_backups");
    mkdirSync(backupDir, { recursive: true });
    writeFileSync(join(backupDir, "settings.2026-03-15T09-30-45-123Z.json"), '{"x":1}', "utf-8");

    const res = await get("/backups");
    const body = await res.json() as { backups: Array<{ filename: string; timestamp: string; size_bytes: number }> };
    expect(body.backups.length).toBe(1);
    const entry = body.backups[0]!;
    expect(entry.filename).toBe("settings.2026-03-15T09-30-45-123Z.json");
    expect(entry.size_bytes).toBeGreaterThan(0);
    // timestamp must be parseable as a valid date
    const d = new Date(entry.timestamp);
    expect(isNaN(d.getTime())).toBe(false);
    expect(d.getFullYear()).toBe(2026);
  });

  test("ignores files that do not match the backup naming pattern", async () => {
    const backupDir = join(tmpDir, "settings_backups");
    mkdirSync(backupDir, { recursive: true });
    writeFileSync(join(backupDir, "settings.2026-01-01T10-00-00-000Z.json"), "{}", "utf-8");
    writeFileSync(join(backupDir, "README.md"), "ignored", "utf-8");
    writeFileSync(join(backupDir, "other.json"), "ignored", "utf-8");

    const res = await get("/backups");
    const body = await res.json() as { backups: unknown[] };
    expect(body.backups.length).toBe(1);
  });
});

// ---- POST /backups/:filename/restore ----

describe("POST /backups/:filename/restore", () => {
  test("copies backup over settings file and returns { ok: true }", async () => {
    const fname = seedSettingsAndBackup({ settingsModel: "current", backupModel: "restored" });

    const res = await restore(fname);
    expect(res.status).toBe(200);
    const body = await res.json() as { ok: boolean };
    expect(body.ok).toBe(true);

    const current = JSON.parse(readFileSync(settingsFile, "utf-8")) as { model: string };
    expect(current.model).toBe("restored");
  });

  test("creates a backup of the current settings before restoring", async () => {
    const fname = seedSettingsAndBackup({ settingsModel: "pre-restore", backupModel: "from-backup" });
    const backupDir = join(tmpDir, "settings_backups");

    const backupsBefore = readdirSync(backupDir).filter((f) => f.endsWith(".json")).length;
    await restore(fname);
    const backupsAfter = readdirSync(backupDir).filter((f) => f.endsWith(".json")).length;

    // A new backup of the pre-restore state must have been created
    expect(backupsAfter).toBe(backupsBefore + 1);
  });

  test("returns 404 for path traversal filename", async () => {
    const res = await restore("../../../etc/passwd");
    expect(res.status).toBe(404);
  });

  test("returns 404 for filenames with forward slashes", async () => {
    const res = await restore("subdir/settings.2026-01-01T10-00-00-000Z.json");
    expect(res.status).toBe(404);
  });

  test("returns 404 for filenames that do not match the expected pattern", async () => {
    const res = await restore("evil.json");
    expect(res.status).toBe(404);
  });

  test("returns 404 when backup file does not exist", async () => {
    const fname = "settings.2026-01-01T10-00-00-000Z.json";
    const res = await restore(fname);
    expect(res.status).toBe(404);
    const body = await res.json() as { error: string };
    expect(body.error).toMatch(/not found/i);
  });

  test("returns 500 when backup file contains invalid JSON", async () => {
    const backupDir = join(tmpDir, "settings_backups");
    mkdirSync(backupDir, { recursive: true });
    const fname = "settings.2026-01-01T10-00-00-000Z.json";
    writeFileSync(join(backupDir, fname), "not valid json {{", "utf-8");

    const res = await restore(fname);
    expect(res.status).toBe(500);
    const body = await res.json() as { error: string };
    expect(body.error).toMatch(/invalid json/i);
  });
});

// ---- DELETE /backups/:filename ----

async function del(filename: string) {
  const app = makeApp();
  return app.fetch(
    new Request(`http://localhost/backups/${filename}`, { method: "DELETE" }),
  );
}

describe("DELETE /backups/:filename", () => {
  test("deletes the backup file and returns { ok: true }", async () => {
    const backupDir = join(tmpDir, "settings_backups");
    mkdirSync(backupDir, { recursive: true });
    const fname = "settings.2026-01-01T10-00-00-000Z.json";
    writeFileSync(join(backupDir, fname), "{}", "utf-8");

    const res = await del(fname);
    expect(res.status).toBe(200);
    const body = await res.json() as { ok: boolean };
    expect(body.ok).toBe(true);
    expect(existsSync(join(backupDir, fname))).toBe(false);
  });

  test("returns 404 for path traversal filename", async () => {
    const res = await del("../../../etc/passwd");
    expect(res.status).toBe(404);
  });

  test("returns 404 when backup does not exist", async () => {
    const res = await del("settings.2026-01-01T10-00-00-000Z.json");
    expect(res.status).toBe(404);
  });
});

// ---- Backup pruning ----

describe("backup pruning", () => {
  test("removes oldest backups when count exceeds 10", async () => {
    // Create 11 backup files with staggered mtimes (1 second apart).
    const { backupDir, files } = seedDatedBackups({ count: 11, stagger: true });

    await pruneAndExpectRemaining(backupDir, 10);

    // The oldest file (index 0, lowest mtime) must have been deleted
    expect(existsSync(join(backupDir, files[0]!))).toBe(false);
    // The newest file (index 10) must still exist
    expect(existsSync(join(backupDir, files[10]!))).toBe(true);
  });

  test("does nothing when count is exactly 10", async () => {
    const { backupDir } = seedDatedBackups({ count: 10 });

    await pruneAndExpectRemaining(backupDir, 10);
  });
});
