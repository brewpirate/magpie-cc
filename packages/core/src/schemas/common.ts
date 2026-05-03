import { z } from 'zod'

/** Standard error envelope returned by all API routes on failure. */
export const ErrorSchema = z.object({ error: z.string() })
export type ApiError = z.infer<typeof ErrorSchema>

/** Standard success envelope returned by mutating routes that return no data. */
export const OkSchema = z.object({ ok: z.literal(true) })
export type OkResponse = z.infer<typeof OkSchema>

/**
 * Query parameter for observability and session routes that accept a
 * relative time range. Routes that need `'24h'` use {@link WindowQuery} in
 * `packages/server/lib/window.ts` instead.
 */
export const RangeQuery = z.object({
  range: z.enum(['today', '7d', '30d']).optional().default('7d'),
})
export type RangeQueryInput = z.infer<typeof RangeQuery>

/** Path parameter for routes that identify a resource by UUID. */
export const UuidParam = z.object({ id: z.string().uuid() })
export type UuidParamInput = z.infer<typeof UuidParam>
