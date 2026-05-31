import * as React from 'react'
import { mergeClassNames } from './utils'

/** shadcn `Input` primitive — single-line text input matching project tokens for border, focus ring, and disabled state. */
export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, type, ...props }, ref) => (
  <input
    type={type}
    ref={ref}
    className={mergeClassNames(
      'flex h-8 w-full rounded-lg border border-border bg-background px-3 py-1 text-foreground text-sm shadow-none transition-colors',
      'placeholder:text-muted-foreground',
      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50',
      'disabled:cursor-not-allowed disabled:opacity-50',
      className,
    )}
    {...props}
  />
))
Input.displayName = 'Input'
