import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import { homedir } from "os";
import { join, dirname } from "path";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "fs";
import { OkSchema, ErrorSchema } from "../lib/openapi_schemas";

function settingsPath(): string {
  return process.env.CLAUDE_SETTINGS_PATH ?? join(homedir(), ".claude", "settings.json");
}

const ClaudeSettingsSchema = z.record(z.unknown());

const GetSettingsResponse = z.object({
  settings: ClaudeSettingsSchema,
});

const getSettings = createRoute({
  method: "get",
  path: "/",
  tags: ["ClaudeSettings"],
  summary: "Read ~/.claude/settings.json",
  responses: {
    200: { content: { "application/json": { schema: GetSettingsResponse } }, description: "OK" },
  },
});

const putSettings = createRoute({
  method: "put",
  path: "/",
  tags: ["ClaudeSettings"],
  summary: "Write ~/.claude/settings.json",
  request: { body: { content: { "application/json": { schema: ClaudeSettingsSchema } }, required: true } },
  responses: {
    200: { content: { "application/json": { schema: OkSchema } }, description: "OK" },
    422: { content: { "application/json": { schema: ErrorSchema } }, description: "Parse error" },
    500: { content: { "application/json": { schema: ErrorSchema } }, description: "Write failed" },
  },
});

export function ccSettingsRouter() {
  const app = new OpenAPIHono();

  app.openapi(getSettings, (c) => {
    const p = settingsPath();
    if (!existsSync(p)) return c.json({ settings: {} }, 200);
    try {
      const raw = readFileSync(p, "utf-8");
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      return c.json({ settings: parsed }, 200);
    } catch {
      return c.json({ settings: {} }, 200);
    }
  });

  app.openapi(putSettings, (c) => {
    const body = c.req.valid("json");
    const p = settingsPath();
    try {
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, JSON.stringify(body, null, 2) + "\n", "utf-8");
      return c.json({ ok: true as const }, 200);
    } catch (e) {
      return c.json({ error: String(e) }, 500);
    }
  });

  return app;
}
