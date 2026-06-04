import { expect, type Mock } from 'bun:test'
import type { RenderResult } from '@testing-library/react'
import { fireEvent, render, screen } from '@testing-library/react'
import { MagpieCard } from '../src/components/magpie/MagpieCard'
import {
  MagpieCardGrid,
  type MagpieCardManifestEntry,
} from '../src/components/magpie/MagpieCardGrid'

/**
 * The grid-level props a `MagpieCardGrid` test case varies between runs.
 * A subset of {@link import('../src/components/magpie/MagpieCardGrid').MagpieCardGridProps}
 * — only the fields the single-card test harness ever sets. `children`
 * is excluded on purpose: {@link renderSingleCardGrid} always renders one
 * fixed card, so callers never supply their own children here.
 */
interface RenderSingleCardGridOptions {
  /** Layout overrides keyed by card id. Defaults to an empty manifest. */
  manifest?: readonly MagpieCardManifestEntry[]
  /**
   * Mutation callback. A no-op default is supplied because nearly every
   * case needs the chrome controls visible (which require a callback)
   * but only the "emits a manifest" cases pass a spy to assert on.
   */
  onManifestChange?: (next: readonly MagpieCardManifestEntry[]) => void
  /** Layout-edit mode toggle. Defaults to `false` (read mode). */
  isEditMode?: boolean
  /** Drag-to-rearrange opt-out. Defaults to the grid's own `true`. */
  draggable?: boolean
  /** Proportional row-stretch toggle. Defaults to the grid's own `false`. */
  stretch?: boolean
}

// The single card every `renderSingleCardGrid` case mounts shares the same
// id and title. The grid's behaviour under test (resize clamps, chrome
// visibility, manifest emission) keys off the manifest entry and the grid
// props, not the card's own identity — so a fixed `card`/`Title` card keeps
// each test focused on the manifest/props it varies.
const SINGLE_CARD_ID = 'card'
const SINGLE_CARD_TITLE = 'Title'

/**
 * Renders a {@link MagpieCardGrid} wrapping exactly one `MagpieCard`
 * (`id="card"`, `title="Title"`). This is the repeated render harness
 * shared by the resize-clamp, chrome-visibility, and manifest-emission
 * cases in `magpie-card-grid.test.tsx`: each of those varies only the
 * grid-level props (manifest, edit mode, draggable, stretch) and then
 * asserts on the resulting DOM or the `onManifestChange` spy.
 *
 * `onManifestChange` defaults to a no-op so the chrome controls render;
 * cases that assert on emitted manifests pass their own spy.
 *
 * @param options - The grid-level props this case varies.
 * @returns The Testing Library render result (for `container` queries).
 */
export function renderSingleCardGrid(
  options: RenderSingleCardGridOptions = {},
): RenderResult {
  const {
    manifest = [],
    onManifestChange = (): void => {},
    isEditMode = false,
    draggable,
    stretch,
  } = options

  return render(
    <MagpieCardGrid
      manifest={manifest}
      onManifestChange={onManifestChange}
      isEditMode={isEditMode}
      draggable={draggable}
      stretch={stretch}
    >
      <MagpieCard id={SINGLE_CARD_ID} title={SINGLE_CARD_TITLE}>
        <div>body</div>
      </MagpieCard>
    </MagpieCardGrid>,
  )
}

/**
 * Asserts the single resize button with the given accessible name is
 * rendered in its disabled state. Shared by the floor/ceiling clamp
 * cases in `magpie-card-grid.test.tsx` (e.g. "- is disabled at the
 * minColSpan floor", "+ is disabled at the 12-column ceiling"), which
 * each render a grid at a clamp boundary and then assert the matching
 * grow/shrink button can't be pressed.
 *
 * @param accessibleName - The button's aria-label (e.g. "Make card wider").
 */
export function expectResizeButtonDisabled(accessibleName: string): void {
  const button = screen.getByRole('button', {
    name: accessibleName,
  }) as HTMLButtonElement
  expect(button.disabled).toBe(true)
}

/**
 * The `onManifestChange` spy shape the emit-and-assert cases pass in —
 * the bun `mock()` wrapping the grid's
 * {@link import('../src/components/magpie/MagpieCardGrid').MagpieCardGridProps.onManifestChange}
 * callback. Typed as the exact callback signature so `mock.calls[0][0]`
 * stays a `readonly MagpieCardManifestEntry[]`.
 */
type ManifestChangeSpy = Mock<
  (next: readonly MagpieCardManifestEntry[]) => void
>

/**
 * Clicks the single button with the given accessible name, then asserts
 * the grid emitted exactly one manifest equal to `expectedManifest`.
 * Shared by the resize/height "emits a manifest with …" cases in
 * `magpie-card-grid.test.tsx`, which each press a grow/shrink button and
 * check the one resulting `onManifestChange` payload.
 *
 * @param options.accessibleName - The button's aria-label to click.
 * @param options.onManifestChange - The spy passed to the rendered grid.
 * @param options.expectedManifest - The single manifest the emission must equal.
 */
export function clickButtonAndExpectSingleManifest(options: {
  accessibleName: string
  onManifestChange: ManifestChangeSpy
  expectedManifest: readonly MagpieCardManifestEntry[]
}): void {
  const { accessibleName, onManifestChange, expectedManifest } = options
  fireEvent.click(screen.getByRole('button', { name: accessibleName }))
  expect(onManifestChange).toHaveBeenCalledTimes(1)
  expect(onManifestChange.mock.calls[0]?.[0]).toEqual(expectedManifest)
}
