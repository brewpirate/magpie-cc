import { describe, test, expect, mock } from "bun:test";
import { newMemoryDb } from "../src/db";
import { randomUUID } from "crypto";

// Mock telegram_bot so no real HTTP calls
mock.module("../src/lib/telegram_bot", () => ({
  sendMessage: async (_token: string, _chatId: string, _text: string) => ({ message_id: Math.floor(Math.random() * 10000) }),
}));

import { runNotifier } from "../src/lib/notifier";

function setupDb() {
  const db = newMemoryDb();
  // Set bot token via env and chat_id via DB
  process.env.TELEGRAM_BOT_TOKEN = "TEST_TOKEN";
  db.prepare(`INSERT INTO telegram_state (key, value, updated_at) VALUES ('chat_id', 'CHAT1', ?)`).run(new Date().toISOString());
  return db;
}

describe("runNotifier", () => {
  test("sends notification for pending decision", async () => {
    const db = setupDb();
    const decId = randomUUID();
    const sid = randomUUID();
    db.prepare(`INSERT INTO ops_decisions (decision_id, session_id, prompt, status, created_at) VALUES (?, ?, 'proceed?', 'pending', ?)`).run(decId, sid, new Date().toISOString());

    await runNotifier(db);

    const log = db.prepare(`SELECT * FROM notification_log WHERE type='decision' AND ref_id=?`).get(decId) as { telegram_msg_id: number } | null;
    expect(log).not.toBeNull();
    expect(log!.telegram_msg_id).toBeGreaterThan(0);
  });

  test("does not double-send the same decision", async () => {
    const db = setupDb();
    const decId = randomUUID();
    const sid = randomUUID();
    db.prepare(`INSERT INTO ops_decisions (decision_id, session_id, prompt, status, created_at) VALUES (?, ?, 'proceed?', 'pending', ?)`).run(decId, sid, new Date().toISOString());

    await runNotifier(db);
    await runNotifier(db);

    const count = (db.prepare(`SELECT COUNT(*) AS n FROM notification_log WHERE type='decision' AND ref_id=?`).get(decId) as { n: number }).n;
    expect(count).toBe(1);
  });

  test("sends notification for completed task", async () => {
    const db = setupDb();
    const taskId = randomUUID();
    db.prepare(`INSERT INTO ops_tasks (task_id, title, prompt, status, created_at, ended_at) VALUES (?, 'My task', 'do stuff', 'completed', ?, ?)`).run(taskId, new Date().toISOString(), new Date().toISOString());

    await runNotifier(db);

    const log = db.prepare(`SELECT * FROM notification_log WHERE type='task_completed' AND ref_id=?`).get(taskId);
    expect(log).not.toBeNull();
  });

  test("sends notification for failed task", async () => {
    const db = setupDb();
    const taskId = randomUUID();
    db.prepare(`INSERT INTO ops_tasks (task_id, title, prompt, status, consecutive_failures, created_at, ended_at) VALUES (?, 'Bad task', 'do stuff', 'failed', 3, ?, ?)`).run(taskId, new Date().toISOString(), new Date().toISOString());

    await runNotifier(db);

    const log = db.prepare(`SELECT * FROM notification_log WHERE type='task_failed' AND ref_id=?`).get(taskId);
    expect(log).not.toBeNull();
  });

  test("sends notification for unread inbox message", async () => {
    const db = setupDb();
    const msgId = randomUUID();
    const sid = randomUUID();
    db.prepare(`INSERT INTO ops_inbox (message_id, session_id, body, read, created_at) VALUES (?, ?, 'Build done', 0, ?)`).run(msgId, sid, new Date().toISOString());

    await runNotifier(db);

    const log = db.prepare(`SELECT * FROM notification_log WHERE type='inbox' AND ref_id=?`).get(msgId);
    expect(log).not.toBeNull();
  });

  test("skips when Telegram not configured", async () => {
    const db = newMemoryDb();
    delete process.env.TELEGRAM_BOT_TOKEN;
    // No chat_id in telegram_state

    await runNotifier(db); // should not throw

    const count = (db.prepare(`SELECT COUNT(*) AS n FROM notification_log`).get() as { n: number }).n;
    expect(count).toBe(0);

    process.env.TELEGRAM_BOT_TOKEN = "TEST_TOKEN"; // restore
  });
});
