import { describe, test, expect } from "bun:test";

// Track calls to the real fetch by stubbing at module level
const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
let nextResponse: { ok: boolean; result?: unknown; description?: string } = { ok: true, result: { message_id: 42 } };

// Patch fetch on this module's globalThis before imports resolve
globalThis.fetch = async (url: string | URL, init?: RequestInit) => {
  calls.push({ url: String(url), body: init?.body ? JSON.parse(init.body as string) : {} });
  return { json: async () => nextResponse } as Response;
};

import { sendMessage, answerCallbackQuery, getMe } from "../src/lib/telegram_bot";

describe("sendMessage", () => {
  test("constructs correct URL and body", async () => {
    calls.length = 0;
    nextResponse = { ok: true, result: { message_id: 42 } };
    await sendMessage("TOKEN123", "CHAT1", "hello");
    expect(calls[0].url).toBe("https://api.telegram.org/botTOKEN123/sendMessage");
    expect(calls[0].body.chat_id).toBe("CHAT1");
    expect(calls[0].body.text).toBe("hello");
    expect(calls[0].body.parse_mode).toBe("Markdown");
  });

  test("returns message_id from result", async () => {
    nextResponse = { ok: true, result: { message_id: 99 } };
    const result = await sendMessage("TOKEN", "CHAT", "hi");
    expect(result.message_id).toBe(99);
  });

  test("throws on non-ok response with description", async () => {
    nextResponse = { ok: false, description: "bot was blocked" };
    await expect(sendMessage("TOKEN", "CHAT", "hi")).rejects.toThrow("bot was blocked");
    nextResponse = { ok: true, result: { message_id: 42 } };
  });
});

describe("answerCallbackQuery", () => {
  test("no-ops when text is empty", async () => {
    calls.length = 0;
    await answerCallbackQuery("TOKEN", "QID");
    expect(calls.length).toBe(0);
  });

  test("calls API when text is provided", async () => {
    calls.length = 0;
    nextResponse = { ok: true, result: true };
    await answerCallbackQuery("TOKEN", "QID", "ok!");
    expect(calls[0].url).toContain("answerCallbackQuery");
  });
});

describe("getMe", () => {
  test("returns bot info", async () => {
    nextResponse = { ok: true, result: { id: 1, username: "testbot", first_name: "Test" } };
    const me = await getMe("TOKEN");
    expect(me.username).toBe("testbot");
  });
});
