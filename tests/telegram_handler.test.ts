import { describe, test, expect, mock } from "bun:test";
import { newMemoryDb } from "../src/db";
import { randomUUID } from "crypto";

const dispatched: string[] = [];
mock.module("../src/lib/dash_router", () => ({
  handleCommand: async (_db: unknown, _token: string, _chatId: string, text: string) => {
    dispatched.push(text);
  },
}));
mock.module("../src/lib/telegram_bot", () => ({
  getUpdates: async () => [],
  deleteWebhook: async () => {},
}));

import { processUpdate } from "../src/lib/telegram_handler";
import { telegramRouter } from "../src/routes/telegram";

function makeDb(chatId = "C1") {
  const db = newMemoryDb();
  process.env.TELEGRAM_BOT_TOKEN = "TOKEN";
  db.prepare(`INSERT INTO telegram_state (key, value, updated_at) VALUES ('chat_id', ?, ?)`).run(chatId, new Date().toISOString());
  return db;
}

describe("processUpdate", () => {
  test("dispatches command to dash_router", async () => {
    dispatched.length = 0;
    const db = makeDb("100");
    await processUpdate(db, {
      update_id: 1,
      message: { message_id: 1, chat: { id: 100 }, text: "/status" },
    });
    expect(dispatched).toContain("/status");
  });

  test("ignores messages from unknown chat", async () => {
    dispatched.length = 0;
    const db = makeDb("100");
    await processUpdate(db, {
      update_id: 2,
      message: { message_id: 2, chat: { id: 999 }, text: "/status" },
    });
    expect(dispatched.length).toBe(0);
  });

  test("ignores updates with no text", async () => {
    dispatched.length = 0;
    const db = makeDb("100");
    await processUpdate(db, { update_id: 3, message: { message_id: 3, chat: { id: 100 } } });
    expect(dispatched.length).toBe(0);
  });
});

describe("webhook route", () => {
  test("rejects wrong secret with 403", async () => {
    process.env.TELEGRAM_WEBHOOK_SECRET = "correct-secret";
    const db = makeDb();
    const app = telegramRouter(db);
    const req = new Request("http://localhost/webhook", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Telegram-Bot-Api-Secret-Token": "wrong" },
      body: JSON.stringify({ update_id: 1 }),
    });
    const res = await app.fetch(req);
    expect(res.status).toBe(403);
    delete process.env.TELEGRAM_WEBHOOK_SECRET;
  });

  test("accepts correct secret and returns 200", async () => {
    process.env.TELEGRAM_WEBHOOK_SECRET = "my-secret";
    const db = makeDb();
    const app = telegramRouter(db);
    const req = new Request("http://localhost/webhook", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Telegram-Bot-Api-Secret-Token": "my-secret" },
      body: JSON.stringify({ update_id: 1 }),
    });
    const res = await app.fetch(req);
    expect(res.status).toBe(200);
    delete process.env.TELEGRAM_WEBHOOK_SECRET;
  });

  test("accepts no secret header when no secret is configured", async () => {
    delete process.env.TELEGRAM_WEBHOOK_SECRET;
    const db = makeDb();
    const app = telegramRouter(db);
    const req = new Request("http://localhost/webhook", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ update_id: 1 }),
    });
    const res = await app.fetch(req);
    expect(res.status).toBe(200);
  });
});
