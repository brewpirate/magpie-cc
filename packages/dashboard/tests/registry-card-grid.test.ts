import { describe, expect, test } from 'bun:test'
import type { MagpieCardManifestEntry } from '../src/components/magpie/MagpieCardGrid'
import { buildRegistryCardChildren } from '../src/components/magpie/RegistryCardGrid'

// `buildRegistryCardChildren` is a PURE function: it creates React elements
// (via createElement) but never renders them, so no DOM / render harness is
// needed — the card components' hooks never run. We assert on the returned
// elements' `id` prop, `key`, count, and order. The wrapper's deeper invariant
// (effectiveManifest === manifest) is guaranteed by the grid contract and not
// re-proven here.
//
// NOTE: importing this module transitively pulls in the full CARD_REGISTRY card
// tree (→ useQueries), so it relies on the GLOBAL `@tanstack/react-query`
// mock.module declared in `use-query-factory.test.ts` being present in the
// suite. It is (this is the same dependency `card-registry.test.ts` has).

describe('buildRegistryCardChildren', () => {
  test('builds one element per manifest entry, in manifest order', () => {
    const manifest: MagpieCardManifestEntry[] = [
      { id: 'cache-efficiency' },
      { id: 'productivity' },
      { id: 'tokens-timeline' },
    ]
    const children = buildRegistryCardChildren(manifest)
    expect(children).toHaveLength(3)
    expect(children.map((element) => element.props.id)).toEqual([
      'cache-efficiency',
      'productivity',
      'tokens-timeline',
    ])
  })

  test('keys each element by its card id (stable React identity)', () => {
    const manifest: MagpieCardManifestEntry[] = [
      { id: 'cache-efficiency' },
      { id: 'productivity' },
    ]
    const children = buildRegistryCardChildren(manifest)
    expect(children.map((element) => element.key)).toEqual([
      'cache-efficiency',
      'productivity',
    ])
  })

  test('skips manifest entries whose id is not a registry key', () => {
    const manifest: MagpieCardManifestEntry[] = [
      { id: 'cache-efficiency' },
      { id: 'not-a-real-card' },
      { id: 'productivity' },
    ]
    const children = buildRegistryCardChildren(manifest)
    // The unknown id is dropped; the two real cards survive in order.
    expect(children.map((element) => element.props.id)).toEqual([
      'cache-efficiency',
      'productivity',
    ])
  })

  test('returns an empty array for an empty manifest', () => {
    expect(buildRegistryCardChildren([])).toEqual([])
  })
})
