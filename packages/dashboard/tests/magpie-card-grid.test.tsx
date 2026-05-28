import { afterEach, describe, expect, test } from 'bun:test'
import { cleanup, render } from '@testing-library/react'
import { MagpieCard } from '../src/components/magpie/MagpieCard'
import {
  MagpieCardGrid,
  type MagpieCardManifestEntry,
} from '../src/components/magpie/MagpieCardGrid'

afterEach((): void => {
  cleanup()
})

describe('MagpieCardGrid', () => {
  test('renders MagpieCard children unchanged when no manifest supplied', () => {
    const { container } = render(
      <MagpieCardGrid>
        <MagpieCard id="a" title="A">
          <div>body-a</div>
        </MagpieCard>
        <MagpieCard id="b" title="B" defaultColSpan={2}>
          <div>body-b</div>
        </MagpieCard>
      </MagpieCardGrid>,
    )
    expect(container.querySelector('#card-a')).toBeTruthy()
    expect(container.querySelector('#card-b')).toBeTruthy()
    // B keeps its declared 2-col span.
    const wrapperB = container.querySelector('[data-magpie-card-id="b"]')
    expect(wrapperB?.className.includes('md:col-span-2')).toBe(true)
  })

  test('manifest colSpan override replaces card default', () => {
    const manifest: readonly MagpieCardManifestEntry[] = [
      { id: 'a', colSpan: 4 },
    ]
    const { container } = render(
      <MagpieCardGrid manifest={manifest}>
        <MagpieCard id="a" title="A" defaultColSpan={1}>
          <div>body</div>
        </MagpieCard>
      </MagpieCardGrid>,
    )
    const wrapper = container.querySelector('[data-magpie-card-id="a"]')
    expect(wrapper?.className.includes('md:col-span-4')).toBe(true)
    expect(wrapper?.className.includes('md:col-span-1')).toBe(false)
  })

  test('manifest rowSpan override replaces card default', () => {
    const manifest: readonly MagpieCardManifestEntry[] = [
      { id: 'tall', rowSpan: 3 },
    ]
    const { container } = render(
      <MagpieCardGrid manifest={manifest}>
        <MagpieCard id="tall" title="Tall">
          <div>body</div>
        </MagpieCard>
      </MagpieCardGrid>,
    )
    const wrapper = container.querySelector('[data-magpie-card-id="tall"]')
    expect(wrapper?.className.includes('row-span-3')).toBe(true)
    expect(wrapper?.className.includes('row-span-1')).toBe(false)
  })

  test('manifest partial-override leaves untouched spans intact', () => {
    // Manifest only sets colSpan; rowSpan stays the card's default.
    const manifest: readonly MagpieCardManifestEntry[] = [
      { id: 'partial', colSpan: 2 },
    ]
    const { container } = render(
      <MagpieCardGrid manifest={manifest}>
        <MagpieCard
          id="partial"
          title="Partial"
          defaultColSpan={1}
          defaultRowSpan={2}
        >
          <div>body</div>
        </MagpieCard>
      </MagpieCardGrid>,
    )
    const wrapper = container.querySelector('[data-magpie-card-id="partial"]')
    expect(wrapper?.className.includes('md:col-span-2')).toBe(true)
    // rowSpan stays the declared 2 — manifest didn't touch it.
    expect(wrapper?.className.includes('row-span-2')).toBe(true)
  })

  test('manifest hidden:true omits the card from output', () => {
    const manifest: readonly MagpieCardManifestEntry[] = [
      { id: 'gone', hidden: true },
    ]
    const { container } = render(
      <MagpieCardGrid manifest={manifest}>
        <MagpieCard id="visible" title="Visible">
          <div>body-visible</div>
        </MagpieCard>
        <MagpieCard id="gone" title="Gone">
          <div>body-gone</div>
        </MagpieCard>
      </MagpieCardGrid>,
    )
    expect(container.querySelector('#card-visible')).toBeTruthy()
    expect(container.querySelector('#card-gone')).toBeNull()
  })

  test('manifest entries for unknown ids are silently ignored', () => {
    const manifest: readonly MagpieCardManifestEntry[] = [
      { id: 'does-not-exist', colSpan: 4 },
    ]
    const { container } = render(
      <MagpieCardGrid manifest={manifest}>
        <MagpieCard id="present" title="Present">
          <div>body</div>
        </MagpieCard>
      </MagpieCardGrid>,
    )
    // No throw; present card renders normally with its default span.
    const wrapper = container.querySelector('[data-magpie-card-id="present"]')
    expect(wrapper?.className.includes('md:col-span-1')).toBe(true)
  })

  test('non-MagpieCard children pass through unchanged', () => {
    const { container } = render(
      <MagpieCardGrid>
        <MagpieCard id="real-card" title="Real">
          <div>body</div>
        </MagpieCard>
        <div data-testid="non-card">arbitrary markup</div>
      </MagpieCardGrid>,
    )
    expect(container.querySelector('[data-testid="non-card"]')).toBeTruthy()
    expect(container.querySelector('#card-real-card')).toBeTruthy()
  })

  test('outer wrapper carries data-magpie-card-grid attribute', () => {
    const { container } = render(
      <MagpieCardGrid>
        <MagpieCard id="a" title="A">
          <div>body</div>
        </MagpieCard>
      </MagpieCardGrid>,
    )
    expect(container.querySelector('[data-magpie-card-grid]')).toBeTruthy()
  })
})
