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

export interface BadgeProps
  extends Omit<React.HTMLAttributes<HTMLSpanElement>, 'color'>,
    VariantProps<typeof badgeVariants> {}

export function Badge({
  color,
  className,
  ...props
}: BadgeProps): React.ReactElement {
  return <span className={cn(badgeVariants({ color }), className)} {...props} />
}

type BadgeColor = NonNullable<VariantProps<typeof badgeVariants>['color']>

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
