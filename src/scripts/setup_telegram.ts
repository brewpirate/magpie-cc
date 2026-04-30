#!/usr/bin/env bun
import { existsSync, readFileSync, writeFileSync } from "fs";
import { join } from "path";
import { getMe, setWebhook, deleteWebhook, getUpdates, sendMessage } from "../lib/telegram_bot";
import { randomBytes } from "crypto";

const ENV_PATH = join(process.cwd(), ".env");
const PORT = process.env.PORT ?? "8765";

console.log("\nClaude Code Command Centre — Telegram setup\n");

function readEnv(): Record<string, string> {
  if (!existsSync(ENV_PATH)) return {};
  return Object.fromEntries(
    readFileSync(ENV_PATH, "utf8").split("\n")
      .filter(l => l.includes("=") && !l.startsWith("#"))
      .map(l => { const i = l.indexOf("="); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; })
  );
}

function writeEnv(vars: Record<string, string>): void {
  const existing = readEnv();
  const merged = { ...existing, ...vars };
  const content = Object.entries(merged).map(([k, v]) => `${k}=${v}`).join("\n") + "\n";
  writeFileSync(ENV_PATH, content);
}

// 1. Bot token
let token = process.env.TELEGRAM_BOT_TOKEN ?? readEnv()["TELEGRAM_BOT_TOKEN"] ?? "";
if (!token) {
  token = prompt("Enter your Telegram bot token (from @BotFather): ")?.trim() ?? "";
  if (!token) { console.error("Token required."); process.exit(1); }
}

console.log("Validating token...");
let botInfo: { username: string };
try {
  botInfo = await getMe(token);
  console.log(`✓ Bot: @${botInfo.username}`);
} catch (e) {
  console.error(`✗ Invalid token: ${e}`);
  process.exit(1);
}

// 2. Chat ID — auto-detect or manual
let chatId = readEnv()["TELEGRAM_CHAT_ID"] ?? "";
if (chatId) {
  console.log(`Found existing chat ID: ***${chatId.slice(-4)}`);
  const keep = prompt("Keep it? (Y/n): ");
  if (keep?.toLowerCase() === "n") chatId = "";
}

if (!chatId) {
  console.log(`\nAuto-detect chat ID:`);
  console.log(`  1. Open Telegram and send /start to @${botInfo.username}`);
  console.log(`  2. Waiting for message (30s)...\n`);

  const deadline = Date.now() + 30_000;
  let found = false;
  let offset = 0;
  while (Date.now() < deadline && !found) {
    try {
      const updates = await getUpdates(token, offset);
      for (const u of updates) {
        offset = u.update_id + 1;
        if (u.message?.chat.id) {
          chatId = String(u.message.chat.id);
          console.log(`✓ Chat ID detected: ***${chatId.slice(-4)}`);
          found = true;
          break;
        }
      }
    } catch { /* retry */ }
    if (!found) await new Promise(r => setTimeout(r, 2000));
  }

  if (!chatId) {
    chatId = prompt("Auto-detect timed out. Enter chat ID manually: ")?.trim() ?? "";
    if (!chatId) { console.error("Chat ID required."); process.exit(1); }
  }
}

// 3. Webhook or long-poll
const mode = prompt("\nUse webhook or long-poll? (webhook/longpoll, default: longpoll): ")?.trim().toLowerCase() ?? "";
let webhookUrl = "";
let webhookSecret = "";

if (mode === "webhook") {
  webhookUrl = prompt("Enter your public webhook URL (e.g. https://example.com): ")?.trim() ?? "";
  if (!webhookUrl) { console.error("URL required for webhook mode."); process.exit(1); }
  webhookSecret = randomBytes(32).toString("hex");
  const fullUrl = `${webhookUrl}/telegram/webhook`;
  console.log(`Setting webhook to ${fullUrl}...`);
  await setWebhook(token, fullUrl, webhookSecret);
  console.log("✓ Webhook set");
} else {
  // Clear any existing webhook
  await deleteWebhook(token).catch(() => {});
  console.log("✓ Long-poll mode (no public URL needed)");
}

// 4. Write .env
writeEnv({
  TELEGRAM_BOT_TOKEN: token,
  TELEGRAM_CHAT_ID: chatId,
  ...(webhookSecret ? { TELEGRAM_WEBHOOK_SECRET: webhookSecret } : {}),
});
console.log(`✓ Credentials written to ${ENV_PATH}`);

// 5. Persist chat_id to DB so notifier and server can find it
// (Server reads it from telegram_state; .env is for process env on start)
try {
  const res = await fetch(`http://127.0.0.1:${PORT}/api/health`);
  if (res.ok) {
    // Server is running — hit an internal endpoint to persist chat_id
    // We directly use the DB path instead to avoid a circular dep
    const { getDb } = await import("../db");
    const { execWrite } = await import("../db");
    const db = getDb();
    execWrite(db, () => {
      db.prepare(`INSERT OR REPLACE INTO telegram_state (key, value, updated_at) VALUES ('chat_id', ?, ?)`)
        .run(chatId, new Date().toISOString());
      if (webhookUrl) {
        db.prepare(`INSERT OR REPLACE INTO telegram_state (key, value, updated_at) VALUES ('webhook_url', ?, ?)`)
          .run(`${webhookUrl}/telegram/webhook`, new Date().toISOString());
      }
    });
    // Send test message
    await sendMessage(token, chatId, "✅ *Command Centre* — Telegram bridge configured!");
    console.log("✓ Test message sent");
  } else {
    console.log("  (Server not running — start with ./cc start to activate Telegram)");
  }
} catch {
  console.log("  (Server not running — start with ./cc start to activate Telegram)");
}

console.log(`
Setup complete!

  Bot      : @${botInfo.username}
  Mode     : ${webhookUrl ? "webhook" : "long-poll"}
  Restart  : ./cc restart

`);
