import { Hono } from "hono";
import { promises as fs } from "fs";
import { join } from "path";
import { homedir } from "os";

const SWITCH_DIR = join(homedir(), ".claude-switch");
const CLAUDE_CREDS = join(homedir(), ".claude", ".credentials.json");

interface AccountMeta {
  identifier: string;
  username: string;
  description: string;
  lastUsed: string | null;
}

export function accountsRouter() {
  const app = new Hono();

  app.get("/", async (c) => {
    try {
      const [accountsRaw, activeId] = await Promise.all([
        fs.readFile(join(SWITCH_DIR, "accounts.json"), "utf-8").catch(() => "{}"),
        fs.readFile(join(SWITCH_DIR, "active"), "utf-8").then(s => s.trim()).catch(() => null),
      ]);
      const accountsMap: Record<string, AccountMeta> = JSON.parse(accountsRaw);
      const accounts = Object.entries(accountsMap).map(([id, meta]) => ({
        id,
        identifier: meta.identifier ?? id,
        username: meta.username ?? "",
        description: meta.description ?? "",
        lastUsed: meta.lastUsed ?? null,
        isActive: id === activeId,
      }));
      return c.json({ accounts, active: activeId ?? null, available: true });
    } catch {
      return c.json({ accounts: [], active: null, available: false });
    }
  });

  app.post("/:id/switch", async (c) => {
    const targetId = c.req.param("id");
    try {
      const currentActiveId = await fs.readFile(join(SWITCH_DIR, "active"), "utf-8")
        .then(s => s.trim()).catch(() => null);

      const targetCredsPath = join(SWITCH_DIR, `account${targetId}.credentials.json`);
      await fs.access(targetCredsPath);

      if (currentActiveId && currentActiveId !== targetId) {
        const liveCreds = await fs.readFile(CLAUDE_CREDS, "utf-8").catch(() => null);
        if (liveCreds) {
          await fs.writeFile(
            join(SWITCH_DIR, `account${currentActiveId}.credentials.json`),
            liveCreds,
            { mode: 0o600 }
          );
        }
      }

      const targetCreds = await fs.readFile(targetCredsPath, "utf-8");
      await fs.writeFile(CLAUDE_CREDS, targetCreds, { mode: 0o600 });
      await fs.writeFile(join(SWITCH_DIR, "active"), targetId);

      const accountsRaw = await fs.readFile(join(SWITCH_DIR, "accounts.json"), "utf-8");
      const accountsMap: Record<string, AccountMeta> = JSON.parse(accountsRaw);
      if (accountsMap[targetId]) {
        accountsMap[targetId].lastUsed = new Date().toISOString();
        await fs.writeFile(
          join(SWITCH_DIR, "accounts.json"),
          JSON.stringify(accountsMap, null, 2)
        );
      }

      return c.json({ ok: true, switched_to: targetId });
    } catch (e) {
      return c.json({ error: String(e) }, 500);
    }
  });

  return app;
}
