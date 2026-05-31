import * as React from 'react'
import { mergeClassNames } from './utils'

/**
 * Styled container for chart tooltips (Recharts) and small hover popovers.
 * Standardises the rounded popover surface so every chart in the dashboard
 * presents the same visual treatment — previously each tooltip rebuilt the
 * `rounded-md border bg-popover px-2.5 py-2 text-xs shadow-md` stack inline.
 *
 * Children render directly inside; pass a custom `className` to layer
 * positioning (e.g. `pointer-events-none absolute z-10`) for free-floating
 * tooltips that aren't driven by Recharts.
 */
export const ChartTooltip = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={mergeClassNames(
      'rounded-md border border-border bg-popover px-2.5 py-2 text-xs shadow-md',
      className,
    )}
    {...props}
  />
))
ChartTooltip.displayName = 'ChartTooltip'
