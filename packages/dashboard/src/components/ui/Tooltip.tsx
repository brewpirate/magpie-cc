import { AnimatePresence, motion } from 'framer-motion'
import { useRef, useState } from 'react'

export function Tooltip({
  children,
  content,
}: {
  children: React.ReactNode
  content: string
}) {
  const [visible, setVisible] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout>>(undefined)

  return (
    <span
      className="relative inline-flex"
      role="tooltip"
      onMouseEnter={() => {
        timerRef.current = setTimeout(() => setVisible(true), 400)
      }}
      onMouseLeave={() => {
        clearTimeout(timerRef.current)
        setVisible(false)
      }}
      onFocus={() => {
        timerRef.current = setTimeout(() => setVisible(true), 400)
      }}
      onBlur={() => {
        clearTimeout(timerRef.current)
        setVisible(false)
      }}
    >
      {children}
      <AnimatePresence>
        {visible && (
          <motion.div
            className="pointer-events-none absolute bottom-full left-1/2 z-50 mb-2 -translate-x-1/2"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 4 }}
            transition={{ duration: 0.1 }}
          >
            <div className="whitespace-nowrap rounded-lg border border-border bg-muted px-2.5 py-1.5 text-foreground text-xs shadow-xl">
              {content}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </span>
  )
}
