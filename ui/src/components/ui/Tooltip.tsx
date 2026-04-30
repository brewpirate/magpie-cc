import { useState, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";

export function Tooltip({ children, content }: { children: React.ReactNode; content: string }) {
  const [visible, setVisible] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout>>();

  return (
    <div
      className="relative inline-flex"
      onMouseEnter={() => { timerRef.current = setTimeout(() => setVisible(true), 400); }}
      onMouseLeave={() => { clearTimeout(timerRef.current); setVisible(false); }}
    >
      {children}
      <AnimatePresence>
        {visible && (
          <motion.div
            className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 z-50 pointer-events-none"
            initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 4 }}
            transition={{ duration: 0.1 }}
          >
            <div className="bg-surface-2 border border-border text-xs text-text px-2.5 py-1.5 rounded-lg shadow-xl whitespace-nowrap">
              {content}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
