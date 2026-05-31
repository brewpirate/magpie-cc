import * as React from 'react'
import * as TabsPrimitive from '@radix-ui/react-tabs'
import { mergeClassNames } from '@/components/ui/utils'

/**
 * Root tab container (re-export of Radix's tab root). Reach for the Tabs family
 * when a panel needs to switch between mutually-exclusive views in the same
 * space (e.g. swapping chart breakdowns) rather than stacking them.
 */
const Tabs: typeof TabsPrimitive.Root = TabsPrimitive.Root

/**
 * Horizontal strip that holds the {@link TabsTrigger} buttons. Styled as a
 * muted pill rail so the active tab reads as raised against its siblings.
 */
const TabsList = React.forwardRef<
  React.ComponentRef<typeof TabsPrimitive.List>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.List>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.List
    ref={ref}
    className={mergeClassNames(
      'inline-flex h-10 items-center justify-center rounded-md bg-muted p-1 text-muted-foreground',
      className,
    )}
    {...props}
  />
))
TabsList.displayName = TabsPrimitive.List.displayName

/**
 * Clickable tab label inside a {@link TabsList}. Carries the active-state
 * styling so the selected view is obvious; pair one trigger with one
 * {@link TabsContent} sharing the same `value`.
 */
const TabsTrigger = React.forwardRef<
  React.ComponentRef<typeof TabsPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Trigger
    ref={ref}
    className={mergeClassNames(
      'inline-flex items-center justify-center whitespace-nowrap rounded-sm px-3 py-1.5 font-medium text-sm ring-offset-background transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-sm',
      className,
    )}
    {...props}
  />
))
TabsTrigger.displayName = TabsPrimitive.Trigger.displayName

/**
 * The view rendered when its matching {@link TabsTrigger} is active. Radix
 * mounts/unmounts this based on the selected `value`, so panels can keep each
 * tab's content lazy and self-contained.
 */
const TabsContent = React.forwardRef<
  React.ComponentRef<typeof TabsPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Content>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Content
    ref={ref}
    className={mergeClassNames(
      'mt-2 ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
      className,
    )}
    {...props}
  />
))
TabsContent.displayName = TabsPrimitive.Content.displayName

export { Tabs, TabsList, TabsTrigger, TabsContent }
