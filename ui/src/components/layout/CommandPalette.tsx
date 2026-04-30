import { useState, useEffect, useRef } from "react";
import { useNavigate } from "@tanstack/react-router";
import { motion, AnimatePresence } from "framer-motion";
import { Search, Terminal, Activity, Wrench, X } from "lucide-react";

interface PaletteItem { id: string; label: string; group: string; action: () => void; icon: React.ReactNode; }

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();

  const allItems: PaletteItem[] = [
    { id: "home", label: "Command page", group: "Navigation", icon: <Terminal size={14} />, action: () => { navigate({ to: "/" }); onClose(); } },
    { id: "activity", label: "Activity page", group: "Navigation", icon: <Activity size={14} />, action: () => { navigate({ to: "/activity" }); onClose(); } },
    { id: "skills", label: "Skills & MCP page", group: "Navigation", icon: <Wrench size={14} />, action: () => { navigate({ to: "/skills" }); onClose(); } },
  ];

  const filtered = query
    ? allItems.filter((i) => i.label.toLowerCase().includes(query.toLowerCase()))
    : allItems;

  useEffect(() => { if (open) { setTimeout(() => inputRef.current?.focus(), 50); setQuery(""); } }, [open]);

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center pt-24" role="dialog" aria-modal="true">
          <motion.div
            className="fixed inset-0 bg-black/60 backdrop-blur-sm"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            onClick={onClose}
          />
          <motion.div
            className="relative z-10 w-full max-w-lg bg-surface border border-border rounded-xl shadow-2xl overflow-hidden"
            initial={{ opacity: 0, scale: 0.96, y: -8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: -8 }}
            transition={{ duration: 0.15 }}
            data-testid="command-palette"
          >
            <div className="flex items-center gap-3 px-4 py-3 border-b border-border">
              <Search size={16} className="text-text-dim shrink-0" />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search pages…"
                className="flex-1 bg-transparent text-sm text-text placeholder-text-subtle outline-none"
              />
              <button onClick={onClose} className="text-text-dim hover:text-text transition-colors">
                <X size={14} />
              </button>
            </div>
            <ul className="py-2 max-h-80 overflow-y-auto">
              {filtered.map((item) => (
                <li key={item.id}>
                  <button
                    onClick={item.action}
                    className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-text-dim hover:text-text hover:bg-surface-2 transition-colors text-left"
                  >
                    <span className="text-text-subtle">{item.icon}</span>
                    <span>{item.label}</span>
                    <span className="ml-auto text-xs text-text-subtle">{item.group}</span>
                  </button>
                </li>
              ))}
              {filtered.length === 0 && (
                <li className="px-4 py-6 text-center text-sm text-text-subtle">No results</li>
              )}
            </ul>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
