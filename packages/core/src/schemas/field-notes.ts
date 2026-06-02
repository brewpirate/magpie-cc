import { z } from 'zod'

/** One day's field-notes index entry from `/api/field-notes/entries` (no body — list view). */
export const FieldNotesEntrySummarySchema = z.object({
  date: z.string(),
  entry_count: z.number(),
  preview: z.string(),
  size_bytes: z.number(),
  modified_at: z.iso.datetime(),
})
export type FieldNotesEntrySummary = z.infer<
  typeof FieldNotesEntrySummarySchema
>

/**
 * How a session relates in time to a field-notes block: `active-during`
 * (overlaps the block), `adjacent` (just before/after, carries a
 * `delta_seconds`), or `same-day` (same calendar day, no tight overlap).
 * Issue #154.
 */
export const FieldNotesLinkTierSchema = z.enum([
  'active-during',
  'adjacent',
  'same-day',
])
export type FieldNotesLinkTier = z.infer<typeof FieldNotesLinkTierSchema>

const FieldNotesSessionLinkBaseSchema = z.object({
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
 * A session linked to a field-notes block, discriminated by
 * {@link FieldNotesLinkTierSchema}. Only the `adjacent` tier carries
 * `delta_seconds` (signed distance from the block); the others have no extra
 * fields.
 */
export const FieldNotesSessionLinkSchema = z.discriminatedUnion('tier', [
  FieldNotesSessionLinkBaseSchema.extend({ tier: z.literal('active-during') }),
  FieldNotesSessionLinkBaseSchema.extend({
    tier: z.literal('adjacent'),
    delta_seconds: z.number(),
  }),
  FieldNotesSessionLinkBaseSchema.extend({ tier: z.literal('same-day') }),
])
export type FieldNotesSessionLink = z.infer<typeof FieldNotesSessionLinkSchema>

/** One timestamped block within a field-notes entry, with the sessions active around it. */
export const FieldNotesBlockSchema = z.object({
  time: z.string(),
  body: z.string(),
  sessions: z.array(FieldNotesSessionLinkSchema),
})
export type FieldNotesBlock = z.infer<typeof FieldNotesBlockSchema>

/** Full field-notes entry from `/api/field-notes/entries/{date}` — preamble + timed blocks. */
export const FieldNotesEntrySchema = z.object({
  date: z.string(),
  content: z.string(),
  entry_count: z.number(),
  size_bytes: z.number(),
  modified_at: z.iso.datetime(),
  preamble: z.string(),
  blocks: z.array(FieldNotesBlockSchema),
})
export type FieldNotesEntry = z.infer<typeof FieldNotesEntrySchema>
