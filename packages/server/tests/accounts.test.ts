/**
 * Unit tests for the accounts route: GET / and POST /:id/switch.
 * Uses CLAUDE_SWITCH_DIR and CLAUDE_CREDS_PATH env vars to redirect all
 * file I/O to a temp directory so no real ~/.claude-switch is touched.
 */
import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { accountsRouter } from "../routes/accounts";
import { newMemoryDb } from "../db";
import { createAccountCatalog } from "../lib/accounts/catalog";
import { createAccountSwitchLog } from "../lib/accounts/switch-log";
import { backfillAccountsFromJson, bootstrapActiveSwitch } from "../lib/accounts/backfill";
import { captureActiveAccountUsage, captureUsageSnapshot } from "../lib/accounts/usage";
import { type AnthropicClient, createAnthropicClient } from "../lib/anthropic/client";
import { config } from "../config";
import type { UsageLimits } from "@magpie/core";
import { nowIso, UsageLimitsSchema } from "@magpie/core";
import type { Database } from "bun:sqlite";
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let tmpDir: string;
let switchDir: string;
let credsPath: string;
// Account metadata now lives in SQLite (issue #306). Seed + query must share
// one db per test, so it's created in beforeEach and passed to accountsRouter.
let db: Database;
// Controlled Anthropic seam, rebuilt per test so its per-credential rate
// bucket + 429 cooldown are isolated between tests but PERSIST across the
// multiple get() calls within one test (the backoff assertion depends on the
// cooldown surviving from the first call to the second). TTL is read live from
// config so the CC_USAGE_CACHE_TTL_MS mutations in the usage tests still work.
let anthropic: AnthropicClient;
const origSwitchDir = process.env.CLAUDE_SWITCH_DIR;
const origCredsPath = process.env.CLAUDE_CREDS_PATH;

// Seed the catalog table directly (replaces the old accounts.json fixture).
// `credentials` defaults to a stub blob so switch tests have something to load.
function seedAccounts(entries: Record<string, { identifier: string; username: string; description: string; lastUsed: string | null; credentials?: string | null }>) {
  const catalog = createAccountCatalog(db);
  for (const [id, meta] of Object.entries(entries)) {
    catalog.insert({
      id,
      identifier: meta.identifier,
      username: meta.username,
      description: meta.description,
      credentials: meta.credentials === undefined ? `{"token":"slot-${id}"}` : meta.credentials,
      last_used_at: meta.lastUsed,
      created_at: nowIso(),
      deleted_at: null,
    });
  }
}

// Read an account's stored credentials blob straight from the catalog.
function storedCredentials(id: string): string | null {
  return createAccountCatalog(db).get(id)?.credentials ?? null;
}

function setActive(id: string) {
  writeFileSync(join(switchDir, "active"), id, "utf-8");
}

function writeCreds(id: string, content: string) {
  writeFileSync(join(switchDir, `account${id}.credentials.json`), content, "utf-8");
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
  db = newMemoryDb();
  anthropic = createAnthropicClient({
    getConfig: () => ({ rateLimitPerMin: 10, usageCacheTtlMs: config.usageCacheTtlMs }),
  });
});

afterEach(() => {
  rmSync(tmpDir, { recursive: true, force: true });
  if (origSwitchDir === undefined) delete process.env.CLAUDE_SWITCH_DIR;
  else process.env.CLAUDE_SWITCH_DIR = origSwitchDir;
  if (origCredsPath === undefined) delete process.env.CLAUDE_CREDS_PATH;
  else process.env.CLAUDE_CREDS_PATH = origCredsPath;
});

function makeApp() {
  return accountsRouter(db, anthropic);
}

async function get(path = "/") {
  return makeApp().fetch(new Request(`http://localhost${path}`));
}

async function post(path: string) {
  return makeApp().fetch(new Request(`http://localhost${path}`, { method: "POST" }));
}

// ---- GET / ----

// Fetch GET /, assert the 200, and assert the catalog reports unavailable with
// no accounts. Replaces the get + cast + `available false` + `accounts []`
// block the empty-catalog and soft-deleted tests share.
async function expectEmptyCatalog(): Promise<void> {
  const res = await get("/");
  expect(res.status).toBe(200);
  const body = await res.json() as { available: boolean; accounts: unknown[] };
  expect(body.available).toBe(false);
  expect(body.accounts).toEqual([]);
}

