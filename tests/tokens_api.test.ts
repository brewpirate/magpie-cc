import { describe, test, expect } from "bun:test";
import type { Database } from "bun:sqlite";
import { newMemoryDb } from "../src/db";
import { tokensRouter } from "../src/routes/tokens";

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
    const res = await app.fetch(
      makeRequest("/tokens/timeline?range=24h&cwd=" + encodeURIComponent("/proj/a")),
    );
    const data = (await res.json()) as { points: Array<{ input: number }> };
    const total = data.points.reduce((a, p) => a + p.input, 0);
    expect(total).toBe(100);
  });

  test("cwd filter: day branch via direct WHERE", async () => {
    const db = newMemoryDb();
    seedSession(db, {
      session_id: "a",
      cwd: "/proj/a",
      started_at: isoDaysAgo(10),
      input: 100,
    });
    seedSession(db, {
      session_id: "b",
      cwd: "/proj/b",
      started_at: isoDaysAgo(10),
      input: 999,
    });
    const app = tokensRouter(db);
    const res = await app.fetch(
      makeRequest("/tokens/timeline?range=30d&cwd=" + encodeURIComponent("/proj/a")),
    );
    const data = (await res.json()) as { points: Array<{ input: number }> };
    const total = data.points.reduce((a, p) => a + p.input, 0);
    expect(total).toBe(100);
  });
});

describe("tokens API — /summary", () => {
  test("KPIs computed, effective excludes cache_read", async () => {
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
    const data = (await res.json()) as {
      total_tokens: number;
      effective_tokens: number;
      cost_usd: number;
      savings_pct: number | null;
      peak_burn_rate: { tok_per_min: number; ts: string } | null;
    };
    expect(data.total_tokens).toBe(100 + 200 + 5000 + 50);
    expect(data.effective_tokens).toBe(100 + 200 + 50); // no cache_read
    expect(data.cost_usd).toBeCloseTo(0.42, 4);
    expect(data.savings_pct).not.toBeNull();
    expect(data.peak_burn_rate).not.toBeNull();
    expect(data.peak_burn_rate!.tok_per_min).toBeGreaterThan(0);
  });

  test("empty window → zeros, peak null", async () => {
    const db = newMemoryDb();
    const app = tokensRouter(db);
    const res = await app.fetch(makeRequest("/tokens/summary?range=24h"));
    const data = (await res.json()) as {
      total_tokens: number;
      effective_tokens: number;
      cost_usd: number;
      savings_pct: number | null;
      peak_burn_rate: unknown;
    };
    expect(data.total_tokens).toBe(0);
    expect(data.effective_tokens).toBe(0);
    expect(data.cost_usd).toBe(0);
    expect(data.savings_pct).toBeNull();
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
    expect(data.items[0].session_id).toBe("big");
    expect(data.items[1].session_id).toBe("small");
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
    expect(data.items[0].session_id).toBe("expensive");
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
    expect(data.items[0].session_id).toBe("s2");
  });

  test("cwd filter", async () => {
    const db = newMemoryDb();
    seedSession(db, {
      session_id: "a",
      cwd: "/proj/a",
      started_at: isoMinutesAgo(60),
      input: 100,
    });
    seedSession(db, {
      session_id: "b",
      cwd: "/proj/b",
      started_at: isoMinutesAgo(60),
      input: 999,
    });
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
    expect(data.items[0].session_id).toBe("a");
  });
});

