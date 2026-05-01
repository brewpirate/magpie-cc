/**
 * Diary — user-authored markdown notes at ~/.claude/diary/YYYY-MM-DD.md
 *
 * Filesystem-first: the markdown files on disk are canonical. The dashboard
 * is a renderer + capture surface, not the owner. No DB tables. No indexing.
 * Search is grep. Cross-links are computed on demand against `sessions`.
 *
 * Slice 1 (this file): list/read/append/open-in-editor. Auto-linking lands later.
 */
import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import { spawn } from "node:child_process";
import {
  readdirSync, readFileSync, statSync, appendFileSync, writeFileSync, mkdirSync,
  existsSync,
} from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { ErrorSchema } from "../lib/openapi_schemas";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DIARY_DIR = join(homedir(), ".claude", "diary");

function ensureDir(): void {
  if (!existsSync(DIARY_DIR)) mkdirSync(DIARY_DIR, { recursive: true });
}

/**
 * Resolve a date filename inside DIARY_DIR with path-traversal guards.
 * Returns null if the date is malformed or the resolved path escapes.
 */
function safeFilePath(date: string): string | null {
  if (!DATE_RE.test(date)) return null;
  const candidate = resolve(DIARY_DIR, `${date}.md`);
  // Resolve back; reject anything that doesn't sit under DIARY_DIR
  if (!candidate.startsWith(resolve(DIARY_DIR) + "/")) return null;
  return candidate;
}

