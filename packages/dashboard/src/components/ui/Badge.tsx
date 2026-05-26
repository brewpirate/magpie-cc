import type * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from './utils'

const badgeVariants = cva(
  'inline-flex items-center rounded-full px-2 py-0.5 font-medium text-xs',
  {
    variants: {
      color: {
        green: 'pill-green',
        amber: 'pill-amber',
        red: 'pill-red',
        cyan: 'pill-cyan',
        primary: 'pill-primary',
        neutral: 'pill-neutral',
        purple: 'pill-purple',
        orange: 'pill-orange',
        pink: 'pill-pink',
        lime: 'pill-lime',
        blue: 'pill-blue',
      },
    },
    defaultVariants: {
      color: 'neutral',
    },
  },
)

/**
 * Props for {@link Badge}. Inherits standard span attrs (omitting the
 * native HTML `color` attr so the variant prop owns it) and adds the
 * cva-derived `color` discriminator.
 */
export interface BadgeProps
  extends Omit<React.HTMLAttributes<HTMLSpanElement>, 'color'>,
    VariantProps<typeof badgeVariants> {}

/**
 * Pill-shaped status indicator with the project's `pill-*` color tokens.
 * Used in every list row that surfaces categorical state (task state,
 * session source, signal kind). Defaults to the neutral palette.
 */
export function Badge({
  color,
  className,
  ...props
}: BadgeProps): React.ReactElement {
  return <span className={cn(badgeVariants({ color }), className)} {...props} />
}

type BadgeColor = NonNullable<VariantProps<typeof badgeVariants>['color']>

/**
 * Domain-specific wrapper that maps a task / session `state` string to
 * the right {@link Badge} color. `null` renders as a neutral `idle`
 * pill; unknown states fall through to neutral so the UI never crashes
 * on a state we haven't mapped yet.
 */
export function StatePill({
  state,
}: {
  state: string | null
}): React.ReactElement {
  if (!state) return <Badge color="neutral">idle</Badge>
  const map: Record<string, BadgeColor> = {
    running: 'cyan',
    done: 'green',
    failed: 'red',
    pending: 'amber',
    awaiting_approval: 'amber',
    cancelled: 'neutral',
  }
  return <Badge color={(map[state] ?? 'neutral') as BadgeColor}>{state}</Badge>
}
