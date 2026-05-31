import * as React from 'react'
import { mergeClassNames } from './utils'

/** shadcn `Textarea` primitive — vertically-resizable textarea matching {@link Input}'s style tokens. */
export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => (
  <textarea
    ref={ref}
    className={mergeClassNames(
      'flex min-h-20 w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground text-sm shadow-none transition-colors',
      'placeholder:text-muted-foreground',
      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50',
      'disabled:cursor-not-allowed disabled:opacity-50',
      'resize-y',
      className,
    )}
    {...props}
  />
))
Textarea.displayName = 'Textarea'