function todayDateLocal(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function nowHHMM(): string {
  const now = new Date();
  const h = String(now.getHours()).padStart(2, "0");
  const m = String(now.getMinutes()).padStart(2, "0");
  return `${h}:${m}`;
}

/** Count `## HH:MM` headings as a proxy for entry count. */
function countEntries(content: string): number {
  const m = content.match(/^##\s+\d{2}:\d{2}\b/gm);
  return m ? m.length : 0;
}

/** First non-empty line under the most recent `## HH:MM` heading, trimmed. */
function previewSnippet(content: string, maxLen = 140): string {
  const lines = content.split("\n");
  // Find last `## HH:MM` heading; preview the next non-empty line
  let lastHeading = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (/^##\s+\d{2}:\d{2}/.test(lines[i] ?? "")) { lastHeading = i; break; }
  }
  if (lastHeading === -1) return "";
  for (let i = lastHeading + 1; i < lines.length; i++) {
    const t = (lines[i] ?? "").trim();
    if (t) return t.length > maxLen ? `${t.slice(0, maxLen - 1)}…` : t;
  }
  return "";
}

const EntrySummary = z.object({
  date: z.string(),
  entry_count: z.number(),
  preview: z.string(),
  size_bytes: z.number(),
  modified_at: z.string(),
});

const listEntries = createRoute({
  method: "get", path: "/entries", tags: ["Diary"],
  summary: "List all diary entry files, newest first",
  responses: {
    200: {
      content: { "application/json": { schema: z.object({ entries: z.array(EntrySummary) }) } },
      description: "OK",
    },
  },
});

const readEntry = createRoute({
  method: "get", path: "/entries/{date}", tags: ["Diary"],
  summary: "Read full markdown for a specific YYYY-MM-DD",
  request: { params: z.object({ date: z.string() }) },
  responses: {
    200: {
      content: { "application/json": { schema: z.object({
        date: z.string(), content: z.string(), entry_count: z.number(),
        size_bytes: z.number(), modified_at: z.string(),
      }) } },
      description: "OK",
    },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Invalid date" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "No entry for that date" },
  },
});

const appendEntry = createRoute({
  method: "post", path: "/append", tags: ["Diary"],
  summary: "Append a Quick-Capture block to today's file",
  request: {
    body: { content: { "application/json": { schema: z.object({ text: z.string().min(1) }) } }, required: true },
  },
  responses: {
    200: {
      content: { "application/json": { schema: z.object({ date: z.string(), time: z.string(), byte_offset: z.number() }) } },
      description: "Appended",
    },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Empty text" },
  },
});

const openInEditor = createRoute({
  method: "post", path: "/open-in-editor", tags: ["Diary"],
  summary: "Open the file for a given date in the OS default markdown editor",
  request: {
    body: { content: { "application/json": { schema: z.object({ date: z.string() }) } }, required: true },
  },
  responses: {
    200: { content: { "application/json": { schema: z.object({ ok: z.boolean(), launcher: z.string() }) } }, description: "OK" },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Invalid date" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "No file for that date" },
    500: { content: { "application/json": { schema: ErrorSchema } }, description: "Launcher failed" },
  },
});

export function diaryRouter() {
  const app = new OpenAPIHono();

  app.openapi(listEntries, (c) => {
    ensureDir();
    let names: string[];
    try {
      names = readdirSync(DIARY_DIR);
    } catch {
      return c.json({ entries: [] }, 200);
    }
    const entries: z.infer<typeof EntrySummary>[] = [];
    for (const name of names) {
      const m = name.match(/^(\d{4}-\d{2}-\d{2})\.md$/);
      if (!m || !m[1]) continue;
      const date = m[1];
      const fullPath = join(DIARY_DIR, name);
      try {
        const stat = statSync(fullPath);
        const content = readFileSync(fullPath, "utf8");
        entries.push({
          date,
          entry_count: countEntries(content),
          preview: previewSnippet(content),
          size_bytes: stat.size,
          modified_at: stat.mtime.toISOString(),
        });
      } catch {
        // Skip unreadable files silently
      }
    }
    entries.sort((a, b) => (a.date < b.date ? 1 : -1));
    return c.json({ entries }, 200);
  });

  app.openapi(readEntry, (c) => {
    const { date } = c.req.valid("param");
    const path = safeFilePath(date);
    if (!path) return c.json({ error: "invalid date" }, 400);
    let content: string;
    let stat: ReturnType<typeof statSync>;
    try {
      stat = statSync(path);
      content = readFileSync(path, "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        return c.json({ error: "no entry for that date" }, 404);
      }
      throw err;
    }
    return c.json({
      date,
      content,
      entry_count: countEntries(content),
      size_bytes: stat.size,
      modified_at: stat.mtime.toISOString(),
    }, 200);
  });

  app.openapi(appendEntry, (c) => {
    const { text } = c.req.valid("json");
    const trimmed = text.trim();
    if (!trimmed) return c.json({ error: "empty text" }, 400);

    ensureDir();
    const date = todayDateLocal();
    const time = nowHHMM();
    const path = safeFilePath(date)!;

    const isNewFile = !existsSync(path);
    // Header for new file; otherwise just append the timestamped block.
    // Ensure exactly one blank line separates the previous content from this block.
    let prefix = "";
    if (isNewFile) {
      prefix = `# ${date}\n\n`;
    } else {
      // If the file doesn't end with a newline, add one. Always add a blank
      // separator line between blocks regardless.
      try {
        const tail = readFileSync(path, "utf8").slice(-2);
        prefix = tail.endsWith("\n\n") ? "" : tail.endsWith("\n") ? "\n" : "\n\n";
      } catch {
        prefix = "\n";
      }
    }
    const block = `## ${time}\n\n${trimmed}\n`;
    // appendFileSync uses O_APPEND under the hood — atomic across concurrent writers
    appendFileSync(path, prefix + block, { encoding: "utf8" });

    const byteOffset = statSync(path).size;
    return c.json({ date, time, byte_offset: byteOffset }, 200);
  });

  app.openapi(openInEditor, async (c) => {
    const { date } = c.req.valid("json");
    const path = safeFilePath(date);
    if (!path) return c.json({ error: "invalid date" }, 400);
    if (!existsSync(path)) return c.json({ error: "no file for that date" }, 404);

    // Prefer xdg-open / open; fall back to $EDITOR. Spawn detached so we don't
    // hold the editor process under the dashboard's lifetime.
    const launchers: string[] = process.platform === "darwin"
      ? ["open"]
      : process.platform === "linux"
      ? ["xdg-open"]
      : [];
    const fallback = process.env.EDITOR;
    if (fallback) launchers.push(fallback);

    for (const cmd of launchers) {
      try {
        const child = spawn(cmd, [path], { detached: true, stdio: "ignore" });
        child.unref();
        return c.json({ ok: true, launcher: cmd }, 200);
      } catch {
        // Try the next launcher
      }
    }
    return c.json({ error: "no editor launcher available — set $EDITOR" }, 500);
  });

  return app;
}

// Export internals for tests
export const _internals = { safeFilePath, countEntries, previewSnippet, DIARY_DIR };
