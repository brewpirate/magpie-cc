import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import * as React from 'react'
import { mergeClassNames } from './utils'

/**
 * cva style recipe backing {@link Button} — the single source of truth for the
 * project's button look. Exported separately so other primitives (e.g. links
 * styled as buttons) can borrow the exact same class set via `buttonVariants(...)`.
 */
const buttonVariants = cva(
  'inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-all active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        primary:
          'bg-accent-gradient text-white shadow hover:-translate-y-px hover:shadow-md',
        secondary:
          'border border-border bg-muted text-foreground hover:-translate-y-px hover:bg-border',
        ghost: 'text-muted-foreground hover:bg-muted hover:text-foreground',
        danger:
          'border border-status-red/25 bg-status-red/15 text-status-red hover:bg-status-red/25',
      },
      size: {
        sm: 'px-2.5 py-1.5 text-xs',
        md: 'px-4 py-2 text-sm',
      },
    },
    defaultVariants: {
      variant: 'secondary',
      size: 'md',
    },
  },
)

/**
 * Props for {@link Button}. Inherits standard button attrs + cva
 * variant props (`variant`, `size`). `asChild` follows the Radix Slot
 * pattern — when true, props are forwarded to the single child instead
 * of rendering a `<button>` (lets a `<Link>` adopt button styling).
 */
export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean
}

/**
 * shadcn-style `Button` primitive with the project's variant set
 * (primary / secondary / ghost / danger) and size set (sm / md).
 * Defaults to secondary at md. Use `asChild` to wrap a non-button
 * trigger (typically a routing Link) without losing button styling.
 */
export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Component = asChild ? Slot : 'button'
    return (
      <Component
        ref={ref}
        className={mergeClassNames(
          buttonVariants({ variant, size, className }),
        )}
        {...props}
      />
    )
  },
)
Button.displayName = 'Button'

export { buttonVariants }
