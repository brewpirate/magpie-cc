import { createLogger } from '@helios/core'

/** Module logger for the Anthropic transport seam (rate-limit + backoff events). */
const logger = createLogger('anthropic-client')

/** Anthropic OAuth usage endpoint — plan limits shown on the account card. */
export const ANTHROPIC_OAUTH_USAGE_URL =
  'https://api.anthropic.com/api/oauth/usage'

/** Anthropic Messages API — used by the natural-language schedule parser. */
export const ANTHROPIC_MESSAGES_URL = 'https://api.anthropic.com/v1/messages'

/** `anthropic-beta` header the OAuth usage endpoint requires to return data. */
export const ANTHROPIC_OAUTH_BETA_HEADER = 'oauth-2025-04-20'

/** `anthropic-version` header for the Messages API. */
export const ANTHROPIC_VERSION_HEADER = '2023-06-01'

/** Cooldown applied after a 429 when Anthropic sends no Retry-After header. */
const DEFAULT_BACKOFF_MS = 60_000

/** Upper bound on a honoured Retry-After, so a bad header can't wedge a credential. */
const MAX_BACKOFF_MS = 300_000

/**
 * The anthropic config the seam reads live each call: the proactive rate cap
 * (per-credential calls/min) and the usage result-cache TTL (the latter is not
 * used by the seam itself but exposed via {@link AnthropicClient.getConfig} so
 * the usage layer reads one source for both).
 */
export interface AnthropicControlConfig {
  rateLimitPerMin: number
  usageCacheTtlMs: number
}

/**
 * Outcome of a controlled Anthropic call. `rate_limited` covers BOTH a
 * proactive local cap (the bucket was empty, so no upstream call was made) AND
 * a tracked post-429 cooldown — in both cases the caller should serve stale /
 * surface a retry rather than treating it as a hard error.
 */
export type AnthropicFetchResult =
  | { kind: 'response'; response: Response }
  | { kind: 'rate_limited'; retryAfterMs: number }
  | { kind: 'error' }

/** Arguments for a single controlled Anthropic request. */
export interface AnthropicFetchOpts {
  /**
   * Stable per-credential identifier (a hash of the OAuth token or API key —
   * NOT the secret). The rate bucket and the post-429 cooldown are keyed by
   * this, because Anthropic's limits are per-credential, not per-endpoint.
   */
  credentialKey: string
  /**
   * Single-flight key. Concurrent calls with the same key share one in-flight
   * promise and a single upstream request — this is what closes the
   * burst-of-pollers race (two tabs + the capture loop hitting an expired
   * cache simultaneously would otherwise fire N upstream calls).
   */
  dedupeKey: string
  url: string
  init?: RequestInit
}

/** The controlled Anthropic transport seam. Every upstream call goes through `fetch`. */
export interface AnthropicClient {
  /** Issue a rate-capped, single-flighted, backoff-aware Anthropic request. */
  fetch(opts: AnthropicFetchOpts): Promise<AnthropicFetchResult>
  /** The live control config (rate cap + usage TTL) the consumers also read. */
  getConfig(): AnthropicControlConfig
}

/** Options for {@link createAnthropicClient}. */
export interface CreateAnthropicClientOpts {
  /**
   * Returns the current control config. In production this reads the cached
   * ops-config (so a saved rate-cap change is live); tests pass a fixed value.
   */
  getConfig: () => AnthropicControlConfig
}

/** Parse a Retry-After header (integer seconds) into clamped milliseconds. */
function parseRetryAfterMs(retryAfterHeader: string | null): number {
  const seconds = retryAfterHeader ? Number.parseInt(retryAfterHeader, 10) : NaN
  if (Number.isNaN(seconds) || seconds <= 0) return DEFAULT_BACKOFF_MS
  return Math.min(seconds * 1000, MAX_BACKOFF_MS)
}

/**
 * Per-credential rate-limit state: a token bucket (continuous refill) plus a
 * post-429 cooldown deadline. Held in the factory closure, never module scope.
 */
interface CredentialBucket {
  tokens: number
  lastRefillMs: number
  cooldownUntilMs: number
}

