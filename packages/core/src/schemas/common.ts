import { z } from 'zod'

/** Standard error envelope returned by all API routes on failure. */
export const ErrorSchema = z.object({ error: z.string() })
export type ApiError = z.infer<typeof ErrorSchema>

/** Standard success envelope returned by mutating routes that return no data. */
export const OkSchema = z.object({ ok: z.literal(true) })
export type OkResponse = z.infer<typeof OkSchema>

/**
 * The full vocabulary of relative time-range presets understood across the
 * stack — server route validators, the `buildDateFilter` SQL helper, and the
 * dashboard range selectors. This is the single source of truth: server and
 * dashboard derive their (sometimes narrower) accepted sets from this list
 * rather than re-listing the literals. Previously this vocabulary was
 * re-declared in at least five server sites (`lib/date-range-filter.ts`,
 * `routes/observability.ts`, `routes/sessions.ts`, `routes/triage.ts`,
 * `routes/projects.ts`) plus ~26 dashboard components, and it drifted: the old
 * core `RangeQuery` enum omitted `'24h'` and `'all'` that the dashboard sends
 * live.
 *
 * `'all'` means "no lower bound" (whole history); the others are relative
 * windows ending at now.
 */
export const RANGE_PRESETS = ['today', '24h', '7d', '30d', 'all'] as const

/** One of the {@link RANGE_PRESETS} literals. */
export type RangePreset = (typeof RANGE_PRESETS)[number]

/** Zod enum over {@link RANGE_PRESETS}. Use to validate a `range` field. */
export const RangePresetSchema = z.enum(RANGE_PRESETS)

/**
 * Query parameter for routes that accept a relative time range. Validates the
 * `range` field against the full {@link RANGE_PRESETS} vocabulary and defaults
 * to `'7d'` when omitted. Routes that need additional fields (e.g. explicit
 * `from`/`to` bounds) extend this; routes that accept only a subset narrow it
 * with `RangePresetSchema`, but never re-list the literals.
 */
export const RangeQuery = z.object({
  range: RangePresetSchema.optional().default('7d'),
})
export type RangeQueryInput = z.infer<typeof RangeQuery>

/** Path parameter for routes that identify a resource by UUID. */
export const UuidParam = z.object({ id: z.string().uuid() })
export type UuidParamInput = z.infer<typeof UuidParam>
