import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { ChevronRight } from "lucide-react";

interface CollapsibleSectionProps {
  id: string;
  title: string;
  subtitle?: string;
  summary?: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}

export function CollapsibleSection({ id, title, subtitle, summary, defaultOpen = true, children }: CollapsibleSectionProps) {
  const storageKey = `cc:section:${id}`;
  const [open, setOpen] = useState<boolean>(() => {
    try {
      const stored = localStorage.getItem(storageKey);
      return stored !== null ? stored === "true" : defaultOpen;
    } catch { return defaultOpen; }
  });

  const toggle = () => {
    const next = !open;
    setOpen(next);
    try { localStorage.setItem(storageKey, String(next)); } catch {}
  };

  return (
    <section className="mb-6">
      <button
        onClick={toggle}
        className="w-full flex items-center gap-3 py-2 group"
        aria-expanded={open}
        aria-controls={`section-content-${id}`}
      >
        <motion.span animate={{ rotate: open ? 90 : 0 }} transition={{ duration: 0.22 }}>
          <ChevronRight size={14} className="text-text-subtle group-hover:text-text-dim transition-colors" />
        </motion.span>
        <span className="kicker">{title}</span>
        {subtitle && <span className="text-xs text-text-subtle">{subtitle}</span>}
        {!open && summary && <span className="ml-auto text-xs text-text-subtle font-mono">{summary}</span>}
        <span className="flex-1 border-t border-border ml-2" />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            id={`section-content-${id}`}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.22, ease: "easeOut" }}
            className="overflow-hidden"
          >
            <div className="pt-2">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
