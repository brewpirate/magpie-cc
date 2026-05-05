import type React from 'react'
import { cn } from './utils'

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: 'sm' | 'md'
}

export function Button({
  variant = 'secondary',
  size = 'md',
  className,
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      className={cn(
        'inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-all active:scale-95',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50',
        size === 'sm' ? 'px-2.5 py-1.5 text-xs' : 'px-4 py-2 text-sm',
        variant === 'primary' &&
          'bg-accent-gradient text-white shadow hover:translate-y-[-1px] hover:shadow-md',
        variant === 'secondary' &&
          'border border-border bg-muted text-foreground hover:translate-y-[-1px] hover:bg-border',
        variant === 'ghost' &&
          'text-muted-foreground hover:bg-muted hover:text-foreground',
        variant === 'danger' &&
          'border border-status-red/25 bg-status-red/15 text-status-red hover:bg-status-red/25',
        className,
      )}
      {...props}
    >
      {children}
    </button>
  )
}
