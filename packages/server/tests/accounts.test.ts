/**
 * Unit tests for the accounts route: GET / and POST /:id/switch.
 * Uses CLAUDE_SWITCH_DIR and CLAUDE_CREDS_PATH env vars to redirect all
 * file I/O to a temp directory so no real ~/.claude-switch is touched.
 */
import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { accountsRouter } from "../routes/accounts";
import { UsageLimitsSchema } from "@helios/core";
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
});
