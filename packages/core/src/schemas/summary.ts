import { z } from 'zod'

/**
 * Main-page headline aggregate from `/api/summary`. `today_*` fields are
 * scoped to the operator's local-day (SQLite `'localtime'`); `week_*` covers a
 * rolling 7-day UTC window. All counts are coalesced to 0 server-side so the
 * dashboard never has to guard for null.
 */
export const SummarySchema = z.object({
  today_sessions: z.number(),
  today_tokens: z.number(),
  today_tools: z.number(),
  today_errors: z.number(),
  week_sessions: z.number(),
  week_tokens: z.number(),
})
export type Summary = z.infer<typeof SummarySchema>
