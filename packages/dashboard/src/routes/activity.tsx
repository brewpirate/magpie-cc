import { createFileRoute } from '@tanstack/react-router'
import { ActivityPage } from '@/pages/ActivityPage'
import type { Range } from '@/components/panels/ObservabilityPanels'

const VALID_RANGES: Range[] = ['today', '24h', '7d', '30d']

export const Route = createFileRoute('/activity')({
  validateSearch: (search: Record<string, unknown>) => ({
    range: VALID_RANGES.includes(search.range as Range)
      ? (search.range as Range)
      : ('7d' as const),
  }),
  component: ActivityPage,
})
