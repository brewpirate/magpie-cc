import { describe, expect, test } from 'bun:test'
import type { MagpieCardManifestEntry } from '../src/components/magpie/MagpieCardGrid'
import {
  type ManifestSection,
  moveCardBetweenSections,
  relocateManifestEntry,
  sectionMoveTargets,
} from '../src/lib/section-move'

/**
 * Builds a mutable {@link ManifestSection} backed by a plain variable, so a
 * test can drive {@link moveCardBetweenSections} (which calls `setManifest`)
 * and then read what each section ended up with — the multi-grid analogue of
 * the Main page's single-store moves.
 */
function makeSection(
  key: string,
  ids: string[],
): ManifestSection & { current: readonly MagpieCardManifestEntry[] } {
  const initial: readonly MagpieCardManifestEntry[] = ids.map((id) => ({ id }))
  const section = {
    key,
    label: key,
    manifest: initial,
    current: initial,
    setManifest(next: readonly MagpieCardManifestEntry[]): void {
      section.current = next
      section.manifest = next
    },
  }
  return section
}

describe('sectionMoveTargets', () => {
  test('returns every section except the source, as {id,label}', () => {
    const sections: ManifestSection[] = [
      { key: 'a', label: 'Alpha', manifest: [], setManifest: () => {} },
      { key: 'b', label: 'Beta', manifest: [], setManifest: () => {} },
      { key: 'c', label: 'Gamma', manifest: [], setManifest: () => {} },
    ]
    expect(sectionMoveTargets(sections, 'b')).toEqual([
      { id: 'a', label: 'Alpha' },
      { id: 'c', label: 'Gamma' },
    ])
  })

  test('is empty when there is only the source section', () => {
    const sections: ManifestSection[] = [
      { key: 'only', label: 'Only', manifest: [], setManifest: () => {} },
    ]
    expect(sectionMoveTargets(sections, 'only')).toEqual([])
  })
})

describe('relocateManifestEntry', () => {
  test('removes the card from source and appends it to target', () => {
    const result = relocateManifestEntry({
      source: [{ id: 'one' }, { id: 'two' }],
      target: [{ id: 'three' }],
      cardId: 'one',
    })
    expect(result.source).toEqual([{ id: 'two' }])
    expect(result.target).toEqual([{ id: 'three' }, { id: 'one' }])
  })

  test('preserves the moved entry’s full config (span / hidden overrides)', () => {
    const result = relocateManifestEntry({
      source: [{ id: 'wide', colSpan: 12, rowSpan: 2, hidden: true }],
      target: [],
      cardId: 'wide',
    })
    expect(result.target).toEqual([
      { id: 'wide', colSpan: 12, rowSpan: 2, hidden: true },
    ])
  })

  test('is a no-op when the card is not in the source', () => {
    const source = [{ id: 'one' }]
    const target = [{ id: 'two' }]
    const result = relocateManifestEntry({ source, target, cardId: 'absent' })
    expect(result.source).toBe(source)
    expect(result.target).toBe(target)
  })
})

describe('moveCardBetweenSections', () => {
  test('writes both source and target manifests through their setters', () => {
    const from = makeSection('status', ['git', 'struggle'])
    const to = makeSection('context', ['window'])
    moveCardBetweenSections({
      sections: [from, to],
      cardId: 'git',
      fromKey: 'status',
      toKey: 'context',
    })
    expect(from.current).toEqual([{ id: 'struggle' }])
    expect(to.current).toEqual([{ id: 'window' }, { id: 'git' }])
  })

  test('does nothing when source and target keys are equal', () => {
    const section = makeSection('status', ['git', 'struggle'])
    moveCardBetweenSections({
      sections: [section],
      cardId: 'git',
      fromKey: 'status',
      toKey: 'status',
    })
    expect(section.current).toEqual([{ id: 'git' }, { id: 'struggle' }])
  })

  test('does nothing when a section key is unknown', () => {
    const from = makeSection('status', ['git'])
    moveCardBetweenSections({
      sections: [from],
      cardId: 'git',
      fromKey: 'status',
      toKey: 'nonexistent',
    })
    expect(from.current).toEqual([{ id: 'git' }])
  })
})
