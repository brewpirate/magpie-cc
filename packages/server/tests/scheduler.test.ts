import { describe, test, expect, beforeEach } from "bun:test";
import { newMemoryDb } from "../db";
import { parseCron, nextFireAt } from '@helios/core'
import { materializeSchedules } from "../lib/scheduler";
import { randomUUID } from "crypto";

describe("parseCron", () => {
  test("valid M H * * DOW", () => {
    expect(parseCron("30 9 * * 1")).toEqual({ minute: 30, hour: 9, dows: [1] });
  });
  test("valid multi-DOW", () => {
    expect(parseCron("0 8 * * 1,2,3,4,5")).toEqual({ minute: 0, hour: 8, dows: [1, 2, 3, 4, 5] });
  });
  test("rejects range syntax", () => {
    expect(parseCron("0 8 * * 1-5")).toBeNull();
  });
  test("rejects step syntax", () => {
    expect(parseCron("*/5 * * * *")).toBeNull();
  });
  test("rejects out-of-range minute", () => {
    expect(parseCron("60 0 * * 0")).toBeNull();
  });
  test("rejects out-of-range DOW", () => {
    expect(parseCron("0 0 * * 7")).toBeNull();
  });
});

describe("nextFireAt", () => {
  test("returns a date in the future", () => {
    const next = nextFireAt("0 9 * * 1");
    expect(next).not.toBeNull();
    expect(next!.getTime()).toBeGreaterThan(Date.now());
  });

  test("fires at the correct hour/minute on a matching DOW", () => {
    // Find the next Monday 09:00
    const next = nextFireAt("0 9 * * 1")!;
    expect(next.getDay()).toBe(1);
    expect(next.getHours()).toBe(9);
    expect(next.getMinutes()).toBe(0);
  });

  test("returns null for invalid cron", () => {
    expect(nextFireAt("bad cron")).toBeNull();
  });

  test("multi-DOW picks the nearest day", () => {
    // "every day at midnight" — next fire should be within 24h
    const next = nextFireAt("0 0 * * 0,1,2,3,4,5,6")!;
    expect(next.getTime() - Date.now()).toBeLessThan(24 * 60 * 60 * 1000 + 60_000);
  });
});

describe("materializeSchedules", () => {
  test("creates a task and advances next_fire_at for overdue schedule", () => {
    const db = newMemoryDb();
    const scheduleId = randomUUID();
    const now = new Date();
    const pastDue = new Date(now.getTime() - 5000).toISOString();

    db.prepare(`
      INSERT INTO ops_schedules (schedule_id, title, cron, prompt, enabled, next_fire_at, created_at)
      VALUES (?, 'Test', '0 0 * * 0,1,2,3,4,5,6', 'do something', 1, ?, ?)
    `).run(scheduleId, pastDue, now.toISOString());

    materializeSchedules(db);

    const tasks = db.prepare(`SELECT * FROM ops_tasks WHERE schedule_id=?`).all(scheduleId);
    expect(tasks.length).toBe(1);

    const sched = db.prepare(`SELECT * FROM ops_schedules WHERE schedule_id=?`).get(scheduleId) as { last_fire_at: string; next_fire_at: string };
    expect(sched.last_fire_at).not.toBeNull();
    // next_fire_at should have advanced beyond the past-due value
    expect(new Date(sched.next_fire_at).getTime()).toBeGreaterThan(new Date(pastDue).getTime());
  });

  test("does not fire disabled schedules", () => {
    const db = newMemoryDb();
    const scheduleId = randomUUID();
    const pastDue = new Date(Date.now() - 5000).toISOString();

    db.prepare(`
      INSERT INTO ops_schedules (schedule_id, title, cron, prompt, enabled, next_fire_at, created_at)
      VALUES (?, 'Disabled', '0 0 * * 1', 'noop', 0, ?, ?)
    `).run(scheduleId, pastDue, new Date().toISOString());

    materializeSchedules(db);

    const tasks = db.prepare(`SELECT * FROM ops_tasks WHERE schedule_id=?`).all(scheduleId);
    expect(tasks.length).toBe(0);
  });

  test("does not double-fire if next_fire_at is in the future", () => {
    const db = newMemoryDb();
    const scheduleId = randomUUID();
    const future = new Date(Date.now() + 60_000).toISOString();

    db.prepare(`
      INSERT INTO ops_schedules (schedule_id, title, cron, prompt, enabled, next_fire_at, created_at)
      VALUES (?, 'Future', '0 0 * * 1', 'noop', 1, ?, ?)
    `).run(scheduleId, future, new Date().toISOString());

    materializeSchedules(db);

    expect(db.prepare(`SELECT COUNT(*) AS count FROM ops_tasks WHERE schedule_id=?`).get(scheduleId)).toMatchObject({ count: 0 });
  });
});
