import { describe, test, expect, mock } from "bun:test";
import { newMemoryDb } from "../src/db";
import { randomUUID } from "crypto";

const sent: string[] = [];

mock.module("../src/lib/telegram_bot", () => ({
  sendMessage: async (_token: string, _chatId: string, text: string) => {
    sent.push(text);
    return { message_id: 1 };
  },
}));
mock.module("../src/lib/dispatcher", () => ({
  enqueue: () => {},
  emergencyStop: () => {},
  emergencyStopAll: () => {},
  injectMessage: () => true,
}));

import { handleCommand } from "../src/lib/dash_router";

function makeDb() {
  const db = newMemoryDb();
  db.prepare(`INSERT INTO telegram_state (key, value, updated_at) VALUES ('chat_id', 'C1', ?)`).run(new Date().toISOString());
  return db;
}

describe("dash_router", () => {
  test("/start registers chat_id and replies", async () => {
    sent.length = 0;
    const db = makeDb();
    await handleCommand(db, "TOKEN", "C1", "/start");
    expect(sent[0]).toContain("connected");
    const row = db.prepare(`SELECT value FROM telegram_state WHERE key='chat_id'`).get() as { value: string };
    expect(row.value).toBe("C1");
  });

  test("/status replies with counts", async () => {
    sent.length = 0;
    const db = makeDb();
    await handleCommand(db, "TOKEN", "C1", "/status");
    expect(sent[0]).toContain("Status");
    expect(sent[0]).toContain("Running tasks");
  });

  test("/run creates a task", async () => {
    sent.length = 0;
    const db = makeDb();
    await handleCommand(db, "TOKEN", "C1", "/run do the thing");
    const tasks = db.prepare(`SELECT * FROM ops_tasks`).all();
    expect(tasks.length).toBe(1);
    expect((tasks[0] as { prompt: string }).prompt).toBe("do the thing");
    expect(sent[0]).toContain("Task created");
  });

  test("/answer resolves prefix and updates decision", async () => {
    sent.length = 0;
    const db = makeDb();
    const id = randomUUID();
    const sid = randomUUID();
    db.prepare(`INSERT INTO ops_decisions (decision_id, session_id, prompt, status, created_at) VALUES (?, ?, 'go ahead?', 'pending', ?)`).run(id, sid, new Date().toISOString());

    await handleCommand(db, "TOKEN", "C1", `/answer ${id.slice(0, 8)} yes, go ahead`);
    const dec = db.prepare(`SELECT status, answer FROM ops_decisions WHERE decision_id=?`).get(id) as { status: string; answer: string };
    expect(dec.status).toBe("answered");
    expect(dec.answer).toBe("yes, go ahead");
    expect(sent[0]).toContain("Answered");
  });

  test("/answer with unknown prefix replies not found", async () => {
    sent.length = 0;
    const db = makeDb();
    await handleCommand(db, "TOKEN", "C1", "/answer 00000000 yes");
    expect(sent[0]).toContain("not found");
  });

  test("/dismiss updates decision status", async () => {
    sent.length = 0;
    const db = makeDb();
    const id = randomUUID();
    const sid = randomUUID();
    db.prepare(`INSERT INTO ops_decisions (decision_id, session_id, prompt, status, created_at) VALUES (?, ?, 'proceed?', 'pending', ?)`).run(id, sid, new Date().toISOString());

    await handleCommand(db, "TOKEN", "C1", `/dismiss ${id.slice(0, 8)}`);
    const dec = db.prepare(`SELECT status FROM ops_decisions WHERE decision_id=?`).get(id) as { status: string };
    expect(dec.status).toBe("dismissed");
  });

  test("unknown command replies gracefully", async () => {
    sent.length = 0;
    const db = makeDb();
    await handleCommand(db, "TOKEN", "C1", "/wat");
    expect(sent[0]).toContain("Unknown command");
    expect(sent[0]).toContain("/start");
  });
});
