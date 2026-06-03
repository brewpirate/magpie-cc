import { describe, test, expect } from "bun:test";
import type { Database } from "bun:sqlite";
import { OpenAPIHono } from "@hono/zod-openapi";
import { newMemoryDb } from "../db";
import { tokensRouter } from "../routes/tokens";

function makeRequest(path: string) {
  return new Request(`http://localhost${path}`);
}

// Seed a session with given tokens. started_at controls which day-bucket it
// lands in for the >7d daily branch.
function seedSession(
  db: Database,
  args: {
    session_id: string;
    cwd?: string;
    model?: string;
    started_at: string;
    input?: number;
    output?: number;
    cache_read?: number;
    cache_create?: number;
    cost_usd?: number | null;
  },
) {
  const total =
    (args.input ?? 0) +
    (args.output ?? 0) +
    (args.cache_read ?? 0) +
    (args.cache_create ?? 0);
  const effective = (args.input ?? 0) + (args.output ?? 0) + (args.cache_create ?? 0);
  db.prepare(
    `INSERT INTO sessions (session_id, source, cwd, model, started_at,
      input_tokens, output_tokens, cache_read_tokens, cache_create_tokens,
      total_tokens, effective_tokens, cost_usd, synced_at)
     VALUES (?, 'ide', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    args.session_id,
    args.cwd ?? null,
    args.model ?? "claude-opus",
    args.started_at,
    args.input ?? 0,
    args.output ?? 0,
    args.cache_read ?? 0,
    args.cache_create ?? 0,
    total,
    effective,
    args.cost_usd ?? null,
    new Date().toISOString(),
  );
}

// Seed an otel_event row at a specific timestamp.
function seedEvent(
  db: Database,
  args: {
    session_id?: string;
    timestamp: string;
    event_name?: string;
    input?: number;
    output?: number;
    cache_read?: number;
    cache_create?: number;
    cost_usd?: number | null;
  },
) {
  db.prepare(
    `INSERT INTO otel_events (event_name, session_id, timestamp,
      input_tokens, output_tokens, cache_read_tokens, cache_create_tokens, cost_usd, received_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    args.event_name ?? "api_request",
    args.session_id ?? null,
    args.timestamp,
    args.input ?? 0,
    args.output ?? 0,
    args.cache_read ?? 0,
    args.cache_create ?? 0,
    args.cost_usd ?? null,
    new Date().toISOString(),
  );
}

const isoNow = () => new Date().toISOString();
const isoMinutesAgo = (m: number) =>
  new Date(Date.now() - m * 60_000).toISOString();
const isoDaysAgo = (d: number) =>
  new Date(Date.now() - d * 86_400_000).toISOString();

// Seed the canonical two-project pair used by every cwd-filter test: session
// "a" under /proj/a with 100 input tokens and session "b" under /proj/b with
// 999, both started at the same instant. Replaces the verbatim pair of
// seedSession calls those tests open with — the fixture values (100 vs 999,
// /proj/a vs /proj/b) are the shared knowledge the cwd assertions depend on.
function seedProjectPair(
  db: Database,
  args: { started_at: string },
): void {
  seedSession(db, {
    session_id: "a",
    cwd: "/proj/a",
    started_at: args.started_at,
    input: 100,
  });
  seedSession(db, {
    session_id: "b",
    cwd: "/proj/b",
    started_at: args.started_at,
    input: 999,
  });
}

// Seed one cache_create otel_event per entry in `hoursAgo`, each carrying the
// same `tokens` value. Replaces the `for (…) seedEvent(db, { timestamp:
// isoMinutesAgo(h * 60), cache_create: 100 })` loop the /cache-leverage spike
// tests use to establish a trailing median — the hourly-bucket cache_create
// fixture is the shared knowledge. Callers pass the explicit hour offsets so
// each test keeps control of its own bucket placement.
function seedHourlyCacheCreateEvents(
  db: Database,
  args: { hoursAgo: number[]; tokens: number },
): void {
  const { hoursAgo, tokens } = args;
  for (const hourOffset of hoursAgo) {
    seedEvent(db, {
      timestamp: isoMinutesAgo(hourOffset * 60),
      cache_create: tokens,
    });
  }
}

// Insert `count` api_request otel_events carrying a prompt_length, one per
// minute going back from now. Replaces the `for (…) db.prepare("INSERT INTO
// otel_events (… prompt_length …)")` loop duplicated across the
// /prompt-distribution tests — the otel_events column set the route reads is
// the shared knowledge. `promptLength` may be a fixed number (every row) or a
// per-index function (e.g. ascending sizes).
function seedPromptLengthEvents(
  db: Database,
  args: { count: number; promptLength: number | ((index: number) => number) },
): void {
  const { count, promptLength } = args;
  for (let eventIndex = 0; eventIndex < count; eventIndex++) {
    const length =
      typeof promptLength === "function" ? promptLength(eventIndex) : promptLength;
    db.prepare(
      `INSERT INTO otel_events (event_name, timestamp, prompt_length, received_at)
       VALUES ('api_request', ?, ?, ?)`,
    ).run(isoMinutesAgo(eventIndex + 1), length, new Date().toISOString());
  }
}

// The /summary response shape, asserted on by several /summary tests. Declared
// once so a field rename on the route surfaces in one place rather than every
// `(await res.json()) as { … }` cast that mirrored it.
type SummaryResponse = {
  total_tokens: number;
  effective_tokens: number;
  cost_usd: number;
  cache_read_share: number | null;
  peak_burn_rate: {
    tok_per_min: number;
    window_minutes: number;
    timestamp: string;
  } | null;
};

// Build a /tokens/timeline query string with URL-encoded `from`/`to` bounds.
// Replaces the `\`/tokens/timeline?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}\``
// template repeated across the custom-range timeline tests.
function timelineRangePath(args: { from: string; to: string }): string {
  return `/tokens/timeline?from=${encodeURIComponent(args.from)}&to=${encodeURIComponent(args.to)}`;
}

// Fetch a /tokens/timeline response for a from/to window and return its
// resolved `bucket`. Replaces the fetch-then-`(await x.json() as { bucket })`
// block the bucket-boundary test repeats for its within / beyond probes.
async function fetchTimelineBucket(
  app: OpenAPIHono,
  args: { from: string; to: string },
): Promise<string> {
  const res = await app.fetch(makeRequest(timelineRangePath(args)));
  return ((await res.json()) as { bucket: string }).bucket;
}

// Fetch a /tokens/timeline response and return the summed `input` across all
// points. Replaces the `(await res.json()) as { points: … }; points.reduce(…)`
// parse-and-sum block the cwd-filter timeline tests repeat — the timeline
// points response shape is the shared knowledge.
async function fetchTimelineInputTotal(
  app: OpenAPIHono,
  path: string,
): Promise<number> {
  const res = await app.fetch(makeRequest(path));
  const data = (await res.json()) as { points: Array<{ input: number }> };
  return data.points.reduce((runningTotal, point) => runningTotal + point.input, 0);
}

describe("tokens API — account_id facet (issue #306, Phase 4)", () => {
  test("daily timeline restricts to the picked account's sessions", async () => {
    const db = newMemoryDb();
    // Two account switches well before the seeded sessions so the
    // correlated-subquery attribution resolves cleanly.
    db.prepare(
      "INSERT INTO account_switches (switched_at, account_id, previous_account_id) VALUES " +
        "('2026-05-01T00:00:00.000Z', 'acct-a', NULL)," +
        "('2026-05-15T00:00:00.000Z', 'acct-b', 'acct-a')",
    ).run();
    // Two sessions on the same day so each clearly attributes to a
    // different account, with distinct input-token totals so the filter's
    // effect is visible at the aggregate level.
    seedSession(db, {
      session_id: "owned-by-a",
      started_at: "2026-05-10T12:00:00.000Z",
      input: 1000,
    });
    seedSession(db, {
      session_id: "owned-by-b",
      started_at: "2026-05-20T12:00:00.000Z",
      input: 333,
    });
    const app = tokensRouter(db);
    // 30d window won't reach back to 2026-05; use explicit from/to so the
    // test pins to the seeded sessions regardless of current wall-clock.
    const from = "2026-05-01T00:00:00.000Z";
    const to = "2026-05-31T00:00:00.000Z";
    const url = (accountSegment: string): string =>
      `/tokens/timeline?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}${accountSegment}`;
    const allRes = await app.fetch(makeRequest(url("")));
    const all = (await allRes.json()) as { points: Array<{ input: number }> };
    expect(all.points.reduce((sum, point) => sum + point.input, 0)).toBe(1333);
    const onlyARes = await app.fetch(makeRequest(url("&account_id=acct-a")));
    const onlyA = (await onlyARes.json()) as { points: Array<{ input: number }> };
    expect(onlyA.points.reduce((sum, point) => sum + point.input, 0)).toBe(1000);
    const onlyBRes = await app.fetch(makeRequest(url("&account_id=acct-b")));
    const onlyB = (await onlyBRes.json()) as { points: Array<{ input: number }> };
    expect(onlyB.points.reduce((sum, point) => sum + point.input, 0)).toBe(333);
  });
});

describe("tokens API — /timeline", () => {
  test("auto-bucket: 24h → hour", async () => {
    const db = newMemoryDb();
    seedEvent(db, {
      timestamp: isoMinutesAgo(30),
      input: 100,
      output: 50,
      cache_read: 200,
    });
    const app = tokensRouter(db);
    const res = await app.fetch(makeRequest("/tokens/timeline?range=24h"));
    expect(res.status).toBe(200);
    const data = (await res.json()) as { bucket: string; points: unknown[] };
    expect(data.bucket).toBe("hour");
    expect(data.points.length).toBeGreaterThan(0);
  });

  test("auto-bucket: 30d → day, sources sessions", async () => {
    const db = newMemoryDb();
    // Within window
    seedSession(db, {
      session_id: "s1",
      started_at: isoDaysAgo(10),
      input: 1000,
      output: 500,
      cache_create: 200,
    });
    // Outside window
    seedSession(db, {
      session_id: "s2",
      started_at: isoDaysAgo(40),
      input: 9999,
    });
    const app = tokensRouter(db);
    const res = await app.fetch(makeRequest("/tokens/timeline?range=30d"));
    const data = (await res.json()) as {
      bucket: string;
      points: Array<{ input: number }>;
    };
    expect(data.bucket).toBe("day");
    const inputTotal = data.points.reduce((a, p) => a + p.input, 0);
    expect(inputTotal).toBe(1000);
  });

  test("custom from/to: hourly when ≤7d", async () => {
    const db = newMemoryDb();
    seedEvent(db, {
      timestamp: isoMinutesAgo(60),
      input: 50,
      output: 25,
    });
    const from = isoDaysAgo(2);
    const to = isoNow();
    const app = tokensRouter(db);
    const res = await app.fetch(
      makeRequest(
        `/tokens/timeline?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
      ),
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as { bucket: string };
    expect(data.bucket).toBe("hour");
  });

  test("empty window → bucket set, points empty (not null)", async () => {
    const db = newMemoryDb();
    const app = tokensRouter(db);
    const res = await app.fetch(makeRequest("/tokens/timeline?range=24h"));
    const data = (await res.json()) as { bucket: string; points: unknown[] };
    expect(data.bucket).toBe("hour");
    expect(data.points).toEqual([]);
  });

  test("cwd filter: hour branch via JOIN sessions", async () => {
    const db = newMemoryDb();
    seedSession(db, { session_id: "a", cwd: "/proj/a", started_at: isoNow() });
    seedSession(db, { session_id: "b", cwd: "/proj/b", started_at: isoNow() });
    seedEvent(db, { session_id: "a", timestamp: isoMinutesAgo(10), input: 100 });
    seedEvent(db, { session_id: "b", timestamp: isoMinutesAgo(10), input: 999 });
    const app = tokensRouter(db);
    const total = await fetchTimelineInputTotal(
      app,
      "/tokens/timeline?range=24h&cwd=" + encodeURIComponent("/proj/a"),
    );
    expect(total).toBe(100);
  });

  test("cwd filter: day branch via direct WHERE", async () => {
    const db = newMemoryDb();
    seedProjectPair(db, { started_at: isoDaysAgo(10) });
    const app = tokensRouter(db);
    const total = await fetchTimelineInputTotal(
      app,
      "/tokens/timeline?range=30d&cwd=" + encodeURIComponent("/proj/a"),
    );
    expect(total).toBe(100);
  });
});

describe("tokens API — /summary", () => {
  test("KPIs computed, effective excludes cache_read, cache_read_share is the read fraction", async () => {
    const db = newMemoryDb();
    seedEvent(db, {
      timestamp: isoMinutesAgo(15),
      input: 100,
      output: 200,
      cache_read: 5000,
      cache_create: 50,
      cost_usd: 0.42,
    });
    const app = tokensRouter(db);
    const res = await app.fetch(makeRequest("/tokens/summary?range=24h"));
    const data = (await res.json()) as SummaryResponse;
    const total = 100 + 200 + 5000 + 50;
    expect(data.total_tokens).toBe(total);
    expect(data.effective_tokens).toBe(100 + 200 + 50); // no cache_read
    expect(data.cost_usd).toBeCloseTo(0.42, 4);
    // cache_read_share = cache_read / total = 5000 / 5350
    expect(data.cache_read_share).toBeCloseTo(5000 / total, 6);
    expect(data.peak_burn_rate).not.toBeNull();
    expect(data.peak_burn_rate!.window_minutes).toBe(5);
    // Single event of 100+200=300 tokens → 300/5 = 60 tok/min average
    expect(data.peak_burn_rate!.tok_per_min).toBe(60);
  });

  test("empty window → zeros, peak null", async () => {
    const db = newMemoryDb();
    const app = tokensRouter(db);
    const res = await app.fetch(makeRequest("/tokens/summary?range=24h"));
    const data = (await res.json()) as SummaryResponse;
    expect(data.total_tokens).toBe(0);
    expect(data.effective_tokens).toBe(0);
    expect(data.cost_usd).toBe(0);
    expect(data.cache_read_share).toBeNull();
    expect(data.peak_burn_rate).toBeNull();
  });
});

describe("tokens API — /sessions", () => {
  test("default sort: effective_tokens DESC", async () => {
    const db = newMemoryDb();
    seedSession(db, {
      session_id: "small",
      started_at: isoMinutesAgo(60),
      input: 10,
      output: 5,
      cache_create: 5,
    });
    seedSession(db, {
      session_id: "big",
      started_at: isoMinutesAgo(60),
      input: 1000,
      output: 500,
      cache_create: 100,
    });
    const app = tokensRouter(db);
    const res = await app.fetch(makeRequest("/tokens/sessions?range=24h"));
    const data = (await res.json()) as { items: Array<{ session_id: string }>; total: number };
    expect(data.total).toBe(2);
    expect(data.items[0]!.session_id).toBe("big");
    expect(data.items[1]!.session_id).toBe("small");
  });

  test("sort by cost", async () => {
    const db = newMemoryDb();
    seedSession(db, {
      session_id: "cheap",
      started_at: isoMinutesAgo(60),
      input: 100,
      cost_usd: 0.05,
    });
    seedSession(db, {
      session_id: "expensive",
      started_at: isoMinutesAgo(60),
      input: 50,
      cost_usd: 5.0,
    });
    const app = tokensRouter(db);
    const res = await app.fetch(
      makeRequest("/tokens/sessions?range=24h&sort=cost"),
    );
    const data = (await res.json()) as { items: Array<{ session_id: string }> };
    expect(data.items[0]!.session_id).toBe("expensive");
  });

  test("pagination: limit + offset", async () => {
    const db = newMemoryDb();
    for (let i = 0; i < 5; i++) {
      seedSession(db, {
        session_id: `s${i}`,
        started_at: isoMinutesAgo(60),
        input: (5 - i) * 100,
      });
    }
    const app = tokensRouter(db);
    const res = await app.fetch(
      makeRequest("/tokens/sessions?range=24h&limit=2&offset=2"),
    );
    const data = (await res.json()) as {
      items: Array<{ session_id: string }>;
      total: number;
    };
    expect(data.total).toBe(5);
    expect(data.items.length).toBe(2);
    expect(data.items[0]!.session_id).toBe("s2");
  });

  test("cwd filter", async () => {
    const db = newMemoryDb();
    seedProjectPair(db, { started_at: isoMinutesAgo(60) });
    const app = tokensRouter(db);
    const res = await app.fetch(
      makeRequest(
        "/tokens/sessions?range=24h&cwd=" + encodeURIComponent("/proj/a"),
      ),
    );
    const data = (await res.json()) as {
      items: Array<{ session_id: string }>;
      total: number;
    };
    expect(data.total).toBe(1);
    expect(data.items[0]!.session_id).toBe("a");
  });
});

describe("tokens API — /prompt-distribution", () => {
  test("low_sample true under N=50, percentiles computed", async () => {
    const db = newMemoryDb();
    seedPromptLengthEvents(db, {
      count: 10,
      promptLength: (index) => 100 * (index + 1),
    });
    const app = tokensRouter(db);
    const data = await fetchPromptDistribution(app);
    expect(data.count).toBe(10);
    expect(data.low_sample).toBe(true);
    // Nearest-rank p50 for n=10: ceil(5)-1=4 → 5th element (sorted ascending,
    // values 100..1000 in steps of 100) → 500.
    expect(data.p50).toBe(500);
    // p95: ceil(9.5)-1 = 9 → 1000 (max).
    expect(data.p95).toBe(1000);
    expect(data.max).toBe(1000);
    // All 10 prompts (100..1000) fit in the [0,500) and [500,1000) bins
    expect(data.histogram!.reduce((a, b) => a + b.count, 0)).toBe(10);
  });

  test("low_sample false at N=50+", async () => {
    const db = newMemoryDb();
    seedPromptLengthEvents(db, { count: 60, promptLength: 100 });
    const app = tokensRouter(db);
    const data = await fetchPromptDistribution(app);
    expect(data.count).toBe(60);
    expect(data.low_sample).toBe(false);
  });

  test("empty otel_events → nulls", async () => {
    const db = newMemoryDb();
    const app = tokensRouter(db);
    const data = await fetchPromptDistribution(app);
    expect(data.count).toBe(0);
    expect(data.p50).toBeNull();
    expect(data.max).toBeNull();
    expect(data.low_sample).toBe(true);
  });
});

describe("tokens API — /by-model", () => {
  test("groups by model with share computed from effective", async () => {
    const db = newMemoryDb();
    seedSession(db, {
      session_id: "a",
      model: "opus",
      started_at: isoMinutesAgo(60),
      input: 700,
      output: 200,
      cache_create: 100,
    });
    seedSession(db, {
      session_id: "b",
      model: "sonnet",
      started_at: isoMinutesAgo(60),
      input: 100,
      output: 100,
      cache_create: 0,
    });
    const app = tokensRouter(db);
    const res = await app.fetch(makeRequest("/tokens/by-model?range=24h"));
    const data = (await res.json()) as {
      models: Array<{ model: string; share: number; effective_tokens: number }>;
    };
    expect(data.models.length).toBe(2);
    expect(data.models[0]!.model).toBe("opus");
    // opus effective = 700+200+100=1000; sonnet = 200; share = 1000/1200
    expect(data.models[0]!.share).toBeCloseTo(1000 / 1200, 4);
  });
});

describe("tokens API — /by-project", () => {
  test("top 10 + 'other' rollup", async () => {
    const db = newMemoryDb();
    // 12 distinct cwds — top 10 should appear, rest folded into "other"
    for (let i = 0; i < 12; i++) {
      seedSession(db, {
        session_id: `s${i}`,
        cwd: `/proj/${i}`,
        started_at: isoMinutesAgo(60),
        input: 1000 - i * 50,
      });
    }
    const app = tokensRouter(db);
    const res = await app.fetch(makeRequest("/tokens/by-project?range=24h"));
    const data = (await res.json()) as {
      projects: Array<{ cwd: string; effective_tokens: number }>;
    };
    expect(data.projects.length).toBe(11);
    expect(data.projects[10]!.cwd).toBe("other");
    // s10 (input 500) + s11 (input 450) = 950 effective
    expect(data.projects[10]!.effective_tokens).toBe(950);
  });

  test("no rollup row when ≤10 projects", async () => {
    const db = newMemoryDb();
    for (let i = 0; i < 3; i++) {
      seedSession(db, {
        session_id: `s${i}`,
        cwd: `/proj/${i}`,
        started_at: isoMinutesAgo(60),
        input: 100,
      });
    }
    const app = tokensRouter(db);
    const res = await app.fetch(makeRequest("/tokens/by-project?range=24h"));
    const data = (await res.json()) as {
      projects: Array<{ cwd: string }>;
    };
    expect(data.projects.length).toBe(3);
    expect(data.projects.find((p) => p.cwd === "other")).toBeUndefined();
  });
});

describe("tokens API — /cache-leverage", () => {
  test("hit_rate computed per bucket: cache_read / (cache_read + input)", async () => {
    const db = newMemoryDb();
    seedEvent(db, {
      timestamp: isoMinutesAgo(30),
      input: 100,
      cache_read: 900,
    });
    const app = tokensRouter(db);
    const res = await app.fetch(
      makeRequest("/tokens/cache-leverage?range=24h"),
    );
    const data = (await res.json()) as {
      bucket: string;
      points: Array<{ hit_rate: number; billable: number }>;
    };
    expect(data.bucket).toBe("hour");
    expect(data.points.length).toBe(1);
    expect(data.points[0]!.hit_rate).toBeCloseTo(0.9, 4);
    expect(data.points[0]!.billable).toBe(1000);
  });

  test("create_spikes flags 3x median buckets", async () => {
    const db = newMemoryDb();
    // 6 buckets of cache_create around 100 to establish median, plus one spike
    seedHourlyCacheCreateEvents(db, { hoursAgo: [1, 2, 3, 4, 5, 6], tokens: 100 });
    seedEvent(db, {
      timestamp: isoMinutesAgo(15),
      cache_create: 5000,
    });
    const app = tokensRouter(db);
    const createSpikes = await fetchCacheLeverageSpikes(app);
    expect(createSpikes.length).toBe(1);
    expect(createSpikes[0]!.cache_create_tokens).toBeGreaterThanOrEqual(5000);
  });

  test("low-sample: spikes empty when <5 positive buckets", async () => {
    const db = newMemoryDb();
    seedEvent(db, {
      timestamp: isoMinutesAgo(15),
      cache_create: 99999,
    });
    const app = tokensRouter(db);
    const res = await app.fetch(
      makeRequest("/tokens/cache-leverage?range=24h"),
    );
    const data = (await res.json()) as {
      create_spikes: unknown[];
    };
    expect(data.create_spikes).toEqual([]);
  });
});

describe("tokens API — source branching", () => {
  test("hour branch reads otel_events, day branch reads sessions", async () => {
    const db = newMemoryDb();
    // Only in otel_events, recent
    seedEvent(db, {
      timestamp: isoMinutesAgo(10),
      input: 111,
    });
    // Only in sessions, 10 days old
    seedSession(db, {
      session_id: "old",
      started_at: isoDaysAgo(10),
      input: 222,
    });
    const app = tokensRouter(db);
    const hourRes = await app.fetch(
      makeRequest("/tokens/timeline?range=24h"),
    );
    const hourData = (await hourRes.json()) as {
      points: Array<{ input: number }>;
    };
    const hourTotal = hourData.points.reduce((a, p) => a + p.input, 0);
    expect(hourTotal).toBe(111);

    const dayRes = await app.fetch(makeRequest("/tokens/timeline?range=30d"));
    const dayData = (await dayRes.json()) as {
      points: Array<{ input: number }>;
    };
    const dayTotal = dayData.points.reduce((a, p) => a + p.input, 0);
    expect(dayTotal).toBe(222);
  });
});

// Tests added in response to the PR review — math correctness, boundary
// behavior, and previously-untested sort keys. Each test asserts a concrete
// value, not just a shape, so a formula flip will fail loudly.
describe("tokens API — review followup", () => {
  test("/sessions sort=tokens orders by total_tokens", async () => {
    const db = newMemoryDb();
    // Big effective, small total: input=10, cache_read=10000 (excluded from
    // effective). Small effective, big total: input=1000.
    seedSession(db, {
      session_id: "wide",
      started_at: isoMinutesAgo(60),
      input: 10,
      cache_read: 10_000,
    });
    seedSession(db, {
      session_id: "deep",
      started_at: isoMinutesAgo(60),
      input: 1000,
    });
    const app = tokensRouter(db);
    const byTokens = (await (
      await app.fetch(makeRequest("/tokens/sessions?range=24h&sort=tokens"))
    ).json()) as { items: Array<{ session_id: string }> };
    expect(byTokens.items[0]!.session_id).toBe("wide");
    const byEff = (await (
      await app.fetch(makeRequest("/tokens/sessions?range=24h&sort=effective"))
    ).json()) as { items: Array<{ session_id: string }> };
    expect(byEff.items[0]!.session_id).toBe("deep");
  });

  test("/sessions sort=started_at orders newest first", async () => {
    const db = newMemoryDb();
    seedSession(db, { session_id: "old", started_at: isoMinutesAgo(120) });
    seedSession(db, { session_id: "new", started_at: isoMinutesAgo(10) });
    const app = tokensRouter(db);
    const res = await app.fetch(
      makeRequest("/tokens/sessions?range=24h&sort=started_at"),
    );
    const data = (await res.json()) as { items: Array<{ session_id: string }> };
    expect(data.items[0]!.session_id).toBe("new");
  });

  test("/cache-leverage hit_rate is null when bucket has no input/read traffic", async () => {
    const db = newMemoryDb();
    // A bucket with only output and cache_create — denominator is zero.
    seedEvent(db, {
      timestamp: isoMinutesAgo(15),
      output: 500,
      cache_create: 200,
    });
    const app = tokensRouter(db);
    const res = await app.fetch(
      makeRequest("/tokens/cache-leverage?range=24h"),
    );
    const data = (await res.json()) as {
      points: Array<{ hit_rate: number | null }>;
    };
    expect(data.points.length).toBe(1);
    expect(data.points[0]!.hit_rate).toBeNull();
  });

  test("/cache-leverage spike fires only when current > 3× trailing median", async () => {
    const db = newMemoryDb();
    // 6 prior buckets at 100 → trailing median = 100. Threshold = 300.
    // Test the boundary: a bucket exactly at 300 must NOT spike, 301 must spike.
    seedHourlyCacheCreateEvents(db, { hoursAgo: [12, 11, 10, 9, 8, 7], tokens: 100 });
    // At-threshold: 300 — must NOT fire.
    seedEvent(db, {
      timestamp: isoMinutesAgo(2 * 60),
      cache_create: 300,
    });
    // Above threshold by 1 — must fire.
    seedEvent(db, {
      timestamp: isoMinutesAgo(60),
      cache_create: 301,
    });
    const app = tokensRouter(db);
    const createSpikes = await fetchCacheLeverageSpikes(app);
    expect(createSpikes.length).toBe(1);
    expect(createSpikes[0]!.cache_create_tokens).toBe(301);
  });

  test("/prompt-distribution low_sample boundary: false at exactly N=50", async () => {
    const db = newMemoryDb();
    seedPromptLengthEvents(db, { count: 50, promptLength: 100 });
    const app = tokensRouter(db);
    const data = await fetchPromptDistribution(app);
    expect(data.count).toBe(50);
    expect(data.low_sample).toBe(false);
  });

  test("/prompt-distribution percentile picker: p=1.0 returns max", async () => {
    const db = newMemoryDb();
    const promptLengths = [10, 20, 30];
    seedPromptLengthEvents(db, {
      count: promptLengths.length,
      promptLength: (index) => promptLengths[index]!,
    });
    const app = tokensRouter(db);
    const data = await fetchPromptDistribution(app);
    // n=3, sorted [10,20,30].
    // p50: ceil(1.5)-1=1 → 20.
    // p95: ceil(2.85)-1=2 → 30.
    // max: 30.
    expect(data.p50).toBe(20);
    expect(data.p95).toBe(30);
    expect(data.max).toBe(30);
  });

  test("custom from/to bucket boundary: 7d resolves hourly, 7d+1m resolves daily", async () => {
    const app = tokensRouter(newMemoryDb());
    const to = new Date();
    const sevenDays = new Date(to.getTime() - 7 * 86400 * 1000);
    const sevenDaysOneMin = new Date(
      to.getTime() - (7 * 86400 + 60) * 1000 - 1000,
    );

    const withinBucket = await fetchTimelineBucket(app, {
      from: sevenDays.toISOString(),
      to: to.toISOString(),
    });
    expect(withinBucket).toBe("hour");

    const beyondBucket = await fetchTimelineBucket(app, {
      from: sevenDaysOneMin.toISOString(),
      to: to.toISOString(),
    });
    expect(beyondBucket).toBe("day");
  });

  test("from > to is rejected", async () => {
    const app = tokensRouter(newMemoryDb());
    const to = new Date(Date.now() - 3600_000).toISOString();
    const from = new Date().toISOString();
    const res = await app.fetch(makeRequest(timelineRangePath({ from, to })));
    expect(res.status).toBe(400);
  });

  test("range + from/to together is rejected", async () => {
    const app = tokensRouter(newMemoryDb());
    const to = new Date().toISOString();
    const from = new Date(Date.now() - 3600_000).toISOString();
    const res = await app.fetch(
      makeRequest(
        `/tokens/timeline?range=24h&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
      ),
    );
    expect(res.status).toBe(400);
  });

  test("/by-project ignores cwd parameter (route schema doesn't accept it)", async () => {
    // Server-side: extra query params get silently ignored by zod's strip.
    // The contract is that /by-project's response must be identical with and
    // without cwd= in the query string.
    const db = newMemoryDb();
    seedProjectPair(db, { started_at: isoMinutesAgo(60) });
    const app = tokensRouter(db);
    const without = (await (
      await app.fetch(makeRequest("/tokens/by-project?range=24h"))
    ).json()) as { projects: Array<{ cwd: string }> };
    const withCwd = (await (
      await app.fetch(
        makeRequest(
          "/tokens/by-project?range=24h&cwd=" + encodeURIComponent("/proj/a"),
        ),
      )
    ).json()) as { projects: Array<{ cwd: string }> };
    // Identical projects regardless of the cwd param.
    expect(withCwd.projects.length).toBe(without.projects.length);
    expect(withCwd.projects.length).toBe(2);
  });
});

// Seed a tool-call otel_event with tool_name and input_tokens.
function seedToolEvent(
  db: Database,
  args: {
    session_id?: string;
    timestamp: string;
    tool_name: string;
    input_tokens?: number | null;
  },
) {
  db.prepare(
    `INSERT INTO otel_events (event_name, session_id, timestamp, tool_name, input_tokens, received_at)
     VALUES ('tool_result', ?, ?, ?, ?, ?)`,
  ).run(
    args.session_id ?? null,
    args.timestamp,
    args.tool_name,
    args.input_tokens ?? null,
    new Date().toISOString(),
  );
}

// A /prompt-distribution response. Fields are optional since each test reads
// only the subset it asserts on; declared once so a field rename surfaces in
// one place rather than every `(await res.json()) as { … }` cast.
type PromptDistributionResponse = {
  count?: number;
  low_sample?: boolean;
  p50?: number | null;
  p95?: number | null;
  max?: number | null;
  histogram?: Array<{ bucket_lo: number; count: number }>;
};

// Fetch a /tokens/prompt-distribution response and return it parsed. Replaces
// the fetch + `(await res.json()) as { count; low_sample; … }` block the
// distribution tests repeat.
async function fetchPromptDistribution(
  app: OpenAPIHono,
): Promise<PromptDistributionResponse> {
  const res = await app.fetch(
    makeRequest("/tokens/prompt-distribution?range=24h"),
  );
  return (await res.json()) as PromptDistributionResponse;
}

// Fetch a /tokens/cache-leverage response and return its create_spikes array.
// Replaces the fetch + `(await res.json()) as { create_spikes: … }` block the
// spike-detection tests repeat.
async function fetchCacheLeverageSpikes(
  app: OpenAPIHono,
): Promise<Array<{ cache_create_tokens: number }>> {
  const res = await app.fetch(makeRequest("/tokens/cache-leverage?range=24h"));
  const data = (await res.json()) as {
    create_spikes: Array<{ cache_create_tokens: number }>;
  };
  return data.create_spikes;
}

// A /by-tool response row. Every field the route can return is declared here
// (optional, since each test reads only the subset it asserts on) so the
// per-test `(await res.json()) as { tools: Array<{ … }> }` casts collapse to
// one shape — a field rename on the route surfaces in one place.
type ByToolRow = {
  tool_name?: string;
  call_count?: number;
  total_input_tokens?: number;
  p50_input_tokens?: number | null;
  p95_input_tokens?: number | null;
};

// Fetch a /tokens/by-tool response, assert the 200, and return the parsed
// tools array. Replaces the fetch + `expect(res.status).toBe(200)` +
// `(await res.json()) as { tools: … }` block every /by-tool test repeats.
async function fetchByTool(
  app: OpenAPIHono,
  path = "/tokens/by-tool?range=24h",
): Promise<ByToolRow[]> {
  const res = await app.fetch(makeRequest(path));
  expect(res.status).toBe(200);
  const data = (await res.json()) as { tools: ByToolRow[] };
  return data.tools;
}

describe("tokens API — /by-tool", () => {
  test("returns tools ranked by total input tokens", async () => {
    const db = newMemoryDb();
    // Bash: 3 calls with 100, 200, 300 input tokens (total 600)
    seedToolEvent(db, { timestamp: isoMinutesAgo(5), tool_name: "Bash", input_tokens: 100 });
    seedToolEvent(db, { timestamp: isoMinutesAgo(4), tool_name: "Bash", input_tokens: 200 });
    seedToolEvent(db, { timestamp: isoMinutesAgo(3), tool_name: "Bash", input_tokens: 300 });
    // Read: 1 call with 50 input tokens
    seedToolEvent(db, { timestamp: isoMinutesAgo(2), tool_name: "Read", input_tokens: 50 });
    const app = tokensRouter(db);
    const tools = await fetchByTool(app);
    expect(tools.length).toBe(2);
    expect(tools[0]?.tool_name).toBe("Bash");
    expect(tools[0]?.call_count).toBe(3);
    expect(tools[0]?.total_input_tokens).toBe(600);
    expect(tools[1]?.tool_name).toBe("Read");
    expect(tools[1]?.total_input_tokens).toBe(50);
  });

  test("computes p50 and p95 correctly", async () => {
    const db = newMemoryDb();
    // 10 values: 10, 20, 30, 40, 50, 60, 70, 80, 90, 100
    // p50 (nearest rank: ceil(10*0.5)-1 = 4) → values[4] = 50
    // p95 (nearest rank: ceil(10*0.95)-1 = 9) → values[9] = 100
    for (let i = 1; i <= 10; i++) {
      seedToolEvent(db, {
        timestamp: isoMinutesAgo(i + 1),
        tool_name: "WebFetch",
        input_tokens: i * 10,
      });
    }
    const app = tokensRouter(db);
    const tools = await fetchByTool(app);
    const tool = tools[0];
    expect(tool?.tool_name).toBe("WebFetch");
    expect(tool?.p50_input_tokens).toBe(50);
    expect(tool?.p95_input_tokens).toBe(100);
  });

  test("returns empty array when no tool events exist", async () => {
    const db = newMemoryDb();
    // Only non-tool events
    seedEvent(db, { timestamp: isoMinutesAgo(1), input: 100 });
    const app = tokensRouter(db);
    const tools = await fetchByTool(app);
    expect(tools).toEqual([]);
  });

  test("excludes events without input_tokens from p50/p95 but includes in call_count", async () => {
    const db = newMemoryDb();
    seedToolEvent(db, { timestamp: isoMinutesAgo(3), tool_name: "Edit", input_tokens: 100 });
    seedToolEvent(db, { timestamp: isoMinutesAgo(2), tool_name: "Edit", input_tokens: null });
    const app = tokensRouter(db);
    const tools = await fetchByTool(app);
    const tool = tools[0];
    expect(tool?.call_count).toBe(2);
    expect(tool?.p50_input_tokens).toBe(100);
  });

  test("cwd filter excludes events from other sessions", async () => {
    const db = newMemoryDb();
    seedSession(db, { session_id: "s-target", cwd: "/home/user/proj-a", started_at: isoMinutesAgo(10) });
    seedSession(db, { session_id: "s-other", cwd: "/home/user/proj-b", started_at: isoMinutesAgo(10) });
    seedToolEvent(db, { timestamp: isoMinutesAgo(5), tool_name: "Bash", input_tokens: 500, session_id: "s-target" });
    seedToolEvent(db, { timestamp: isoMinutesAgo(4), tool_name: "Bash", input_tokens: 999, session_id: "s-other" });
    const app = tokensRouter(db);
    const tools = await fetchByTool(app, "/tokens/by-tool?range=24h&cwd=/home/user/proj-a");
    expect(tools.length).toBe(1);
    expect(tools[0]?.total_input_tokens).toBe(500);
  });

  test("rejects from-without-to with 400", async () => {
    const db = newMemoryDb();
    const app = tokensRouter(db);
    const res = await app.fetch(makeRequest("/tokens/by-tool?from=2025-01-01T00:00:00Z"));
    expect(res.status).toBe(400);
  });
});

const TOKENS_ROUTES = [
  "/tokens/timeline",
  "/tokens/summary",
  "/tokens/sessions",
  "/tokens/prompt-distribution",
  "/tokens/by-model",
  "/tokens/by-project",
  "/tokens/cache-leverage",
] as const;

describe("tokens routes — OpenAPI error responses", () => {
  test("every tokens route declares 400 + 500 with ErrorSchema", () => {
    const db = newMemoryDb();
    const parent = new OpenAPIHono();
    parent.route("/", tokensRouter(db));
    const doc = parent.getOpenAPIDocument({
      openapi: "3.1.0",
      info: { title: "test", version: "0" },
    });

    for (const path of TOKENS_ROUTES) {
      const responses = doc.paths?.[path]?.get?.responses;
      expect(
        responses,
        `${path} missing GET responses`,
      ).toBeDefined();
      for (const status of ["400", "500"] as const) {
        const entry = responses?.[status] as
          | { content?: { "application/json"?: { schema?: unknown } } }
          | undefined;
        expect(entry, `${path} missing ${status}`).toBeDefined();
        const schema = entry?.content?.["application/json"]?.schema as
          | { type?: string; properties?: { error?: { type?: string } } }
          | undefined;
        expect(schema?.type).toBe("object");
        expect(schema?.properties?.error?.type).toBe("string");
      }
    }
  });
});
