/**
 * Unit tests for the accounts route: GET / and POST /:id/switch.
 * Uses CLAUDE_SWITCH_DIR and CLAUDE_CREDS_PATH env vars to redirect all
 * file I/O to a temp directory so no real ~/.claude-switch is touched.
 */
import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { accountsRouter } from "../src/routes/accounts";
import { mkdtempSync, rmSync, writeFileSync, readFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let tmpDir: string;
let switchDir: string;
let credsPath: string;
const origSwitchDir = process.env.CLAUDE_SWITCH_DIR;
const origCredsPath = process.env.CLAUDE_CREDS_PATH;

function makeAccounts(entries: Record<string, { identifier: string; username: string; description: string; lastUsed: string | null }>) {
  writeFileSync(join(switchDir, "accounts.json"), JSON.stringify(entries), "utf-8");
}

function setActive(id: string) {
  writeFileSync(join(switchDir, "active"), id, "utf-8");
}

function writeCreds(id: string, content: string) {
  writeFileSync(join(switchDir, `account${id}.credentials.json`), content, "utf-8");
}

function readCreds(id: string) {
  return readFileSync(join(switchDir, `account${id}.credentials.json`), "utf-8");
}

function readLiveCreds() {
  return readFileSync(credsPath, "utf-8");
}

function readActive() {
  return readFileSync(join(switchDir, "active"), "utf-8").trim();
}

beforeEach(() => {
  tmpDir = mkdtempSync(join(tmpdir(), "accounts-test-"));
  switchDir = join(tmpDir, "claude-switch");
  credsPath = join(tmpDir, "live-credentials.json");
  mkdirSync(switchDir, { recursive: true });
  process.env.CLAUDE_SWITCH_DIR = switchDir;
  process.env.CLAUDE_CREDS_PATH = credsPath;
});

afterEach(() => {
  rmSync(tmpDir, { recursive: true, force: true });
  if (origSwitchDir === undefined) delete process.env.CLAUDE_SWITCH_DIR;
  else process.env.CLAUDE_SWITCH_DIR = origSwitchDir;
  if (origCredsPath === undefined) delete process.env.CLAUDE_CREDS_PATH;
  else process.env.CLAUDE_CREDS_PATH = origCredsPath;
});

function makeApp() {
  return accountsRouter();
}

async function get(path = "/") {
  return makeApp().fetch(new Request(`http://localhost${path}`));
}

async function post(path: string) {
  return makeApp().fetch(new Request(`http://localhost${path}`, { method: "POST" }));
}

// ---- GET / ----

describe("GET /", () => {
  test("returns available:false when accounts.json does not exist", async () => {
    const res = await get("/");
    expect(res.status).toBe(200);
    const body = await res.json() as { available: boolean; accounts: unknown[] };
    expect(body.available).toBe(false);
    expect(body.accounts).toEqual([]);
  });

  test("returns empty accounts list when accounts.json is empty object", async () => {
    makeAccounts({});
    const res = await get("/");
    expect(res.status).toBe(200);
    const body = await res.json() as { accounts: unknown[]; available: boolean };
    expect(body.available).toBe(true);
    expect(body.accounts).toHaveLength(0);
  });

  test("returns accounts with isActive flag correctly set", async () => {
    makeAccounts({
      "1": { identifier: "work", username: "work@example.com", description: "Work", lastUsed: null },
      "2": { identifier: "personal", username: "me@example.com", description: "Personal", lastUsed: null },
    });
    setActive("2");
    const res = await get("/");
    const body = await res.json() as { accounts: Array<{ id: string; isActive: boolean }> };
    const a1 = body.accounts.find(a => a.id === "1")!;
    const a2 = body.accounts.find(a => a.id === "2")!;
    expect(a1.isActive).toBe(false);
    expect(a2.isActive).toBe(true);
  });

  test("returns active: null when active file does not exist", async () => {
    makeAccounts({ "1": { identifier: "work", username: "w@example.com", description: "", lastUsed: null } });
    const res = await get("/");
    const body = await res.json() as { active: string | null };
    expect(body.active).toBeNull();
  });
});

// ---- POST /:id/switch ----

describe("POST /:id/switch", () => {
  test("returns 400 for id with dots", async () => {
    // Dots are rejected by SAFE_ID — a value like "1.2" or "../evil" can't be
    // embedded in file paths. URL normalization strips bare `..` path segments
    // before they reach the router, so we test with an id like "evil.1" which
    // does route to /:id/switch but fails the alphanumeric guard.
    const res = await post("/evil.1/switch");
    expect(res.status).toBe(400);
  });

  test("returns 400 for id with spaces", async () => {
    const res = await post("/evil%20id/switch");
    expect(res.status).toBe(400);
  });

  test("returns 404 when account id not in accounts.json", async () => {
    makeAccounts({ "1": { identifier: "work", username: "w@example.com", description: "", lastUsed: null } });
    writeCreds("2", `{"token":"t2"}`);
    const res = await post("/2/switch");
    expect(res.status).toBe(404);
  });

  test("returns 404 when credentials file is missing", async () => {
    makeAccounts({ "1": { identifier: "work", username: "w@example.com", description: "", lastUsed: null } });
    // No account1.credentials.json written
    const res = await post("/1/switch");
    expect(res.status).toBe(404);
  });

  test("swaps credentials and updates active file", async () => {
    makeAccounts({
      "1": { identifier: "work", username: "w@example.com", description: "", lastUsed: null },
      "2": { identifier: "personal", username: "p@example.com", description: "", lastUsed: null },
    });
    setActive("1");
    writeFileSync(credsPath, `{"token":"live-1"}`, "utf-8");
    writeCreds("1", `{"token":"slot-1"}`);
    writeCreds("2", `{"token":"slot-2"}`);

    const res = await post("/2/switch");
    expect(res.status).toBe(200);
    const body = await res.json() as { ok: boolean; switched_to: string };
    expect(body.ok).toBe(true);
    expect(body.switched_to).toBe("2");

    // Live creds should now be account 2's credentials
    expect(readLiveCreds()).toBe(`{"token":"slot-2"}`);
    // account 1's slot should have been updated with the live credentials
    expect(readCreds("1")).toBe(`{"token":"live-1"}`);
    // active file should point to account 2
    expect(readActive()).toBe("2");
  });

  test("updates lastUsed timestamp in accounts.json after switch", async () => {
    makeAccounts({
      "1": { identifier: "work", username: "w@example.com", description: "", lastUsed: null },
    });
    setActive("1");
    writeFileSync(credsPath, `{"token":"live-1"}`, "utf-8");
    writeCreds("1", `{"token":"slot-1"}`);

    const before = Date.now();
    await post("/1/switch");
    const after = Date.now();

    const updated = JSON.parse(readFileSync(join(switchDir, "accounts.json"), "utf-8")) as Record<string, { lastUsed: string | null }>;
    const ts = new Date(updated["1"]!.lastUsed!).getTime();
    expect(ts).toBeGreaterThanOrEqual(before);
    expect(ts).toBeLessThanOrEqual(after);
  });

  test("succeeds even when switching to the already-active account", async () => {
    makeAccounts({
      "1": { identifier: "work", username: "w@example.com", description: "", lastUsed: null },
    });
    setActive("1");
    writeFileSync(credsPath, `{"token":"live-1"}`, "utf-8");
    writeCreds("1", `{"token":"slot-1"}`);

    const res = await post("/1/switch");
    expect(res.status).toBe(200);
    expect(readLiveCreds()).toBe(`{"token":"slot-1"}`);
  });
});