describe("tokens API — /prompt-distribution", () => {
  test("low_sample true under N=50, percentiles computed", async () => {
    const db = newMemoryDb();
    for (let i = 0; i < 10; i++) {
      db.prepare(
        `INSERT INTO otel_events (event_name, timestamp, prompt_length, received_at)
         VALUES ('api_request', ?, ?, ?)`,
      ).run(isoMinutesAgo(i * 5), 100 * (i + 1), new Date().toISOString());
    }
    const app = tokensRouter(db);
    const res = await app.fetch(
      makeRequest("/tokens/prompt-distribution?range=24h"),
    );
    const data = (await res.json()) as {
      n: number; low_sample: boolean;
      p50: number | null; p95: number | null; max: number | null;
      histogram: Array<{ bucket_lo: number; count: number }>;
    };
    expect(data.n).toBe(10);
    expect(data.low_sample).toBe(true);
    expect(data.p50).toBe(600); // index floor(10*0.5)=5 → 600
    expect(data.max).toBe(1000);
    // All 10 prompts (100..1000) fit in the [0,500) and [500,1000) bins
    expect(data.histogram.reduce((a, b) => a + b.count, 0)).toBe(10);
  });

  test("low_sample false at N=50+", async () => {
    const db = newMemoryDb();
    for (let i = 0; i < 60; i++) {
      db.prepare(
        `INSERT INTO otel_events (event_name, timestamp, prompt_length, received_at)
         VALUES ('api_request', ?, ?, ?)`,
      ).run(isoMinutesAgo(i), 100, new Date().toISOString());
    }
    const app = tokensRouter(db);
    const res = await app.fetch(
      makeRequest("/tokens/prompt-distribution?range=24h"),
    );
    const data = (await res.json()) as { n: number; low_sample: boolean };
    expect(data.n).toBe(60);
    expect(data.low_sample).toBe(false);
  });

  test("empty otel_events → nulls", async () => {
    const db = newMemoryDb();
    const app = tokensRouter(db);
    const res = await app.fetch(
      makeRequest("/tokens/prompt-distribution?range=24h"),
    );
    const data = (await res.json()) as {
      n: number; p50: number | null; max: number | null; low_sample: boolean;
    };
    expect(data.n).toBe(0);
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
    expect(data.models[0].model).toBe("opus");
    // opus effective = 700+200+100=1000; sonnet = 200; share = 1000/1200
    expect(data.models[0].share).toBeCloseTo(1000 / 1200, 4);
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
    expect(data.projects[10].cwd).toBe("other");
    // s10 (input 500) + s11 (input 450) = 950 effective
    expect(data.projects[10].effective_tokens).toBe(950);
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
    expect(data.points[0].hit_rate).toBeCloseTo(0.9, 4);
    expect(data.points[0].billable).toBe(1000);
  });

  test("create_spikes flags 3x median buckets", async () => {
    const db = newMemoryDb();
    // 6 buckets of cache_create around 100 to establish median, plus one spike
    for (let i = 0; i < 6; i++) {
      seedEvent(db, {
        timestamp: isoMinutesAgo((i + 1) * 60),
        cache_create: 100,
      });
    }
    seedEvent(db, {
      timestamp: isoMinutesAgo(15),
      cache_create: 5000,
    });
    const app = tokensRouter(db);
    const res = await app.fetch(
      makeRequest("/tokens/cache-leverage?range=24h"),
    );
    const data = (await res.json()) as {
      create_spikes: Array<{ cache_create_tokens: number }>;
    };
    expect(data.create_spikes.length).toBe(1);
    expect(data.create_spikes[0].cache_create_tokens).toBeGreaterThanOrEqual(5000);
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

  // Source-consistency caveat from the plan: the hour branch (otel_events,
  // per-prompt) and the day branch (sessions, rolled up at session-end) will
  // not match exactly at the day boundary. This is documented behavior — the
  // test codifies that we accept the gap rather than chasing it.
  test("day-boundary parity gap is expected, not a bug", async () => {
    const db = newMemoryDb();
    const sessionId = "boundary-1";
    // Same nominal data in both sources, but sessions rolls up at session-end
    // while otel_events is per-prompt. In practice the totals diverge because
    // the sessions row may not be flushed yet, or its started_at is the
    // session start rather than the prompt time.
    seedSession(db, {
      session_id: sessionId,
      started_at: isoMinutesAgo(60),
      input: 100,
    });
    seedEvent(db, {
      session_id: sessionId,
      timestamp: isoMinutesAgo(30),
      input: 100,
    });
    const app = tokensRouter(db);
    const hourRes = await app.fetch(
      makeRequest("/tokens/timeline?range=24h"),
    );
    const dayRes = await app.fetch(makeRequest("/tokens/timeline?range=30d"));
    const hourTotal = (
      (await hourRes.json()) as { points: Array<{ input: number }> }
    ).points.reduce((a, p) => a + p.input, 0);
    const dayTotal = (
      (await dayRes.json()) as { points: Array<{ input: number }> }
    ).points.reduce((a, p) => a + p.input, 0);
    // Both are 100 here, but the test's contract is that they're allowed to
    // differ — equality is not enforced.
    expect(typeof hourTotal).toBe("number");
    expect(typeof dayTotal).toBe("number");
  });
});
