import { z } from 'zod'

/** One day's diary index entry from `/api/diary/entries` (no body — list view). */
export const DiaryEntrySummarySchema = z.object({
  date: z.string(),
  entry_count: z.number(),
  preview: z.string(),
  size_bytes: z.number(),
  modified_at: z.iso.datetime(),
})
export type DiaryEntrySummary = z.infer<typeof DiaryEntrySummarySchema>

/**
 * How a session relates in time to a diary block: `active-during` (overlaps the
 * block), `adjacent` (just before/after, carries a `delta_seconds`), or
 * `same-day` (same calendar day, no tight overlap). Issue #154.
 */
export const DiaryLinkTierSchema = z.enum([
  'active-during',
  'adjacent',
  'same-day',
])
export type DiaryLinkTier = z.infer<typeof DiaryLinkTierSchema>

const DiarySessionLinkBaseSchema = z.object({
  session_id: z.string(),
  cwd: z.string().nullable(),
  title: z.string().nullable(),
  started_at: z.iso.datetime().nullable(),
  ended_at: z.iso.datetime().nullable(),
  // P1/#154 — last activity timestamp. Used by consumers that need to bound
  // rendering at "data ends here" rather than treating a null ended_at as
  // "still running indefinitely."
  last_event_ts: z.iso.datetime().nullable(),
})

/**
 * A session linked to a diary block, discriminated by {@link DiaryLinkTierSchema}.
 * Only the `adjacent` tier carries `delta_seconds` (signed distance from the
 * block); the others have no extra fields.
 */
export const DiarySessionLinkSchema = z.discriminatedUnion('tier', [
  DiarySessionLinkBaseSchema.extend({ tier: z.literal('active-during') }),
  DiarySessionLinkBaseSchema.extend({
    tier: z.literal('adjacent'),
    delta_seconds: z.number(),
  }),
  DiarySessionLinkBaseSchema.extend({ tier: z.literal('same-day') }),
])
export type DiarySessionLink = z.infer<typeof DiarySessionLinkSchema>

/** One timestamped block within a diary entry, with the sessions active around it. */
export const DiaryBlockSchema = z.object({
  time: z.string(),
  body: z.string(),
  sessions: z.array(DiarySessionLinkSchema),
})
export type DiaryBlock = z.infer<typeof DiaryBlockSchema>

/** Full diary entry from `/api/diary/entries/{date}` — preamble + timed blocks. */
export const DiaryEntrySchema = z.object({
  date: z.string(),
  content: z.string(),
  entry_count: z.number(),
  size_bytes: z.number(),
  modified_at: z.iso.datetime(),
  preamble: z.string(),
  blocks: z.array(DiaryBlockSchema),
})
export type DiaryEntry = z.infer<typeof DiaryEntrySchema>
