import { z } from 'zod'

/**
 * Per-MTok USD rates for a single Claude model.
 *
 * `cacheWrite` is the cache-*creation* rate, charged on
 * `cache_creation_input_tokens`; `cacheRead` is the cache-*hit* rate, charged
 * on `cache_read_input_tokens`. Anthropic's convention is write = 1.25x base
 * input and read = 0.1x base input — the asymmetric naming (`cacheWrite` price
 * vs `cacheCreateTokens` count) is deliberate: tokens are named after the API
 * field, the rate after the billing action.
 */
export const ModelPricingSchema = z.object({
  input: z.number(),
  output: z.number(),
  cacheWrite: z.number(),
  cacheRead: z.number(),
})

/** Per-MTok USD rate set for one model, inferred from {@link ModelPricingSchema}. */
export type ModelPricing = z.infer<typeof ModelPricingSchema>
