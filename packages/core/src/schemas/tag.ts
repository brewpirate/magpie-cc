import { z } from 'zod'
import { OpsTagRowSchema } from '../db/tables/ops-tags'

/**
 * A user-defined tag as exposed by the API. Derived directly from
 * {@link OpsTagRowSchema}; the response shape is the full row including the
 * normalised `slug` (clients use it for URL params on `/sessions?tag=<slug>`).
 */
export const TagSchema: typeof OpsTagRowSchema = OpsTagRowSchema
export type Tag = z.infer<typeof TagSchema>

/** Response of `/api/tags` — list of every tag the user has defined. */
export const TagsResponseSchema = z.object({
  tags: z.array(TagSchema),
})
export type TagsResponse = z.infer<typeof TagsResponseSchema>

/**
 * Request body for creating a tag. `name` is required and non-empty; the
 * server normalises it into a `slug` (lowercase + trim) and treats a
 * duplicate-slug POST as idempotent — returning the existing tag rather than
 * erroring — so the command-palette "quick tag" flow stays cheap.
 */
export const CreateTagBody = z.object({
  name: z.string().min(1),
})
export type CreateTag = z.infer<typeof CreateTagBody>

/**
 * Partial update body for a tag. Only `name` is mutable in Phase 1 (the
 * `color` column is reserved for a future UI affordance and is not yet
 * editable). A name change re-derives `slug`, which means the rename is
 * rejected with 409 if the new slug already exists.
 */
export const PatchTagBody = z.object({
  name: z.string().min(1).optional(),
})
export type PatchTag = z.infer<typeof PatchTagBody>
