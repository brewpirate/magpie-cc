import { Hono } from "hono";
import type { Database } from "bun:sqlite";
import { processUpdate } from "../lib/telegram_handler";
import { sendMessage } from "../lib/telegram_bot";
import { execWrite } from "../db";

export function telegramRouter(db: Database) {
  const app = new Hono();

  // POST /telegram/webhook — receives Telegram updates
  app.post("/webhook", async (c) => {
    const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
    if (secret) {
      const header = c.req.header("X-Telegram-Bot-Api-Secret-Token");
      if (header !== secret) return c.json({ error: "forbidden" }, 403);
    }

    const body = await c.req.json().catch(() => null);
    if (!body) return c.json({ error: "bad body" }, 400);

    // Fire-and-forget so we return 200 immediately (Telegram retries on non-2xx)
    processUpdate(db, body).catch(e => console.error("[webhook]", e));
    return c.json({ ok: true });
  });

  // GET /api/telegram/status
  app.get("/status", (c) => {
    const token = process.env.TELEGRAM_BOT_TOKEN;
    const chatRow = db.prepare(`SELECT value FROM telegram_state WHERE key='chat_id'`).get() as { value: string } | null;
    const webhookRow = db.prepare(`SELECT value FROM telegram_state WHERE key='webhook_url'`).get() as { value: string } | null;
    const lastSeenRow = db.prepare(`SELECT value FROM telegram_state WHERE key='last_seen'`).get() as { value: string } | null;

    const chatId = chatRow?.value ?? null;
    return c.json({
      enabled: !!(token && chatId),
      chat_id_masked: chatId ? `***${chatId.slice(-4)}` : null,
      webhook_url: webhookRow?.value ?? null,
      last_seen: lastSeenRow?.value ?? null,
    });
  });

  // POST /api/telegram/test — send a test message
  app.post("/test", async (c) => {
    const token = process.env.TELEGRAM_BOT_TOKEN;
    const chatRow = db.prepare(`SELECT value FROM telegram_state WHERE key='chat_id'`).get() as { value: string } | null;
    if (!token || !chatRow?.value) return c.json({ error: "Telegram not configured" }, 400);
    try {
      await sendMessage(token, chatRow.value, "✅ *Command Centre* — test message");
      return c.json({ ok: true });
    } catch (e) {
      return c.json({ error: String(e) }, 500);
    }
  });

  // POST /api/telegram/disable
  app.post("/disable", async (c) => {
    const token = process.env.TELEGRAM_BOT_TOKEN;
    if (token) {
      const { deleteWebhook } = await import("../lib/telegram_bot");
      await deleteWebhook(token).catch(() => {});
    }
    execWrite(db, () => {
      db.prepare(`DELETE FROM telegram_state WHERE key IN ('chat_id', 'webhook_url', 'webhook_secret', 'last_seen')`).run();
    });
    return c.json({ ok: true });
  });

  return app;
}