describe("GET /", () => {
  test("returns available:false when the catalog is empty", async () => {
    await expectEmptyCatalog();
  });

  test("returns accounts from the catalog with isActive flag correctly set", async () => {
    seedAccounts({
      "1": { identifier: "work", username: "work@example.com", description: "Work", lastUsed: null },
      "2": { identifier: "personal", username: "me@example.com", description: "Personal", lastUsed: null },
    });
    setActive("2");
    const res = await get("/");
    const body = await res.json() as { available: boolean; accounts: Array<{ id: string; isActive: boolean }> };
    expect(body.available).toBe(true);
    const a1 = body.accounts.find(a => a.id === "1")!;
    const a2 = body.accounts.find(a => a.id === "2")!;
    expect(a1.isActive).toBe(false);
    expect(a2.isActive).toBe(true);
  });

  test("returns active: null when active file does not exist", async () => {
    seedAccounts({ "1": { identifier: "work", username: "w@example.com", description: "", lastUsed: null } });
    const res = await get("/");
    const body = await res.json() as { active: string | null };
    expect(body.active).toBeNull();
  });

  test("omits soft-deleted accounts", async () => {
    seedAccounts({ "1": { identifier: "work", username: "w@example.com", description: "", lastUsed: null } });
    createAccountCatalog(db).softDelete("1");
    await expectEmptyCatalog();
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

  test("returns 404 when account id not in the catalog", async () => {
    seedAccounts({ "1": { identifier: "work", username: "w@example.com", description: "", lastUsed: null } });
    const res = await post("/2/switch");
    expect(res.status).toBe(404);
  });

  test("returns 404 when the account has no stored credentials", async () => {
    seedAccounts({ "1": { identifier: "work", username: "w@example.com", description: "", lastUsed: null, credentials: null } });
    const res = await post("/1/switch");
    expect(res.status).toBe(404);
  });

  test("writes the target's stored credentials to the live file and preserves the outgoing account's live creds in the DB", async () => {
    seedAccounts({
      "1": { identifier: "work", username: "w@example.com", description: "", lastUsed: null, credentials: `{"token":"slot-1"}` },
      "2": { identifier: "personal", username: "p@example.com", description: "", lastUsed: null, credentials: `{"token":"slot-2"}` },
    });
    setActive("1");
    // The live file holds account 1's freshly-refreshed creds.
    writeFileSync(credsPath, `{"token":"live-1-refreshed"}`, "utf-8");

    const res = await post("/2/switch");
    expect(res.status).toBe(200);
    const body = await res.json() as { ok: boolean; switched_to: string };
    expect(body.ok).toBe(true);
    expect(body.switched_to).toBe("2");

    // Live file now holds account 2's stored credentials.
    expect(readLiveCreds()).toBe(`{"token":"slot-2"}`);
    // Account 1's row captured the outgoing live creds (OAuth refresh preserved).
    expect(storedCredentials("1")).toBe(`{"token":"live-1-refreshed"}`);
    // active file points to account 2.
    expect(readActive()).toBe("2");
  });

  test("updates last_used_at in the catalog after switch", async () => {
    seedAccounts({
      "1": { identifier: "work", username: "w@example.com", description: "", lastUsed: null },
    });
    setActive("1");
    writeFileSync(credsPath, `{"token":"live-1"}`, "utf-8");

    const before = Date.now();
    await post("/1/switch");
    const after = Date.now();

    const updated = createAccountCatalog(db).get("1")!;
    const ts = new Date(updated.last_used_at!).getTime();
    expect(ts).toBeGreaterThanOrEqual(before);
    expect(ts).toBeLessThanOrEqual(after);
  });

  test("succeeds even when switching to the already-active account", async () => {
    seedAccounts({
      "1": { identifier: "work", username: "w@example.com", description: "", lastUsed: null, credentials: `{"token":"slot-1"}` },
    });
    setActive("1");
    writeFileSync(credsPath, `{"token":"live-1"}`, "utf-8");

    const res = await post("/1/switch");
    expect(res.status).toBe(200);
    // No prior→outgoing write-back (same account); live file gets the stored blob.
    expect(readLiveCreds()).toBe(`{"token":"slot-1"}`);
  });
});

// ---- account_switches log + attribution + version ----

describe("account switch log (Phase 2)", () => {
  async function switchTo(targetId: string) {
    return post(`/${targetId}/switch`);
  }

  test("appends a switch-log row on switch carrying previous_account_id", async () => {
    seedAccounts({
      "1": { identifier: "work", username: "w@example.com", description: "", lastUsed: null, credentials: `{"token":"s1"}` },
      "2": { identifier: "home", username: "h@example.com", description: "", lastUsed: null, credentials: `{"token":"s2"}` },
    });
    setActive("1");
    writeFileSync(credsPath, `{"token":"live-1"}`, "utf-8");

    await switchTo("2");

    const log = createAccountSwitchLog(db);
    expect(log.count()).toBe(1);
    // The most recent switch resolves to account 2.
    expect(log.accountAtTime(nowIso())).toBe("2");
  });

  test("accountAtTime returns null before the first switch and the right account after", async () => {
    const log = createAccountSwitchLog(db);
    const beforeAny = "2020-01-01T00:00:00.000Z";
    expect(log.accountAtTime(beforeAny)).toBeNull();

    log.appendSwitch({ account_id: "1", previous_account_id: null });
    expect(log.accountAtTime(nowIso())).toBe("1");
    // A timestamp before that switch is still unattributed.
    expect(log.accountAtTime(beforeAny)).toBeNull();
  });

  test("GET /version is 0 with no switches and bumps after a switch", async () => {
    const before = await (await get("/version")).json() as { version: number };
    expect(before.version).toBe(0);

    seedAccounts({ "1": { identifier: "work", username: "w@example.com", description: "", lastUsed: null, credentials: `{"token":"s1"}` } });
    setActive("1");
    writeFileSync(credsPath, `{"token":"live"}`, "utf-8");
    await switchTo("1");

    const after = await (await get("/version")).json() as { version: number };
    expect(after.version).toBeGreaterThan(0);
  });

  test("bootstrapActiveSwitch seeds the active account exactly once", async () => {
    seedAccounts({ "1": { identifier: "work", username: "w@example.com", description: "", lastUsed: null } });
    setActive("1");

    const first = await bootstrapActiveSwitch({ db, switchDir });
    expect(first).toBe(true);
    const log = createAccountSwitchLog(db);
    expect(log.count()).toBe(1);
    expect(log.accountAtTime(nowIso())).toBe("1");

    // Idempotent: a second call no-ops because the log already has rows.
    const second = await bootstrapActiveSwitch({ db, switchDir });
    expect(second).toBe(false);
    expect(log.count()).toBe(1);
  });

  test("bootstrapActiveSwitch no-ops without an active pointer or unknown active id", async () => {
    // No active file.
    expect(await bootstrapActiveSwitch({ db, switchDir })).toBe(false);

    // Active id not present in the catalog.
    setActive("99");
    expect(await bootstrapActiveSwitch({ db, switchDir })).toBe(false);
    expect(createAccountSwitchLog(db).count()).toBe(0);
  });
});

// ---- catalog mutations write SQLite, not accounts.json ----

describe("catalog mutations (SQLite-backed)", () => {
  function postJson(path: string, body: unknown) {
    return makeApp().fetch(
      new Request(`http://localhost${path}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    );
  }

  function patchJson(path: string, body: unknown) {
    return makeApp().fetch(
      new Request(`http://localhost${path}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    );
  }

  function del(path: string) {
    return makeApp().fetch(new Request(`http://localhost${path}`, { method: "DELETE" }));
  }

  test("import stores credentials in the catalog (no per-slot file, no accounts.json)", async () => {
    const res = await postJson("/import", {
      id: "7",
      identifier: "new",
      username: "new@example.com",
      description: "imported",
      credentials: `{"token":"abc"}`,
    });
    expect(res.status).toBe(200);
    const row = createAccountCatalog(db).get("7")!;
    expect(row.username).toBe("new@example.com");
    expect(row.credentials).toBe(`{"token":"abc"}`);
    // Neither the legacy metadata file nor a per-slot credentials file is written.
    expect(existsSync(join(switchDir, "accounts.json"))).toBe(false);
    expect(existsSync(join(switchDir, "account7.credentials.json"))).toBe(false);
  });

  test("patch updates catalog metadata", async () => {
    seedAccounts({ "1": { identifier: "old", username: "old@example.com", description: "", lastUsed: null } });
    const res = await patchJson("/1", { identifier: "renamed", username: "renamed@example.com", description: "updated" });
    expect(res.status).toBe(200);
    const row = createAccountCatalog(db).get("1")!;
    expect(row.identifier).toBe("renamed");
    expect(row.description).toBe("updated");
    expect(existsSync(join(switchDir, "accounts.json"))).toBe(false);
  });

  test("delete soft-deletes the row and scrubs its stored credentials", async () => {
    seedAccounts({ "1": { identifier: "work", username: "w@example.com", description: "", lastUsed: null, credentials: `{"token":"slot-1"}` } });
    const res = await del("/1");
    expect(res.status).toBe(200);
    // Soft-deleted: not visible via the catalog.
    expect(createAccountCatalog(db).get("1")).toBeNull();
    // The tombstone row survives but its credentials column is scrubbed.
    const tombstone = db
      .prepare("SELECT credentials, deleted_at FROM accounts WHERE id = '1'")
      .get() as { credentials: string | null; deleted_at: string | null };
    expect(tombstone.deleted_at).not.toBeNull();
    expect(tombstone.credentials).toBeNull();
  });
});

// ---- backfill from legacy claude-switch files ----

describe("backfillAccountsFromJson", () => {
  function writeLegacyJson(entries: Record<string, { identifier: string; username: string; description: string; lastUsed: string | null }>) {
    writeFileSync(join(switchDir, "accounts.json"), JSON.stringify(entries), "utf-8");
  }

  test("loads metadata + per-slot credentials and leaves the legacy files in place", async () => {
    writeLegacyJson({
      "1": { identifier: "work", username: "w@example.com", description: "Work", lastUsed: "2026-05-01T00:00:00.000Z" },
      "2": { identifier: "home", username: "h@example.com", description: "Home", lastUsed: null },
    });
    writeCreds("1", `{"token":"slot-1"}`);
    // Account 2 has no per-slot credentials file → credentials column stays null.

    const inserted = await backfillAccountsFromJson({ db, switchDir });
    expect(inserted).toBe(2);
    const catalog = createAccountCatalog(db);
    expect(catalog.get("1")?.username).toBe("w@example.com");
    expect(catalog.get("1")?.last_used_at).toBe("2026-05-01T00:00:00.000Z");
    expect(catalog.get("1")?.credentials).toBe(`{"token":"slot-1"}`);
    expect(catalog.get("2")?.last_used_at).toBeNull();
    expect(catalog.get("2")?.credentials).toBeNull();
    // One-way migration safety: legacy files are never deleted.
    expect(existsSync(join(switchDir, "accounts.json"))).toBe(true);
    expect(existsSync(join(switchDir, "account1.credentials.json"))).toBe(true);
  });

  test("is a no-op when the catalog already has rows", async () => {
    seedAccounts({ "1": { identifier: "existing", username: "e@example.com", description: "", lastUsed: null } });
    writeLegacyJson({ "9": { identifier: "fromjson", username: "j@example.com", description: "", lastUsed: null } });
    const inserted = await backfillAccountsFromJson({ db, switchDir });
    expect(inserted).toBe(0);
    expect(createAccountCatalog(db).get("9")).toBeNull();
  });

  test("is a no-op when accounts.json is absent", async () => {
    const inserted = await backfillAccountsFromJson({ db, switchDir });
    expect(inserted).toBe(0);
  });
});

// ---- GET /usage-limits ----

describe("GET /usage-limits", () => {
  // The handler reads an OAuth token from the credentials file, reads the plan
  // tier from ~/.claude.json, then calls Anthropic's usage API. We point
  // CLAUDE_JSON_PATH at a temp file (so we don't read the real one) and stub
  // globalThis.fetch to return a fixture. The top-level beforeEach already sets
  // CLAUDE_CREDS_PATH + creates tmpDir.
  const origFetch = globalThis.fetch;
  const origJsonPath = process.env.CLAUDE_JSON_PATH;
  const origCacheTtl = process.env.CC_USAGE_CACHE_TTL_MS;

  // The usage cache is a module-level Map keyed by a hash of the token and
  // persists across tests in this file. Each test gets a UNIQUE token so its
  // cache entry can't be served to (or polluted by) another test.
  let uniqueToken: string;
  // Counts how many times the handler actually called Anthropic — lets us
  // assert the cache/backoff suppressed redundant upstream calls.
  let anthropicCallCount = 0;

  function writeToken(token: string) {
    writeFileSync(credsPath, JSON.stringify({ claudeAiOauth: { accessToken: token } }), "utf-8");
  }

  beforeEach(() => {
    uniqueToken = crypto.randomUUID();
    writeToken(uniqueToken);
    process.env.CLAUDE_JSON_PATH = join(tmpDir, "claude.json");
    anthropicCallCount = 0;
  });

  afterEach(() => {
    globalThis.fetch = origFetch;
    if (origJsonPath === undefined) delete process.env.CLAUDE_JSON_PATH;
    else process.env.CLAUDE_JSON_PATH = origJsonPath;
    if (origCacheTtl === undefined) delete process.env.CC_USAGE_CACHE_TTL_MS;
    else process.env.CC_USAGE_CACHE_TTL_MS = origCacheTtl;
  });

  // Mirrors the real Anthropic /api/oauth/usage response: resets_at carries a
  // numeric "+00:00" offset and microsecond precision, NOT the canonical "Z"
  // form. This is the exact shape that regressed the card — the strict inbound
  // schema rejected it and the handler reported available:false.
  const anthropicUsageFixture = {
    five_hour: { utilization: 53.0, resets_at: "2026-05-28T01:30:00.012311+00:00" },
    seven_day: { utilization: 20.0, resets_at: "2026-05-31T02:00:01.012344+00:00" },
    seven_day_opus: null,
    seven_day_sonnet: { utilization: 3.0, resets_at: "2026-05-31T02:00:01.012354+00:00" },
    extra_usage: { is_enabled: true, monthly_limit: null, used_credits: 0.0, utilization: null, currency: "USD", disabled_reason: null },
  };

  // Regression: when extra usage is disabled, Anthropic sends null (not a
  // missing field) for used_credits and currency. The inbound schema must
  // tolerate those nulls or the whole parse fails and the card disappears.
  const extraUsageDisabledFixture = {
    five_hour: { utilization: 3.0, resets_at: "2026-05-28T04:40:00.294903+00:00" },
    seven_day: { utilization: 61.0, resets_at: "2026-05-30T08:00:01.294924+00:00" },
    seven_day_opus: null,
    seven_day_sonnet: { utilization: 22.0, resets_at: "2026-05-30T08:00:00.294932+00:00" },
    extra_usage: { is_enabled: false, monthly_limit: null, used_credits: null, utilization: null, currency: null, disabled_reason: null },
  };

  // Stub Anthropic's endpoint with a given status/body/headers and count calls.
  function stubAnthropicUsage(opts: { payload?: unknown; status?: number; headers?: Record<string, string> } = {}) {
    const { payload = anthropicUsageFixture, status = 200, headers = {} } = opts;
    // Double-cast through unknown: the stub only implements the call signature
    // the handler uses, not the full fetch type (which also requires
    // `preconnect`). That's fine for a test stub.
    globalThis.fetch = (async () => {
      anthropicCallCount += 1;
      return new Response(JSON.stringify(payload), {
        status,
        headers: { "content-type": "application/json", ...headers },
      });
    }) as unknown as typeof fetch;
  }

  test("returns available:true with session and weekly when Anthropic uses offset-form timestamps", async () => {
    stubAnthropicUsage({ payload: anthropicUsageFixture });
    const res = await get("/usage-limits");
    expect(res.status).toBe(200);
    const body = await res.json() as { available: boolean; status: string; stale: boolean; notice: string | null; session: { used_pct: number } | null; weekly: Array<{ name: string; used_pct: number }> };
    expect(body.available).toBe(true);
    expect(body.status).toBe("ok");
    expect(body.stale).toBe(false);
    expect(body.notice).toBeNull();
    expect(body.session?.used_pct).toBe(53);
    // 7-day and Sonnet (7-day) windows carry a utilization; Opus is null/skipped.
    const weeklyNames = body.weekly.map((weeklyWindow) => weeklyWindow.name);
    expect(weeklyNames).toContain("7-day");
    expect(weeklyNames).toContain("Sonnet (7-day)");
    expect(weeklyNames).not.toContain("Opus (7-day)");
  });

  test("normalizes offset-form timestamps to canonical Z so the response validates against UsageLimitsSchema", async () => {
    stubAnthropicUsage({ payload: anthropicUsageFixture });
    const res = await get("/usage-limits");
    const body = await res.json();
    // UsageLimitsSchema uses Z-only z.iso.datetime(); a successful parse proves
    // the handler normalized every resets_at/reset_at away from the "+00:00"
    // offset form it received from Anthropic.
    const parsed = UsageLimitsSchema.safeParse(body);
    expect(parsed.success).toBe(true);
    const validated = parsed.data!;
    expect(validated.session?.resets_at?.endsWith("Z")).toBe(true);
    for (const window of validated.weekly) {
      if (window.reset_at !== null) expect(window.reset_at.endsWith("Z")).toBe(true);
    }
  });

  test("returns available:true when extra_usage fields are null (extra usage disabled)", async () => {
    stubAnthropicUsage({ payload: extraUsageDisabledFixture });
    const res = await get("/usage-limits");
    const body = await res.json() as { available: boolean; session: { used_pct: number } | null; extra_usage: unknown };
    expect(body.available).toBe(true);
    expect(body.session?.used_pct).toBe(3);
    // Null used_credits is treated as "no extra-usage balance", not spent_usd:null.
    expect(body.extra_usage).toBeNull();
  });

  test("returns not_configured when the credentials file has no token", async () => {
    writeFileSync(credsPath, JSON.stringify({ claudeAiOauth: {} }), "utf-8");
    stubAnthropicUsage({ payload: anthropicUsageFixture });
    const res = await get("/usage-limits");
    const body = await res.json() as { available: boolean; status: string };
    expect(body.available).toBe(false);
    expect(body.status).toBe("not_configured");
  });

  test("caches a successful result — repeated requests within TTL call Anthropic once", async () => {
    // Default TTL (60s) is in force; the second request must be a cache hit.
    stubAnthropicUsage({ payload: anthropicUsageFixture });
    const first = await (await get("/usage-limits")).json() as { status: string };
    const second = await (await get("/usage-limits")).json() as { status: string };
    expect(first.status).toBe("ok");
    expect(second.status).toBe("ok");
    expect(anthropicCallCount).toBe(1);
  });

  test("on 429 with a prior cached result, serves the last-good numbers marked stale", async () => {
    // TTL 0 → the second request is never a fresh cache hit, so it reaches the
    // upstream call (which we flip to 429) while the prior good result remains
    // cached as last-known.
    process.env.CC_USAGE_CACHE_TTL_MS = "0";
    stubAnthropicUsage({ payload: anthropicUsageFixture, status: 200 });
    const primed = await (await get("/usage-limits")).json() as { session: { used_pct: number } | null };
    expect(primed.session?.used_pct).toBe(53);

    stubAnthropicUsage({ payload: { error: { type: "rate_limit_error" } }, status: 429, headers: { "retry-after": "30" } });
    const limited = await (await get("/usage-limits")).json() as { available: boolean; status: string; stale: boolean; notice: string | null; session: { used_pct: number } | null };
    expect(limited.status).toBe("rate_limited");
    expect(limited.stale).toBe(true);
    expect(limited.available).toBe(true);
    expect(limited.notice).toContain("Rate limited");
    // Still the last-good numbers, not blank.
    expect(limited.session?.used_pct).toBe(53);
  });

  test("after a 429, stays in backoff and does not call Anthropic again within the cooldown", async () => {
    // No prior good result; first call 429s and arms the cooldown.
    stubAnthropicUsage({ payload: { error: { type: "rate_limit_error" } }, status: 429, headers: { "retry-after": "60" } });
    const first = await (await get("/usage-limits")).json() as { status: string; available: boolean };
    expect(first.status).toBe("rate_limited");
    expect(first.available).toBe(false);
    expect(anthropicCallCount).toBe(1);

    // Second request within the cooldown must be served from the backoff gate
    // without hitting Anthropic again.
    const second = await (await get("/usage-limits")).json() as { status: string };
    expect(second.status).toBe("rate_limited");
    expect(anthropicCallCount).toBe(1);
  });

  // Count snapshot rows for an account (raw query — tests may read directly).
  function snapshotCount(accountId: string): number {
    const row = db
      .prepare("SELECT COUNT(*) AS count FROM account_usage_snapshots WHERE account_id = ?")
      .get(accountId) as { count: number };
    return row.count;
  }

  test("records a usage snapshot for the active account on a successful fetch", async () => {
    seedAccounts({ snap1: { identifier: "s", username: "s@example.com", description: "", lastUsed: null } });
    setActive("snap1");
    stubAnthropicUsage({ payload: anthropicUsageFixture });

    await get("/usage-limits");

    expect(snapshotCount("snap1")).toBe(1);
    const snap = db
      .prepare("SELECT account_id, session_used_pct, plan FROM account_usage_snapshots WHERE account_id = 'snap1'")
      .get() as { account_id: string; session_used_pct: number | null; plan: string | null };
    expect(snap.session_used_pct).toBe(53);
  });

  test("does not snapshot on a cache hit (only on a real upstream fetch)", async () => {
    seedAccounts({ snap1: { identifier: "s", username: "s@example.com", description: "", lastUsed: null } });
    setActive("snap1");
    stubAnthropicUsage({ payload: anthropicUsageFixture });

    await get("/usage-limits"); // fetch → snapshot
    await get("/usage-limits"); // cache hit → no snapshot

    expect(anthropicCallCount).toBe(1);
    expect(snapshotCount("snap1")).toBe(1);
  });

  test("captureActiveAccountUsage snapshots independently of the route, and no-ops without an active account", async () => {
    // No active pointer → skip.
    stubAnthropicUsage({ payload: anthropicUsageFixture });
    expect(await captureActiveAccountUsage(db, anthropic)).toBe(false);

    // With an active account → fetch + snapshot.
    seedAccounts({ snap2: { identifier: "s", username: "s@example.com", description: "", lastUsed: null } });
    setActive("snap2");
    expect(await captureActiveAccountUsage(db, anthropic)).toBe(true);
    expect(snapshotCount("snap2")).toBe(1);
  });
});

// ---- Phase 4: batch attribution + usage-history + timeline endpoints ----

describe("batch accountsAtTimes (Phase 4)", () => {
  test("resolves each timestamp's account in one call, matching per-call accountAtTime", () => {
    // Seed three switches across known instants.
    const log = createAccountSwitchLog(db);
    // Bypass appendSwitch so we control switched_at precisely.
    db.exec("INSERT INTO account_switches (switched_at, account_id, previous_account_id) VALUES " +
      "('2026-05-01T00:00:00.000Z', 'a1', NULL)," +
      "('2026-05-02T00:00:00.000Z', 'a2', 'a1')," +
      "('2026-05-03T00:00:00.000Z', 'a3', 'a2')");

    const beforeAny = "2026-04-30T12:00:00.000Z";
    const afterFirst = "2026-05-01T12:00:00.000Z";
    const afterSecond = "2026-05-02T12:00:00.000Z";
    const afterThird = "2026-05-03T12:00:00.000Z";
    const afterAll = "2026-05-04T00:00:00.000Z";
    const inputs = [beforeAny, afterFirst, afterSecond, afterThird, afterAll];
    const batch = log.accountsAtTimes({ timestampIsos: inputs });
    expect(batch.get(beforeAny)).toBeNull();
    expect(batch.get(afterFirst)).toBe("a1");
    expect(batch.get(afterSecond)).toBe("a2");
    expect(batch.get(afterThird)).toBe("a3");
    expect(batch.get(afterAll)).toBe("a3");

    // Sanity: each entry agrees with the existing single-lookup helper.
    for (const ts of inputs) {
      expect(batch.get(ts)).toBe(log.accountAtTime(ts));
    }
  });

  test("returns an empty Map for empty input without touching the DB", () => {
    const log = createAccountSwitchLog(db);
    expect(log.accountsAtTimes({ timestampIsos: [] }).size).toBe(0);
  });
});

describe("GET /accounts/usage-history (Phase 4)", () => {
  // Minimal UsageLimits fixture used to populate the snapshot rows under test.
  function buildResult(plan: string | null, sessionPct: number | null): UsageLimits {
    return {
      available: true,
      plan,
      session: sessionPct === null ? null : { used_pct: sessionPct, resets_at: null },
      weekly: [
        { name: "7-day", used_pct: 20, reset_at: null, message: null },
        { name: "Sonnet (7-day)", used_pct: 5, reset_at: null, message: null },
      ],
      extra_usage: null,
      fetched_at: nowIso(),
      status: "ok",
      notice: null,
      stale: false,
    };
  }

  test("returns the per-account time series with weekly fanned out by window name", async () => {
    seedAccounts({ a1: { identifier: "a", username: "a@example.com", description: "", lastUsed: null } });
    captureUsageSnapshot({ db, accountId: "a1", result: buildResult("Max (5x)", 10) });
    captureUsageSnapshot({ db, accountId: "a1", result: buildResult("Max (5x)", 20) });

    const res = await get("/usage-history?account_id=a1");
    expect(res.status).toBe(200);
    const body = await res.json() as {
      account_id: string;
      points: Array<{ timestamp: string; session_used_pct: number | null; weekly: Record<string, number | null> }>;
    };
    expect(body.account_id).toBe("a1");
    expect(body.points).toHaveLength(2);
    expect(body.points[0]!.session_used_pct).toBe(10);
    expect(body.points[1]!.session_used_pct).toBe(20);
    expect(body.points[0]!.weekly["7-day"]).toBe(20);
    expect(body.points[0]!.weekly["Sonnet (7-day)"]).toBe(5);
  });

  test("defaults to the currently-active account when account_id is omitted", async () => {
    seedAccounts({ live: { identifier: "live", username: "live@example.com", description: "", lastUsed: null } });
    setActive("live");
    captureUsageSnapshot({ db, accountId: "live", result: buildResult(null, 42) });

    const res = await get("/usage-history");
    const body = await res.json() as { account_id: string; points: Array<{ session_used_pct: number | null }> };
    expect(body.account_id).toBe("live");
    expect(body.points[0]?.session_used_pct).toBe(42);
  });

  test("404 when no account is specified and no active pointer exists", async () => {
    const res = await get("/usage-history");
    expect(res.status).toBe(404);
  });
});

describe("GET /accounts/timeline (Phase 4)", () => {
  beforeEach(() => {
    db.exec("INSERT INTO account_switches (switched_at, account_id, previous_account_id) VALUES " +
      "('2026-05-01T00:00:00.000Z', 'a1', NULL)," +
      "('2026-05-02T00:00:00.000Z', 'a2', 'a1')," +
      "('2026-05-03T00:00:00.000Z', 'a3', 'a2')");
  });

  test("returns all transitions when no window is specified, active_at_from null", async () => {
    const res = await get("/timeline");
    const body = await res.json() as {
      active_at_from: string | null;
      transitions: Array<{ switched_at: string; account_id: string; previous_account_id: string | null }>;
    };
    expect(body.active_at_from).toBeNull();
    expect(body.transitions.map((t) => t.account_id)).toEqual(["a1", "a2", "a3"]);
  });

  test("filters transitions to the [from, to] window and reports the account active at `from`", async () => {
    const res = await get("/timeline?from=2026-05-02T06:00:00.000Z&to=2026-05-03T06:00:00.000Z");
    const body = await res.json() as {
      active_at_from: string | null;
      transitions: Array<{ account_id: string }>;
    };
    // `from` is between switches #2 and #3, so the account active at `from` is a2.
    expect(body.active_at_from).toBe("a2");
    // Only switch #3 falls inside the window.
    expect(body.transitions.map((t) => t.account_id)).toEqual(["a3"]);
  });
});
