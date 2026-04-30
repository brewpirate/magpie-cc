import type { Database } from "bun:sqlite";
import { getUpdates, type TelegramUpdate } from "./telegram_bot";
import { handleCommand } from "./dash_router";
import { execWrite } from "../db";

function getConfig(db: Database): { token: string; chatId: string } | null {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const row = db.prepare(`SELECT value FROM telegram_state WHERE key='chat_id'`).get() as { value: string } | null;
  if (!token || !row?.value) return null;
  return { token, chatId: row.value };
}

function getLastUpdateId(db: Database): number {
  const row = db.prepare(`SELECT value FROM telegram_state WHERE key='last_update_id'`).get() as { value: string } | null;
  return row ? parseInt(row.value, 10) : 0;
}

function saveLastUpdateId(db: Database, id: number): void {
  execWrite(db, () => {
    db.prepare(`INSERT OR REPLACE INTO telegram_state (key, value, updated_at) VALUES ('last_update_id', ?, ?)`)
      .run(String(id), new Date().toISOString());
  });
}

export async function processUpdate(db: Database, update: TelegramUpdate): Promise<void> {
  const cfg = getConfig(db);
  if (!cfg) return;

  const msg = update.message;
  if (!msg?.text) return;

  // Record last seen
  execWrite(db, () => {
    db.prepare(`INSERT OR REPLACE INTO telegram_state (key, value, updated_at) VALUES ('last_seen', ?, ?)`)
      .run(new Date().toISOString(), new Date().toISOString());
  });

  // Only accept messages from the configured chat
  if (String(msg.chat.id) !== cfg.chatId) {
    console.warn(`[telegram] ignoring message from unknown chat ${msg.chat.id}`);
    return;
  }

  if (msg.text.startsWith("/")) {
    await handleCommand(db, cfg.token, cfg.chatId, msg.text).catch(e =>
      console.error("[telegram] command error:", e)
    );
  }
}

// Long-poll loop — runs when no webhook is configured
export async function startLongPoll(db: Database): Promise<void> {
  const webhookRow = db.prepare(`SELECT value FROM telegram_state WHERE key='webhook_url'`).get() as { value: string } | null;
  if (webhookRow?.value) return; // webhook configured — don't long-poll

  const cfg = getConfig(db);
  if (!cfg) return;

  console.log("[telegram] starting long-poll");

  let offset = getLastUpdateId(db) + 1;

  while (true) {
    try {
      const updates = await getUpdates(cfg.token, offset);
      for (const update of updates) {
        await processUpdate(db, update);
        offset = update.update_id + 1;
      }
      if (updates.length) saveLastUpdateId(db, offset - 1);
    } catch (e) {
      console.error("[telegram] long-poll error:", e);
      await new Promise(r => setTimeout(r, 5000));
    }
    await new Promise(r => setTimeout(r, 3000));
  }
}
