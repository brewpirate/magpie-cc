import { describe, test, expect } from "bun:test";
import { newMemoryDb } from "../db";
import type { Dispatcher } from "../lib/dispatcher";
import { tasksRouter } from "../routes/tasks";
import { makeRequest } from "./helpers";
import { randomUUID } from "crypto";

function noopDispatcher(): Dispatcher {
  return {
    enqueue: () => {},
    emergencyStop: () => {},
    emergencyStopAll: () => {},
    injectMessage: () => true,
    runningCount: () => 0,
    queueDepth: () => 0,
    runningTaskIds: () => [],
  };
}

describe("tasks API", () => {
  test("POST /tasks creates a pending task", async () => {
    const db = newMemoryDb();
    const app = tasksRouter(db, noopDispatcher());
    const res = await app.fetch(makeRequest("POST", "/", { title: "Test", prompt: "do stuff" }));
    expect(res.status).toBe(201);
    const task = await res.json() as { status: string; task_id: string };
    expect(task.status).toBe("pending");
    expect(task.task_id).toMatch(/^[0-9a-f-]{36}$/);
  });

  test("GET /tasks lists tasks", async () => {
    const db = newMemoryDb();
    const app = tasksRouter(db, noopDispatcher());
    await app.fetch(makeRequest("POST", "/", { title: "T1", prompt: "p1" }));
    await app.fetch(makeRequest("POST", "/", { title: "T2", prompt: "p2" }));
    const res = await app.fetch(makeRequest("GET", "/"));
    const data = await res.json() as { total: number };
    expect(data.total).toBe(2);
  });

  test("POST /tasks returns 400 for missing prompt", async () => {
    const db = newMemoryDb();
    const app = tasksRouter(db, noopDispatcher());
    const res = await app.fetch(makeRequest("POST", "/", { title: "No prompt" }));
    expect(res.status).toBe(400);
  });

  test("PATCH /:id/cancel cancels pending task", async () => {
    const db = newMemoryDb();
    const app = tasksRouter(db, noopDispatcher());
    const createRes = await app.fetch(makeRequest("POST", "/", { title: "Cancel me", prompt: "work" }));
    const task = await createRes.json() as { task_id: string };

    const cancelRes = await app.fetch(makeRequest("PATCH", `/${task.task_id}/cancel`));
    expect(cancelRes.status).toBe(200);

    const getRes = await app.fetch(makeRequest("GET", `/${task.task_id}`));
    const detail = await getRes.json() as { task: { status: string } };
    expect(detail.task.status).toBe("cancelled");
  });

  test("PATCH /:id/cancel returns 400 for completed task", async () => {
    const db = newMemoryDb();
    const app = tasksRouter(db, noopDispatcher());
    const id = randomUUID();
    db.prepare(`
      INSERT INTO ops_tasks (task_id, title, prompt, status, created_at)
      VALUES (?, 'Done', 'x', 'completed', ?)
    `).run(id, new Date().toISOString());

    const res = await app.fetch(makeRequest("PATCH", `/${id}/cancel`));
    expect(res.status).toBe(400);
  });

  test("DELETE /:id removes completed task", async () => {
    const db = newMemoryDb();
    const app = tasksRouter(db, noopDispatcher());
    const id = randomUUID();
    db.prepare(`
      INSERT INTO ops_tasks (task_id, title, prompt, status, created_at)
      VALUES (?, 'Done', 'x', 'completed', ?)
    `).run(id, new Date().toISOString());

    const res = await app.fetch(makeRequest("DELETE", `/${id}`));
    expect(res.status).toBe(200);
    expect(db.prepare(`SELECT 1 FROM ops_tasks WHERE task_id=?`).get(id)).toBeNull();
  });

  test("DELETE /:id returns 400 for running task", async () => {
    const db = newMemoryDb();
    const app = tasksRouter(db, noopDispatcher());
    const id = randomUUID();
    db.prepare(`
      INSERT INTO ops_tasks (task_id, title, prompt, status, created_at)
      VALUES (?, 'Running', 'x', 'running', ?)
    `).run(id, new Date().toISOString());

    const res = await app.fetch(makeRequest("DELETE", `/${id}`));
    expect(res.status).toBe(400);
  });

  test("GET /tasks returns 500 when a row violates the schema", async () => {
    const db = newMemoryDb();
    const app = tasksRouter(db, noopDispatcher());
    const id = randomUUID();
    // Seed a row whose status is not in the TaskSchema enum. Mirrors a stale
    // row left over from a renamed enum — would normally hit the new CHECK
    // constraint at the SQL layer, so we suspend CHECK enforcement for this
    // single insert to simulate an existing pre-constraint deployment.
    db.prepare("PRAGMA ignore_check_constraints = 1").run();
    db.prepare(`
      INSERT INTO ops_tasks (task_id, title, prompt, status, created_at)
      VALUES (?, 'Bad', 'x', 'totally_not_a_real_status', ?)
    `).run(id, new Date().toISOString());
    db.prepare("PRAGMA ignore_check_constraints = 0").run();

    const res = await app.fetch(makeRequest("GET", "/"));
    expect(res.status).toBe(500);
    const body = await res.json() as { error: string };
    expect(body.error).toMatch(/ops_tasks row validation failed/i);
  });

  test("GET /:id returns 500 when the row violates the schema", async () => {
    const db = newMemoryDb();
    const app = tasksRouter(db, noopDispatcher());
    const id = randomUUID();
    db.prepare("PRAGMA ignore_check_constraints = 1").run();
    db.prepare(`
      INSERT INTO ops_tasks (task_id, title, prompt, status, created_at)
      VALUES (?, 'Bad', 'x', 'totally_not_a_real_status', ?)
    `).run(id, new Date().toISOString());
    db.prepare("PRAGMA ignore_check_constraints = 0").run();

    const res = await app.fetch(makeRequest("GET", `/${id}`));
    expect(res.status).toBe(500);
    const body = await res.json() as { error: string };
    expect(body.error).toMatch(/ops_tasks row validation failed/i);
  });
});
