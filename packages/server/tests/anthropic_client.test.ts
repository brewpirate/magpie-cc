import { afterEach, describe, expect, test } from 'bun:test'
import {
  type AnthropicControlConfig,
  createAnthropicClient,
} from '../lib/anthropic/client'

const origFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = origFetch
})

/** Stub globalThis.fetch with a fixed status and count the upstream calls. */
function stubFetch(opts: { status?: number; headers?: Record<string, string> } = {}): {
  callCount: () => number
} {
  const { status = 200, headers = {} } = opts
  let count = 0
  globalThis.fetch = (async () => {
    count += 1
    return new Response(JSON.stringify({ ok: true }), {
      status,
      headers: { 'content-type': 'application/json', ...headers },
    })
  }) as unknown as typeof fetch
  return { callCount: () => count }
}

function clientWith(config: AnthropicControlConfig): ReturnType<typeof createAnthropicClient> {
  return createAnthropicClient({ getConfig: () => config })
}

describe('createAnthropicClient — single-flight', () => {
  test('concurrent identical requests share one upstream call', async () => {
    const fetchStub = stubFetch()
    const anthropic = clientWith({ rateLimitPerMin: 100, usageCacheTtlMs: 0 })
    const opts = {
      credentialKey: 'cred-a',
      dedupeKey: 'same',
      url: 'https://api.anthropic.com/x',
    }
    const [first, second] = await Promise.all([
      anthropic.fetch(opts),
      anthropic.fetch(opts),
    ])
    expect(fetchStub.callCount()).toBe(1)
    expect(first.kind).toBe('response')
    expect(second.kind).toBe('response')
  })
})

describe('createAnthropicClient — proactive rate cap', () => {
  test('refuses the call past the per-minute cap without an upstream call', async () => {
    const fetchStub = stubFetch()
    const anthropic = clientWith({ rateLimitPerMin: 2, usageCacheTtlMs: 0 })
    // Distinct dedupeKeys so single-flight does not merge them; same credential
    // so they draw from one bucket (capacity 2).
    const results = []
    for (const index of [1, 2, 3]) {
      results.push(
        await anthropic.fetch({
          credentialKey: 'cred-b',
          dedupeKey: `call-${index}`,
          url: 'https://api.anthropic.com/x',
        }),
      )
    }
    expect(results[0]?.kind).toBe('response')
    expect(results[1]?.kind).toBe('response')
    expect(results[2]?.kind).toBe('rate_limited')
    // The capped call never reached the network.
    expect(fetchStub.callCount()).toBe(2)
  })
})

describe('createAnthropicClient — 429 cooldown', () => {
  test('a 429 arms a cooldown that short-circuits subsequent calls', async () => {
    const fetchStub = stubFetch({ status: 429, headers: { 'retry-after': '60' } })
    const anthropic = clientWith({ rateLimitPerMin: 100, usageCacheTtlMs: 0 })

    const first = await anthropic.fetch({
      credentialKey: 'cred-c',
      dedupeKey: 'a',
      url: 'https://api.anthropic.com/x',
    })
    expect(first.kind).toBe('rate_limited')
    expect(fetchStub.callCount()).toBe(1)

    // A second call on the same credential during the cooldown must not hit the
    // network — the seam returns rate_limited from the armed cooldown.
    const second = await anthropic.fetch({
      credentialKey: 'cred-c',
      dedupeKey: 'b',
      url: 'https://api.anthropic.com/x',
    })
    expect(second.kind).toBe('rate_limited')
    expect(fetchStub.callCount()).toBe(1)
  })
})

describe('createAnthropicClient — transport error', () => {
  test('a thrown fetch surfaces as kind error', async () => {
    globalThis.fetch = (async () => {
      throw new Error('network down')
    }) as unknown as typeof fetch
    const anthropic = clientWith({ rateLimitPerMin: 100, usageCacheTtlMs: 0 })
    const result = await anthropic.fetch({
      credentialKey: 'cred-d',
      dedupeKey: 'a',
      url: 'https://api.anthropic.com/x',
    })
    expect(result.kind).toBe('error')
  })
})
