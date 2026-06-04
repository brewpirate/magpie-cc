import { describe, test, expect } from "bun:test";
import { newMemoryDb } from "../db";
import { tasksRouter } from "../routes/tasks";
import { makeRequest, noopDispatcher, expectRowValidationError } from "./helpers";
import { seedTask, seedInvalidTaskRow } from "./seed";

// Build a tasks router over a fresh db pre-seeded with one task of the given
// status, returning the rig plus the seeded task id. Replaces the
// `newMemoryDb() + tasksRouter(...) + seedTask({...})` block the
// cancel/delete state tests open with.
function makeTasksAppWithTask(args: {
  status: string;
  title?: string;
}): {
  db: ReturnType<typeof newMemoryDb>;
  app: ReturnType<typeof tasksRouter>;
  id: string;
} {
  const db = newMemoryDb();
  const app = tasksRouter(db, noopDispatcher());
  const id = seedTask({ db, status: args.status, title: args.title });
  return { db, app, id };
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
    const { app, id } = makeTasksAppWithTask({ status: "completed", title: "Done" });

    const res = await app.fetch(makeRequest("PATCH", `/${id}/cancel`));
    expect(res.status).toBe(400);
  });

  test("DELETE /:id removes completed task", async () => {
    const { db, app, id } = makeTasksAppWithTask({ status: "completed", title: "Done" });

    const res = await app.fetch(makeRequest("DELETE", `/${id}`));
    expect(res.status).toBe(200);
    expect(db.prepare(`SELECT 1 FROM ops_tasks WHERE task_id=?`).get(id)).toBeNull();
  });

  test("DELETE /:id returns 400 for running task", async () => {
    const { app, id } = makeTasksAppWithTask({ status: "running", title: "Running" });

    const res = await app.fetch(makeRequest("DELETE", `/${id}`));
    expect(res.status).toBe(400);
  });

  test("GET /tasks returns 500 when a row violates the schema", async () => {
    const db = newMemoryDb();
    const app = tasksRouter(db, noopDispatcher());
    seedInvalidTaskRow({ db });

    const res = await app.fetch(makeRequest("GET", "/"));
    await expectRowValidationError({ response: res, table: "ops_tasks" });
  });

  test("GET /:id returns 500 when the row violates the schema", async () => {
    const db = newMemoryDb();
    const app = tasksRouter(db, noopDispatcher());
    const id = seedInvalidTaskRow({ db });

    const res = await app.fetch(makeRequest("GET", `/${id}`));
    await expectRowValidationError({ response: res, table: "ops_tasks" });
  });
});
