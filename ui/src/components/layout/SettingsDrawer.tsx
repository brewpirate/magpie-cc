import { useState, useEffect } from "react";
import { Sheet } from "@/components/ui/Sheet";

interface TelegramStatus {
  enabled: boolean;
  chat_id_masked: string | null;
  webhook_url: string | null;
  last_seen: string | null;
}

function maskAge(ts: string | null) {
  if (!ts) return null;
  const diff = Date.now() - new Date(ts).getTime();
  if (diff < 60_000) return "just now";
  if (diff < 3600_000) return `${Math.floor(diff / 60_000)}m ago`;
  return `${Math.floor(diff / 3600_000)}h ago`;
}

export function SettingsDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [tg, setTg] = useState<TelegramStatus | null>(null);
  const [testStatus, setTestStatus] = useState<"idle" | "sending" | "ok" | "err">("idle");
  const [disabling, setDisabling] = useState(false);

  useEffect(() => {
    if (!open) return;
    fetch("/api/telegram/status").then((r) => r.json()).then(setTg).catch(() => setTg(null));
  }, [open]);

  async function sendTest() {
    setTestStatus("sending");
    try {
      const r = await fetch("/api/telegram/test", { method: "POST" });
      setTestStatus(r.ok ? "ok" : "err");
    } catch {
      setTestStatus("err");
    }
    setTimeout(() => setTestStatus("idle"), 3000);
  }

  async function disable() {
    setDisabling(true);
    try {
      await fetch("/api/telegram/disable", { method: "POST" });
      setTg((prev) => prev ? { ...prev, enabled: false, chat_id_masked: null } : null);
    } finally {
      setDisabling(false);
    }
  }

  return (
    <Sheet open={open} onClose={onClose} title="Settings">
      <section>
        <h3 className="text-xs font-semibold text-text-subtle uppercase tracking-widest mb-3">Telegram</h3>
        {!tg ? (
          <p className="text-xs text-text-dim">Loading…</p>
        ) : !tg.enabled ? (
          <p className="text-xs text-text-dim">
            Not configured. Run <code className="font-mono bg-surface-2 px-1 rounded">cc setup-telegram</code> to enable.
          </p>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="text-text-subtle">Chat ID</span>
              <span className="font-mono text-text">{tg.chat_id_masked ?? "—"}</span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-text-subtle">Mode</span>
              <span className="font-mono text-text">{tg.webhook_url ? "webhook" : "long-poll"}</span>
            </div>
            {tg.last_seen && (
              <div className="flex items-center justify-between text-xs">
                <span className="text-text-subtle">Last seen</span>
                <span className="font-mono text-text">{maskAge(tg.last_seen)}</span>
              </div>
            )}
            <div className="flex gap-2 pt-1">
              <button
                onClick={sendTest}
                disabled={testStatus === "sending"}
                className="flex-1 px-3 py-1.5 rounded-lg border border-border text-xs text-text-dim hover:text-text hover:bg-surface-2 transition-colors disabled:opacity-50"
              >
                {testStatus === "sending" ? "Sending…" : testStatus === "ok" ? "Sent ✓" : testStatus === "err" ? "Failed ✗" : "Send test message"}
              </button>
              <button
                onClick={disable}
                disabled={disabling}
                className="px-3 py-1.5 rounded-lg border border-status-red/30 bg-status-red/10 text-xs text-status-red hover:bg-status-red/20 transition-colors disabled:opacity-50"
              >
                {disabling ? "Disabling…" : "Disable"}
              </button>
            </div>
          </div>
        )}
      </section>
    </Sheet>
  );
}
