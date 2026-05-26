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

/**
 * Per-MTok USD pricing for headline Claude models, sourced from public
 * Anthropic pricing. Keys are canonical model ids (no datestamp or instance
 * suffix) — resolve a raw id with {@link canonicalizeModelId} or look pricing
 * up directly with {@link lookupModelPricing}.
 *
 * Single source of truth shared by the server (persisted cost at ingest) and
 * the dashboard (fallback estimate), so the two can never drift apart.
 */
export const MODEL_PRICING: Record<string, ModelPricing> = {
  'claude-opus-4-7': {
    input: 15,
    output: 75,
    cacheWrite: 18.75,
    cacheRead: 1.5,
  },
  'claude-opus-4-6': {
    input: 15,
    output: 75,
    cacheWrite: 18.75,
    cacheRead: 1.5,
  },
  'claude-sonnet-4-6': {
    input: 3,
    output: 15,
    cacheWrite: 3.75,
    cacheRead: 0.3,
  },
  'claude-sonnet-4-5': {
    input: 3,
    output: 15,
    cacheWrite: 3.75,
    cacheRead: 0.3,
  },
  'claude-haiku-4-5': { input: 1, output: 5, cacheWrite: 1.25, cacheRead: 0.1 },
}

/**
 * Sonnet-tier rates the dashboard substitutes when a model id is absent from
 * {@link MODEL_PRICING}, so its breakdown always shows an estimate. The server
 * persists `null` for unknown models instead (see {@link computeModelCostUsd})
 * — the dashboard estimates, the server records invoice-faithful truth.
 */
export const DEFAULT_MODEL_PRICING: ModelPricing = {
  input: 3,
  output: 15,
  cacheWrite: 3.75,
  cacheRead: 0.3,
}

/**
 * Strips a trailing instance suffix like `[1m]` from a model id. Anthropic
 * uses these to flag long-context / non-default variants that share pricing
 * with the base model, so they're removed before the {@link MODEL_PRICING}
 * lookup.
 */
const INSTANCE_SUFFIX = /\[[^\]]+\]$/

/**
 * Strips a trailing `-YYYYMMDD` datestamp from a model id. Anthropic publishes
 * dated snapshots (`claude-opus-4-7-20251001`) that share pricing with their
 * base alias (`claude-opus-4-7`); the datestamp is removed before
 * {@link MODEL_PRICING} lookup so both forms resolve.
 */
const DATESTAMP_SUFFIX = /-\d{8}$/

/**
 * Reduce a raw model id to its {@link MODEL_PRICING} key by stripping a
 * trailing `[...]` instance suffix (e.g. `[1m]`) and a `-YYYYMMDD` datestamp.
 * Both `claude-opus-4-7[1m]` and `claude-opus-4-7-20251001` resolve to
 * `claude-opus-4-7`.
 *
 * The instance suffix is stripped before the datestamp so a combined
 * `claude-opus-4-7-20251001[1m]` reduces fully — stripping the datestamp first
 * would leave the trailing `]` in place and miss the datestamp.
 */
export function canonicalizeModelId(model: string): string {
  return model.replace(INSTANCE_SUFFIX, '').replace(DATESTAMP_SUFFIX, '').trim()
}

/**
 * Look up pricing for a raw model id, canonicalizing it first. Returns null
 * when the model isn't in {@link MODEL_PRICING}; callers that want an estimate
 * fall back to {@link DEFAULT_MODEL_PRICING}.
 */
export function lookupModelPricing(model: string): ModelPricing | null {
  return MODEL_PRICING[canonicalizeModelId(model)] ?? null
}

/**
 * Inputs to {@link computeModelCostUsd}. `model` is `null` when the source row
 * carried no model id, which yields a `null` cost. Token fields are named after
 * the Anthropic API usage fields; the `cacheCreateTokens` count is priced at
 * the `cacheWrite` rate (see {@link ModelPricing}).
 */
export interface ComputeModelCostUsdOpts {
  model: string | null
  inputTokens: number
  outputTokens: number
  cacheCreateTokens: number
  cacheReadTokens: number
}

/**
 * Decimal places retained when persisting computed costs. Four places ($0.0001)
 * matches Anthropic's published per-million-token rates and keeps single-call
 * costs distinguishable for low-token operations.
 */
const COST_DECIMAL_PLACES = 4

/**
 * Multiplier used to round a float USD value to {@link COST_DECIMAL_PLACES}
 * via `Math.round(value * factor) / factor`. Stored as a separate const so the
 * rounding factor and the place count can't drift apart.
 */
const COST_ROUNDING_FACTOR: number = 10 ** COST_DECIMAL_PLACES

/**
 * Anthropic publishes pricing per million tokens; their per-token rate is
 * {@link ModelPricing} field / this constant. Named for readability at the
 * single multiplication site rather than left as a literal `1_000_000`.
 */
const TOKENS_PER_MILLION = 1_000_000

/**
 * Persisted-cost computation with server semantics: returns `null` for a null
 * or unknown model so the caller stores NULL rather than a misleading
 * estimate, and rounds to 4 decimal places. The dashboard's estimate path uses
 * {@link lookupModelPricing} with a {@link DEFAULT_MODEL_PRICING} fallback
 * instead, keeping full precision while it accumulates per-event.
 *
 * @param opts.model - Raw model id (canonicalized internally); null yields null
 * @param opts.cacheCreateTokens - `cache_creation_input_tokens`, priced at the `cacheWrite` rate
 * @param opts.cacheReadTokens - `cache_read_input_tokens`, priced at the `cacheRead` rate
 * @returns USD cost rounded to 4 decimals, or null for an unpriceable model
 */
export function computeModelCostUsd(
  opts: ComputeModelCostUsdOpts,
): number | null {
  const {
    model,
    inputTokens,
    outputTokens,
    cacheCreateTokens,
    cacheReadTokens,
  } = opts
  if (model === null || model === '') return null
  const pricing = lookupModelPricing(model)
  if (pricing === null) return null
  const cost =
    (inputTokens * pricing.input +
      outputTokens * pricing.output +
      cacheCreateTokens * pricing.cacheWrite +
      cacheReadTokens * pricing.cacheRead) /
    TOKENS_PER_MILLION
  return Math.round(cost * COST_ROUNDING_FACTOR) / COST_ROUNDING_FACTOR
}