/**
 * Creates the Anthropic transport seam (issue #339). Constructed once at the
 * server entry point and injected into every consumer (the usage path and the
 * schedule NL parser) so that EVERY upstream Anthropic call is funnelled
 * through one proactive rate cap + single-flight + 429 backoff. The
 * per-credential buckets and the in-flight map live in this closure rather than
 * module scope (per `dependency-injection.md`), so tests get a fresh,
 * isolated instance.
 */
export function createAnthropicClient(
  opts: CreateAnthropicClientOpts,
): AnthropicClient {
  const { getConfig } = opts
  const buckets = new Map<string, CredentialBucket>()
  const inflight = new Map<string, Promise<AnthropicFetchResult>>()

  function ratePerMinute(): number {
    // Schema floors this at 1, but guard anyway so msPerToken can't divide by 0.
    return Math.max(1, getConfig().rateLimitPerMin)
  }

  function getBucket(credentialKey: string, nowMs: number): CredentialBucket {
    const existing = buckets.get(credentialKey)
    if (existing) return existing
    const ratePerMin = ratePerMinute()
    // Start full so the first burst up to the cap isn't throttled.
    const fresh: CredentialBucket = {
      tokens: ratePerMin,
      lastRefillMs: nowMs,
      cooldownUntilMs: 0,
    }
    buckets.set(credentialKey, fresh)
    return fresh
  }

  // Continuous refill: add the fraction of a minute elapsed, capped at the
  // current rate (which doubles as the burst capacity).
  function refill(bucket: CredentialBucket, nowMs: number): void {
    const ratePerMin = ratePerMinute()
    const elapsedMs = Math.max(0, nowMs - bucket.lastRefillMs)
    const refilled = (elapsedMs / 60_000) * ratePerMin
    bucket.tokens = Math.min(ratePerMin, bucket.tokens + refilled)
    bucket.lastRefillMs = nowMs
  }

  async function doFetch(
    fetchOpts: AnthropicFetchOpts,
  ): Promise<AnthropicFetchResult> {
    const { credentialKey, url, init } = fetchOpts
    const nowMs = Date.now()
    const bucket = getBucket(credentialKey, nowMs)

    // 1. Inside a post-429 cooldown — refuse without calling upstream.
    if (nowMs < bucket.cooldownUntilMs) {
      return {
        kind: 'rate_limited',
        retryAfterMs: bucket.cooldownUntilMs - nowMs,
      }
    }

    // 2. Proactive rate cap — refuse without calling upstream when the bucket
    // is empty (the hard ceiling that makes "every call controlled" true even
    // for a runaway caller).
    refill(bucket, nowMs)
    if (bucket.tokens < 1) {
      const msPerToken = 60_000 / ratePerMinute()
      const retryAfterMs = Math.ceil((1 - bucket.tokens) * msPerToken)
      logger.debug({ credentialKey }, 'anthropic call rate-capped locally')
      return { kind: 'rate_limited', retryAfterMs }
    }
    bucket.tokens -= 1

    // 3. Make the call.
    const response = await fetch(url, init).catch(() => null)
    if (!response) return { kind: 'error' }

    // 4. Absorb a 429: arm the per-credential cooldown so subsequent calls (on
    // ANY endpoint sharing this credential) back off, and surface it as
    // rate_limited so the caller serves stale.
    if (response.status === 429) {
      const retryAfterMs = parseRetryAfterMs(
        response.headers.get('retry-after'),
      )
      bucket.cooldownUntilMs = Date.now() + retryAfterMs
      logger.warn(
        { credentialKey, retryAfterMs },
        'anthropic returned 429; cooldown armed',
      )
      return { kind: 'rate_limited', retryAfterMs }
    }

    return { kind: 'response', response }
  }

  return {
    fetch: (fetchOpts: AnthropicFetchOpts): Promise<AnthropicFetchResult> => {
      // Single-flight: an identical request already in flight shares its promise.
      const existing = inflight.get(fetchOpts.dedupeKey)
      if (existing) return existing
      const promise = doFetch(fetchOpts).finally(() => {
        inflight.delete(fetchOpts.dedupeKey)
      })
      inflight.set(fetchOpts.dedupeKey, promise)
      return promise
    },
    getConfig,
  }
}
