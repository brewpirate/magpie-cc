import * as React from 'react'
import { mergeClassNames } from './utils'

/**
 * shadcn `Card` primitive — bordered, padded container with the
 * `rounded-card` token and the `animate-fade-in` mount animation. The
 * dashboard's panels (per-feature cards on every page) compose `Card` +
 * the matching `CardHeader` / `CardTitle` / `CardContent` etc. children
 * rather than rolling their own.
 *
 * Restrained hover feedback: a 2px lift + the deeper `shadow-card-hover`,
 * eased over 150ms, so a card acknowledges the pointer without bouncing.
 * Honoured-out under `prefers-reduced-motion` (see app.css).
 */
export const Card = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={mergeClassNames(
      'animate-fade-in rounded-card border border-border bg-card p-6 shadow-card transition duration-150 hover:-translate-y-0.5 hover:shadow-card-hover',
      className,
    )}
    {...props}
  />
))
Card.displayName = 'Card'

/**
 * Header slot for {@link Card}. Bottom margin + column-flex stacks
 * `CardTitle` above `CardDescription`. No bottom border — the visual
 * hierarchy comes from font weight, not divider lines.
 */
export const CardHeader = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={mergeClassNames('mb-4 flex flex-col gap-1', className)}
    {...props}
  />
))
CardHeader.displayName = 'CardHeader'

/**
 * Title slot for {@link CardHeader} — renders as an `h3` in the `text-heading`
 * role (Inter, semibold, one tier above body). Heading text is sans by design
 * (dual-typeface: see the type scale in `app.css`) so card titles read as
 * titles, not as code. Wrap with a `Tooltip` if the title needs hover-explained
 * context (a common pattern on dense KPI cards).
 */
export const CardTitle = React.forwardRef<
  HTMLHeadingElement,
  React.HTMLAttributes<HTMLHeadingElement>
>(({ className, ...props }, ref) => (
  <h3
    ref={ref}
    className={mergeClassNames('text-foreground text-heading', className)}
    {...props}
  />
))
CardTitle.displayName = 'CardTitle'

/**
 * Subtitle / "what this card shows" slot for {@link CardHeader}.
 * Rendered in the muted `text-label` role (Inter, 12px) — smaller and quieter
 * than {@link CardTitle}; intended for one-sentence prose context, not metric
 * values.
 */
export const CardDescription = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLParagraphElement>
>(({ className, ...props }, ref) => (
  <p
    ref={ref}
    className={mergeClassNames('text-label text-muted-foreground', className)}
    {...props}
  />
))
CardDescription.displayName = 'CardDescription'

/**
 * Main body slot for {@link Card}. Deliberately style-light — most
 * cards lay out their own content with bespoke grids/flexes inside
 * `CardContent`. Exists so component shapes stay consistent even when
 * the body has no extra wrapper styling.
 */
export const CardContent = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div ref={ref} className={mergeClassNames('', className)} {...props} />
))
CardContent.displayName = 'CardContent'

/**
 * Footer slot for {@link Card} — divides off the bottom with a top
 * border and provides default flex-row alignment for the trailing
 * action row (commonly a link, a "view all" button, or summary metadata).
 */
export const CardFooter = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={mergeClassNames(
      'mt-4 flex items-center border-border border-t pt-4',
      className,
    )}
    {...props}
  />
))
CardFooter.displayName = 'CardFooter'
