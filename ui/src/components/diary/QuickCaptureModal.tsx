import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { api } from "@/lib/api";
import { MOD_KEY, ENTER_KEY } from "@/lib/platform";

interface QuickCaptureModalProps {
  open: boolean;
  onClose: () => void;
  onSaved?: (result: { date: string; time: string }) => void;
}

function fmtNow(): string {
  const now = new Date();
  return now.toLocaleString(undefined, {
    month: "short", day: "numeric", year: "numeric",
    hour: "2-digit", minute: "2-digit",
  });
}

export function QuickCaptureModal({ open, onClose, onSaved }: QuickCaptureModalProps) {
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  // Body-scroll lock + autofocus + key handling. Mirror the SubagentDrawer
  // pattern: save the previous overflow value so nested modals don't stomp it.
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // Focus the textarea after the modal mounts (next tick)
    const t = setTimeout(() => textareaRef.current?.focus(), 0);
    return () => {
      clearTimeout(t);
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  // Reset state on each open so a previous failed save doesn't surface stale state
  useEffect(() => {
    if (open) {
      setText("");
      setError(null);
      setSaving(false);
    }
  }, [open]);

  if (!open) return null;

  async function handleSave() {
    const trimmed = text.trim();
    if (!trimmed) return;
    setSaving(true);
    setError(null);
    try {
      const result = await api.diaryAppend(trimmed);
      onSaved?.(result);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSaving(false);
    }
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    // ⌘Enter / Ctrl+Enter saves
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      handleSave();
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    }
  }

  return (
    <div
      className="fixed inset-0 bg-black/60 z-50 flex items-start justify-center pt-24 px-4"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-capture-title"
    >
      <div className="w-full max-w-2xl bg-bg border border-border rounded-xl shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-border">
          <div className="flex items-center gap-3">
            <span className="kicker">Quick capture</span>
            <span id="quick-capture-title" className="text-xs font-mono text-text-subtle">
              {fmtNow()}
            </span>
          </div>
          <button
            onClick={onClose}
            className="text-text-subtle hover:text-text transition-colors"
            aria-label="Close (Esc)"
          >
            <X size={16} />
          </button>
        </div>

        <div className="p-4">
          <textarea
            ref={textareaRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={"What's on your mind?\n\nTip: mention @session:abcd123 or @project:command-center to cross-link."}
            className="w-full min-h-[8rem] max-h-[60vh] px-3 py-2 text-sm font-mono bg-surface border border-border rounded-lg text-text placeholder:text-text-subtle/60 focus:outline-none focus:border-accent resize-y"
            disabled={saving}
          />

          {error && (
            <div className="mt-2 text-xs font-mono text-status-red bg-status-red/5 border border-status-red/30 rounded px-2 py-1">
              {error}
            </div>
          )}

          <div className="flex items-center justify-between mt-3">
            <div className="text-[11px] font-mono text-text-subtle">
              <kbd className="px-1.5 py-0.5 bg-surface-2 border border-border rounded">{MOD_KEY}+{ENTER_KEY}</kbd> save
              {" · "}
              <kbd className="px-1.5 py-0.5 bg-surface-2 border border-border rounded">Esc</kbd> cancel
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={onClose}
                disabled={saving}
                className="px-3 py-1.5 text-xs font-mono text-text-subtle hover:text-text border border-border rounded-lg hover:bg-surface-2 disabled:opacity-50 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleSave}
                disabled={saving || !text.trim()}
                className="px-3 py-1.5 text-xs font-mono bg-accent/20 text-accent border border-accent/40 rounded-lg hover:bg-accent/30 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                {saving ? "Saving…" : "Save"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
