import * as TooltipPrimitive from '@radix-ui/react-tooltip'
import * as React from 'react'
import { mergeClassNames } from './utils'

/** Radix `Tooltip.Provider` re-export — mount at the app root so child triggers can share delay-group configuration. */
export const TooltipProvider: typeof TooltipPrimitive.Provider =
  TooltipPrimitive.Provider

/** Styled tooltip bubble — bordered, padded, monospace-xs, with side-aware enter/exit animations. */
export const TooltipContent = React.forwardRef<
  React.ComponentRef<typeof TooltipPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof TooltipPrimitive.Content>
>(({ className, sideOffset = 4, ...props }, ref) => (
  <TooltipPrimitive.Content
    ref={ref}
    sideOffset={sideOffset}
    className={mergeClassNames(
      'z-50 whitespace-nowrap rounded-lg border border-border bg-muted px-2.5 py-1.5 text-foreground text-xs shadow-xl',
      'fade-in-0 zoom-in-95 data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 animate-in data-[state=closed]:animate-out',
      'data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2',
      className,
    )}
    {...props}
  />
))
TooltipContent.displayName = TooltipPrimitive.Content.displayName

/** Convenience wrapper — keeps existing `<Tooltip content="...">` call sites working. */
export function Tooltip({
  children,
  content,
}: {
  children: React.ReactNode
  content: string
}): React.ReactElement {
  return (
    <TooltipPrimitive.Root>
      <TooltipPrimitive.Trigger asChild>
        <span className="inline-flex">{children}</span>
      </TooltipPrimitive.Trigger>
      <TooltipContent>{content}</TooltipContent>
    </TooltipPrimitive.Root>
  )
}
