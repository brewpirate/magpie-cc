import { z } from 'zod'

/** Free-form metric totals keyed by metric name (e.g. `{ edits: 12, commits: 3 }`). */
export const ProductivityTotalsSchema = z.record(z.string(), z.number())
export type ProductivityTotals = z.infer<typeof ProductivityTotalsSchema>

/** One per-day, per-metric row inside the productivity response. */
export const ProductivityDailyRowSchema = z.object({
  date: z.string(),
  metric_name: z.string(),
  total: z.number(),
})
export type ProductivityDailyRow = z.infer<typeof ProductivityDailyRowSchema>

/** Response of `/api/activity/productivity` — overall totals plus a daily breakdown. */
export const ProductivityResponseSchema = z.object({
  totals: ProductivityTotalsSchema,
  daily: z.array(ProductivityDailyRowSchema),
})
export type ProductivityResponse = z.infer<typeof ProductivityResponseSchema>
