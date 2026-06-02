import { afterEach, describe, expect, mock, test } from 'bun:test'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MagpieCard } from '../src/components/magpie/MagpieCard'
import {
  computeStretchedColSpans,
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
    // No throw; present card renders normally with its default span
    // (3-col quarter-width default on the 12-column grid — #338).
    const wrapper = container.querySelector('[data-magpie-card-id="present"]')
    expect(wrapper?.className.includes('md:col-span-3')).toBe(true)
  })

  test('non-MagpieCard children are dropped (grid contract is card-only)', () => {
    // Grid's contract is "MagpieCard children only" so the manifest
    // can address every child unambiguously by id. Non-MagpieCard
    // children are silently dropped; calling code that needs mixed
    // content should put non-card markup outside the grid.
    const { container } = render(
      <MagpieCardGrid>
        <MagpieCard id="real-card" title="Real">
          <div>body</div>
        </MagpieCard>
        <div data-testid="non-card">arbitrary markup</div>
      </MagpieCardGrid>,
    )
    expect(container.querySelector('[data-testid="non-card"]')).toBeNull()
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

  // Chrome wiring (collapse + hide + restore) — these tests cover
  // the PR-3 additions on top of the PR-2 base.

  test('manifest collapsed:true hides the card body but keeps the wrapper', () => {
    const manifest: readonly MagpieCardManifestEntry[] = [
      { id: 'card', collapsed: true },
    ]
    render(
      <MagpieCardGrid manifest={manifest} onManifestChange={(): void => {}}>
        <MagpieCard id="card" title="Title">
          <div data-testid="body">body content</div>
        </MagpieCard>
      </MagpieCardGrid>,
    )
    expect(screen.queryByTestId('body')).toBeNull()
    // The chevron is still rendered (header stays), so the operator
    // can re-expand. aria-expanded=false signals "collapsed".
    const chevron = screen.getByRole('button', { name: 'Expand card' })
    expect(chevron.getAttribute('aria-expanded')).toBe('false')
  })

  test('chevron click on a collapsed card emits a manifest with collapsed:false', () => {
    const onManifestChange = mock(
      (_next: readonly MagpieCardManifestEntry[]) => {},
    )
    const manifest: readonly MagpieCardManifestEntry[] = [
      { id: 'card', collapsed: true },
    ]
    render(
      <MagpieCardGrid manifest={manifest} onManifestChange={onManifestChange}>
        <MagpieCard id="card" title="Title">
          <div>body</div>
        </MagpieCard>
      </MagpieCardGrid>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Expand card' }))
    expect(onManifestChange).toHaveBeenCalledTimes(1)
    const nextManifest = onManifestChange.mock.calls[0]?.[0]
    expect(nextManifest).toEqual([{ id: 'card', collapsed: false }])
  })

  test('hide button click emits a manifest with hidden:true for that card', () => {
    const onManifestChange = mock(
      (_next: readonly MagpieCardManifestEntry[]) => {},
    )
    render(
      <MagpieCardGrid manifest={[]} onManifestChange={onManifestChange}>
        <MagpieCard id="x" title="X">
          <div>body</div>
        </MagpieCard>
      </MagpieCardGrid>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Hide card' }))
    expect(onManifestChange).toHaveBeenCalledTimes(1)
    expect(onManifestChange.mock.calls[0]?.[0]).toEqual([
      { id: 'x', hidden: true },
    ])
  })

  // Resize controls (#338 Phase 2) — edit-mode only, draggable sections
  // only. The card emits a +1/-1 intent; the grid clamps to
  // [minColSpan, 12] and sets `pinned: true` so stretch holds the width.

  test('resize "+" click emits a manifest with grown colSpan and pinned:true', () => {
    const onManifestChange = mock(
      (_next: readonly MagpieCardManifestEntry[]) => {},
    )
    const manifest: readonly MagpieCardManifestEntry[] = [
      { id: 'card', colSpan: 3, minColSpan: 3 },
    ]
    render(
      <MagpieCardGrid
        manifest={manifest}
        onManifestChange={onManifestChange}
        isEditMode={true}
      >
        <MagpieCard id="card" title="Title">
          <div>body</div>
        </MagpieCard>
      </MagpieCardGrid>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Make card wider' }))
    expect(onManifestChange).toHaveBeenCalledTimes(1)
    expect(onManifestChange.mock.calls[0]?.[0]).toEqual([
      { id: 'card', colSpan: 4, minColSpan: 3, pinned: true },
    ])
  })

  test('move menu emits onMoveCard(cardId, targetId) when a target is picked', () => {
    const onMoveCard = mock((_cardId: string, _targetId: string) => {})
    render(
      <MagpieCardGrid
        manifest={[{ id: 'card', colSpan: 3 }]}
        onManifestChange={(): void => {}}
        isEditMode={true}
        moveTargets={[
          { id: 'beta', label: 'Beta' },
          { id: 'gamma', label: 'Gamma' },
        ]}
        onMoveCard={onMoveCard}
      >
        <MagpieCard id="card" title="Title">
          <div>body</div>
        </MagpieCard>
      </MagpieCardGrid>,
    )
    // Open the move menu, then choose the "Gamma" destination.
    fireEvent.click(
      screen.getByRole('button', { name: 'Move card to another section' }),
    )
    fireEvent.click(screen.getByRole('menuitem', { name: 'Gamma' }))
    expect(onMoveCard).toHaveBeenCalledTimes(1)
    expect(onMoveCard.mock.calls[0]).toEqual(['card', 'gamma'])
  })

  test('move control is absent without moveTargets (the 8 other routes are unaffected)', () => {
    render(
      <MagpieCardGrid
        manifest={[{ id: 'card', colSpan: 3 }]}
        onManifestChange={(): void => {}}
        isEditMode={true}
      >
        <MagpieCard id="card" title="Title">
          <div>body</div>
        </MagpieCard>
      </MagpieCardGrid>,
    )
    expect(
      screen.queryByRole('button', { name: 'Move card to another section' }),
    ).toBeNull()
  })

  test('resize "-" is disabled at the minColSpan floor', () => {
    const manifest: readonly MagpieCardManifestEntry[] = [
      { id: 'card', colSpan: 3, minColSpan: 3 },
    ]
    render(
      <MagpieCardGrid
        manifest={manifest}
        onManifestChange={(): void => {}}
        isEditMode={true}
      >
        <MagpieCard id="card" title="Title">
          <div>body</div>
        </MagpieCard>
      </MagpieCardGrid>,
    )
    const shrink = screen.getByRole('button', {
      name: 'Make card narrower',
    }) as HTMLButtonElement
    expect(shrink.disabled).toBe(true)
  })

  // Regression (#353 review): under stretch, a tile at its floor must still
  // disable "-". Three weight-3 tiles (floor 3) in a row stretch 3+3+3 → 4+4+4,
  // so each RENDERS at 4 — but the stored weight is still 3 = floor. If
  // `canShrink` were computed from the stretched display span (4 > 3) the "-"
  // would render enabled, yet handleResize clamps the stored 3 back to 3 and
  // no-ops: an enabled button that does nothing. It must stay disabled.
  test('resize "-" stays disabled at the floor even when the tile is stretched wider', () => {
    const manifest: readonly MagpieCardManifestEntry[] = [
      { id: 'a', colSpan: 3, minColSpan: 3 },
      { id: 'b', colSpan: 3, minColSpan: 3 },
      { id: 'c', colSpan: 3, minColSpan: 3 },
    ]
    render(
      <MagpieCardGrid
        manifest={manifest}
        onManifestChange={(): void => {}}
        isEditMode={true}
        stretch={true}
      >
        <MagpieCard id="a" title="A">
          <div>body-a</div>
        </MagpieCard>
        <MagpieCard id="b" title="B">
          <div>body-b</div>
        </MagpieCard>
        <MagpieCard id="c" title="C">
          <div>body-c</div>
        </MagpieCard>
      </MagpieCardGrid>,
    )
    // The first tile renders stretched to 4 columns…
    const wrapperA = document.querySelector('[data-magpie-card-id="a"]')
    expect(wrapperA?.className.includes('md:col-span-4')).toBe(true)
    // …but its "-" is still disabled because the stored weight (3) is the floor.
    const shrinkButtons = screen.getAllByRole('button', {
      name: 'Make card narrower',
    }) as HTMLButtonElement[]
    expect(shrinkButtons[0]?.disabled).toBe(true)
  })

  test('resize "+" is disabled at the 12-column ceiling', () => {
    const manifest: readonly MagpieCardManifestEntry[] = [
      { id: 'card', colSpan: 12, minColSpan: 6 },
    ]
    render(
      <MagpieCardGrid
        manifest={manifest}
        onManifestChange={(): void => {}}
        isEditMode={true}
      >
        <MagpieCard id="card" title="Title">
          <div>body</div>
        </MagpieCard>
      </MagpieCardGrid>,
    )
    const grow = screen.getByRole('button', {
      name: 'Make card wider',
    }) as HTMLButtonElement
    expect(grow.disabled).toBe(true)
  })

  // Height resize (#371) — symmetric with width but on the row axis. The card
  // emits a +1/-1 row intent; the grid clamps to [minRowSpan, 4]. Unlike width
  // there is NO `pinned` (rows don't participate in proportional stretch), so
  // the emitted entry carries only the new rowSpan.

  test('height "+" click emits a manifest with grown rowSpan and no pinned flag', () => {
    const onManifestChange = mock(
      (_next: readonly MagpieCardManifestEntry[]) => {},
    )
    const manifest: readonly MagpieCardManifestEntry[] = [
      { id: 'card', colSpan: 6, rowSpan: 1 },
    ]
    render(
      <MagpieCardGrid
        manifest={manifest}
        onManifestChange={onManifestChange}
        isEditMode={true}
      >
        <MagpieCard id="card" title="Title">
          <div>body</div>
        </MagpieCard>
      </MagpieCardGrid>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Make card taller' }))
    expect(onManifestChange).toHaveBeenCalledTimes(1)
    expect(onManifestChange.mock.calls[0]?.[0]).toEqual([
      { id: 'card', colSpan: 6, rowSpan: 2 },
    ])
  })

  test('height "-" is disabled at the minRowSpan floor', () => {
    const manifest: readonly MagpieCardManifestEntry[] = [
      { id: 'card', colSpan: 6, rowSpan: 2, minRowSpan: 2 },
    ]
    render(
      <MagpieCardGrid
        manifest={manifest}
        onManifestChange={(): void => {}}
        isEditMode={true}
      >
        <MagpieCard id="card" title="Title">
          <div>body</div>
        </MagpieCard>
      </MagpieCardGrid>,
    )
    const shorter = screen.getByRole('button', {
      name: 'Make card shorter',
    }) as HTMLButtonElement
    expect(shorter.disabled).toBe(true)
  })

  test('height "+" is disabled at the 4-row ceiling', () => {
    const manifest: readonly MagpieCardManifestEntry[] = [
      { id: 'card', colSpan: 6, rowSpan: 4 },
    ]
    render(
      <MagpieCardGrid
        manifest={manifest}
        onManifestChange={(): void => {}}
        isEditMode={true}
      >
        <MagpieCard id="card" title="Title">
          <div>body</div>
        </MagpieCard>
      </MagpieCardGrid>,
    )
    const taller = screen.getByRole('button', {
      name: 'Make card taller',
    }) as HTMLButtonElement
    expect(taller.disabled).toBe(true)
  })

  test('height controls are NOT rendered for a non-draggable section', () => {
    // Same reasoning as width: explicit-placement sections (Live) must not be
    // freely resized — a taller rowStart-pinned card overlaps its neighbours.
    const manifest: readonly MagpieCardManifestEntry[] = [
      { id: 'card', colSpan: 3, rowSpan: 1, rowStart: 1 },
    ]
    render(
      <MagpieCardGrid
        manifest={manifest}
        onManifestChange={(): void => {}}
        isEditMode={true}
        draggable={false}
      >
        <MagpieCard id="card" title="Title">
          <div>body</div>
        </MagpieCard>
      </MagpieCardGrid>,
    )
    expect(
      screen.queryByRole('button', { name: 'Make card taller' }),
    ).toBeNull()
  })

  test('resize controls are NOT rendered outside edit mode', () => {
    const manifest: readonly MagpieCardManifestEntry[] = [
      { id: 'card', colSpan: 3, minColSpan: 3 },
    ]
    render(
      <MagpieCardGrid manifest={manifest} onManifestChange={(): void => {}}>
        <MagpieCard id="card" title="Title">
          <div>body</div>
        </MagpieCard>
      </MagpieCardGrid>,
    )
    expect(
      screen.queryByRole('button', { name: 'Make card wider' }),
    ).toBeNull()
  })

  test('resize controls are NOT rendered for a non-draggable section', () => {
    // Live-style explicit-placement sections (draggable={false}) must
    // not be freely resized — growing a colStart-pinned card overlaps
    // its neighbours.
    const manifest: readonly MagpieCardManifestEntry[] = [
      { id: 'card', colSpan: 3, minColSpan: 3, colStart: 1 },
    ]
    render(
      <MagpieCardGrid
        manifest={manifest}
        onManifestChange={(): void => {}}
        isEditMode={true}
        draggable={false}
      >
        <MagpieCard id="card" title="Title">
          <div>body</div>
        </MagpieCard>
      </MagpieCardGrid>,
    )
    expect(
      screen.queryByRole('button', { name: 'Make card wider' }),
    ).toBeNull()
  })

  // Height resize controls (#371) — the vertical counterpart to width
  // resize. Edit-mode only, draggable sections only. The card emits a
  // +1/-1 row intent; the grid clamps to [minRowSpan, 4] and writes
  // `rowSpan`. Unlike width there is NO `pinned` flag (row-stretch acts
  // on colSpan only), so the emitted entry carries only the new rowSpan.

  test('row resize "+" click emits a manifest with grown rowSpan (no pinned)', () => {
    const onManifestChange = mock(
      (_next: readonly MagpieCardManifestEntry[]) => {},
    )
    const manifest: readonly MagpieCardManifestEntry[] = [
      { id: 'card', rowSpan: 1, minRowSpan: 1 },
    ]
    render(
      <MagpieCardGrid
        manifest={manifest}
        onManifestChange={onManifestChange}
        isEditMode={true}
      >
        <MagpieCard id="card" title="Title">
          <div>body</div>
        </MagpieCard>
      </MagpieCardGrid>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Make card taller' }))
    expect(onManifestChange).toHaveBeenCalledTimes(1)
    expect(onManifestChange.mock.calls[0]?.[0]).toEqual([
      { id: 'card', rowSpan: 2, minRowSpan: 1 },
    ])
  })

  test('row resize "-" click emits a manifest with shrunk rowSpan', () => {
    const onManifestChange = mock(
      (_next: readonly MagpieCardManifestEntry[]) => {},
    )
    const manifest: readonly MagpieCardManifestEntry[] = [
      { id: 'card', rowSpan: 3, minRowSpan: 1 },
    ]
    render(
      <MagpieCardGrid
        manifest={manifest}
        onManifestChange={onManifestChange}
        isEditMode={true}
      >
        <MagpieCard id="card" title="Title">
          <div>body</div>
        </MagpieCard>
      </MagpieCardGrid>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Make card shorter' }))
    expect(onManifestChange).toHaveBeenCalledTimes(1)
    expect(onManifestChange.mock.calls[0]?.[0]).toEqual([
      { id: 'card', rowSpan: 2, minRowSpan: 1 },
    ])
  })

  test('row resize "-" is disabled at the minRowSpan floor', () => {
    const manifest: readonly MagpieCardManifestEntry[] = [
      { id: 'card', rowSpan: 2, minRowSpan: 2 },
    ]
    render(
      <MagpieCardGrid
        manifest={manifest}
        onManifestChange={(): void => {}}
        isEditMode={true}
      >
        <MagpieCard id="card" title="Title">
          <div>body</div>
        </MagpieCard>
      </MagpieCardGrid>,
    )
    const shorter = screen.getByRole('button', {
      name: 'Make card shorter',
    }) as HTMLButtonElement
    expect(shorter.disabled).toBe(true)
  })

  test('row resize "+" is disabled at the 4-row ceiling', () => {
    const manifest: readonly MagpieCardManifestEntry[] = [
      { id: 'card', rowSpan: 4, minRowSpan: 1 },
    ]
    render(
      <MagpieCardGrid
        manifest={manifest}
        onManifestChange={(): void => {}}
        isEditMode={true}
      >
        <MagpieCard id="card" title="Title">
          <div>body</div>
        </MagpieCard>
      </MagpieCardGrid>,
    )
    const taller = screen.getByRole('button', {
      name: 'Make card taller',
    }) as HTMLButtonElement
    expect(taller.disabled).toBe(true)
  })

  test('row resize "+" at the ceiling does not emit (clamp no-ops)', () => {
    const onManifestChange = mock(
      (_next: readonly MagpieCardManifestEntry[]) => {},
    )
    const manifest: readonly MagpieCardManifestEntry[] = [
      { id: 'card', rowSpan: 4, minRowSpan: 1 },
    ]
    render(
      <MagpieCardGrid
        manifest={manifest}
        onManifestChange={onManifestChange}
        isEditMode={true}
      >
        <MagpieCard id="card" title="Title">
          <div>body</div>
        </MagpieCard>
      </MagpieCardGrid>,
    )
    // The button is disabled, but fire the click anyway to assert the
    // clamp guard short-circuits even if a click somehow lands.
    fireEvent.click(screen.getByRole('button', { name: 'Make card taller' }))
    expect(onManifestChange).not.toHaveBeenCalled()
  })

  test('row resize controls are NOT rendered outside edit mode', () => {
    const manifest: readonly MagpieCardManifestEntry[] = [
      { id: 'card', rowSpan: 1, minRowSpan: 1 },
    ]
    render(
      <MagpieCardGrid manifest={manifest} onManifestChange={(): void => {}}>
        <MagpieCard id="card" title="Title">
          <div>body</div>
        </MagpieCard>
      </MagpieCardGrid>,
    )
    expect(
      screen.queryByRole('button', { name: 'Make card taller' }),
    ).toBeNull()
  })

  test('row resize controls are NOT rendered for a non-draggable section', () => {
    // Explicit-placement sections (draggable={false}, e.g. Live) must not be
    // freely resized — growing a row-pinned card overlaps its neighbours.
    const manifest: readonly MagpieCardManifestEntry[] = [
      { id: 'card', rowSpan: 1, minRowSpan: 1, rowStart: 1 },
    ]
    render(
      <MagpieCardGrid
        manifest={manifest}
        onManifestChange={(): void => {}}
        isEditMode={true}
        draggable={false}
      >
        <MagpieCard id="card" title="Title">
          <div>body</div>
        </MagpieCard>
      </MagpieCardGrid>,
    )
    expect(
      screen.queryByRole('button', { name: 'Make card taller' }),
    ).toBeNull()
  })

  test('a manifest rowSpan override drives the card height envelope', () => {
    // Closes the resize→render loop: handleResizeRow writes `rowSpan` to the
    // manifest, the grid injects it as the card's `defaultRowSpan` override,
    // and the card maps that to its per-rowSpan min-height class. A rowSpan=2
    // entry must render the 2-row (md:min-h-124) envelope, not the 1-row one.
    const { container } = render(
      <MagpieCardGrid
        manifest={[{ id: 'card', rowSpan: 2, minRowSpan: 1 }]}
        onManifestChange={(): void => {}}
        isEditMode={true}
      >
        <MagpieCard id="card" title="Title">
          <div>body</div>
        </MagpieCard>
      </MagpieCardGrid>,
    )
    const wrapper = container.querySelector('[data-magpie-card-id="card"]')
    expect(wrapper?.className.includes('md:min-h-124')).toBe(true)
    expect(wrapper?.className.includes('md:min-h-60')).toBe(false)
  })

  test('chrome controls are NOT rendered when onManifestChange is omitted', () => {
    // Without onManifestChange, the grid can't propagate mutations,
    // so the controls would be dishonest. The hide/expand buttons
    // should not appear.
    render(
      <MagpieCardGrid>
        <MagpieCard id="a" title="A">
          <div>body</div>
        </MagpieCard>
      </MagpieCardGrid>,
    )
    expect(screen.queryByRole('button', { name: 'Hide card' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Collapse card' })).toBeNull()
  })

  test('hidden-cards pill appears when any manifest entry has hidden:true', () => {
    const manifest: readonly MagpieCardManifestEntry[] = [
      { id: 'hidden-one', hidden: true },
    ]
    render(
      <MagpieCardGrid manifest={manifest} onManifestChange={(): void => {}}>
        <MagpieCard id="visible" title="Visible">
          <div>body</div>
        </MagpieCard>
        <MagpieCard id="hidden-one" title="Hidden">
          <div>body</div>
        </MagpieCard>
      </MagpieCardGrid>,
    )
    expect(screen.getByText('1 card hidden')).toBeTruthy()
  })

  test('hidden-cards pill omitted when nothing is hidden', () => {
    render(
      <MagpieCardGrid manifest={[]} onManifestChange={(): void => {}}>
        <MagpieCard id="a" title="A">
          <div>body</div>
        </MagpieCard>
      </MagpieCardGrid>,
    )
    expect(screen.queryByText(/cards? hidden/)).toBeNull()
  })

  test('restore button in pill emits a manifest with hidden:false for that card', () => {
    const onManifestChange = mock(
      (_next: readonly MagpieCardManifestEntry[]) => {},
    )
    const manifest: readonly MagpieCardManifestEntry[] = [
      { id: 'gone', hidden: true },
    ]
    render(
      <MagpieCardGrid manifest={manifest} onManifestChange={onManifestChange}>
        <MagpieCard id="gone" title="Gone">
          <div>body</div>
        </MagpieCard>
      </MagpieCardGrid>,
    )
    // Expand the pill first to reveal the restore button.
    fireEvent.click(screen.getByRole('button', { name: /1 card hidden/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }))
    expect(onManifestChange).toHaveBeenCalledTimes(1)
    expect(onManifestChange.mock.calls[0]?.[0]).toEqual([
      { id: 'gone', hidden: false },
    ])
  })

  // Drag-to-rearrange tests (Phase 4). Real drag-and-drop simulation
  // is heavy in happy-dom (would require synthesising dnd-kit
  // sensor events); we cover the visible contract here — drag
  // handles render when chrome is on, NOT when it's off — and rely
  // on visual smoke for the drag-end mutation, which is a thin
  // wrapper around `arrayMove` from `@dnd-kit/sortable`.

  test('drag handle renders for every visible card when chrome is on', () => {
    render(
      <MagpieCardGrid manifest={[]} onManifestChange={(): void => {}}>
        <MagpieCard id="alpha" title="Alpha">
          <div>body-a</div>
        </MagpieCard>
        <MagpieCard id="beta" title="Beta">
          <div>body-b</div>
        </MagpieCard>
      </MagpieCardGrid>,
    )
    // Both cards have a drag handle button identified by aria-label.
    const dragHandles = screen.getAllByRole('button', {
      name: 'Drag to reorder card',
    })
    expect(dragHandles.length).toBe(2)
  })

  test('drag handle NOT rendered when onManifestChange is omitted', () => {
    // Same rationale as the chevron + hide button: without a
    // callback to receive mutations, the handle would be dishonest
    // UX.
    render(
      <MagpieCardGrid>
        <MagpieCard id="lonely" title="Lonely">
          <div>body</div>
        </MagpieCard>
      </MagpieCardGrid>,
    )
    expect(
      screen.queryByRole('button', { name: 'Drag to reorder card' }),
    ).toBeNull()
  })

  test('cards render in manifest order, not JSX order', () => {
    // The grid renders cards in manifest order so drag-to-rearrange
    // can persist a new layout. Cards present in JSX but missing
    // from the manifest are synthesized at the end (covered by the
    // "missing manifest entry" earlier in this file). Here we
    // verify the inverse: manifest order beats JSX order when
    // manifest lists every card.
    const manifest: readonly MagpieCardManifestEntry[] = [
      { id: 'second-in-jsx' },
      { id: 'first-in-jsx' },
    ]
    const { container } = render(
      <MagpieCardGrid manifest={manifest} onManifestChange={(): void => {}}>
        <MagpieCard id="first-in-jsx" title="First-in-JSX">
          <div>body</div>
        </MagpieCard>
        <MagpieCard id="second-in-jsx" title="Second-in-JSX">
          <div>body</div>
        </MagpieCard>
      </MagpieCardGrid>,
    )
    const renderedCardIds = Array.from(
      container.querySelectorAll('[data-magpie-card-id]'),
    ).map((cardElement) => cardElement.getAttribute('data-magpie-card-id'))
    expect(renderedCardIds).toEqual(['second-in-jsx', 'first-in-jsx'])
  })
})

// Proportional row-stretch (#338 Phase 2). The seeded colSpan is a
// weight; pinned cards hold their width, unpinned cards share the row
// remainder. `3` is the implicit fallback span used by the grid.
describe('computeStretchedColSpans', () => {
  const FALLBACK_COLSPAN = 3 as const

  test('fills an under-filled row proportionally (3,3,3 -> 4,4,4)', () => {
    const entries: readonly MagpieCardManifestEntry[] = [
      { id: 'a', colSpan: 3 },
      { id: 'b', colSpan: 3 },
      { id: 'c', colSpan: 3 },
    ]
    const result = computeStretchedColSpans(entries, FALLBACK_COLSPAN)
    expect(result.get('a')).toBe(4)
    expect(result.get('b')).toBe(4)
    expect(result.get('c')).toBe(4)
  })

  test('leaves an already-full row unchanged (3,3,3,3)', () => {
    const entries: readonly MagpieCardManifestEntry[] = [
      { id: 'a', colSpan: 3 },
      { id: 'b', colSpan: 3 },
      { id: 'c', colSpan: 3 },
      { id: 'd', colSpan: 3 },
    ]
    const result = computeStretchedColSpans(entries, FALLBACK_COLSPAN)
    expect([...result.values()]).toEqual([3, 3, 3, 3])
  })

  test('a pinned card holds its width; unpinned cards share the remainder', () => {
    // longest pinned at 6 → the two unpinned 3-weight cards split the
    // remaining 6 columns, 3 each; the row still sums to 12.
    const entries: readonly MagpieCardManifestEntry[] = [
      { id: 'pinned', colSpan: 6, pinned: true },
      { id: 'x', colSpan: 3 },
      { id: 'y', colSpan: 3 },
    ]
    const result = computeStretchedColSpans(entries, FALLBACK_COLSPAN)
    expect(result.get('pinned')).toBe(6)
    expect(result.get('x')).toBe(3)
    expect(result.get('y')).toBe(3)
    const rowTotal =
      (result.get('pinned') ?? 0) +
      (result.get('x') ?? 0) +
      (result.get('y') ?? 0)
    expect(rowTotal).toBe(12)
  })

  test('rounding drift is absorbed so the row sums to exactly 12', () => {
    // Two unequal-weight unpinned cards (4 and 2) over a full 12-col row:
    // 4*12/6 = 8, 2*12/6 = 4 → 8+4 = 12, exact, no drift. Use a case that
    // does round: weights 5 and 2 with remainder 12 → 8.57→9 and 3.43→3
    // = 12 (one rounds up, one down). Assert the total regardless.
    const entries: readonly MagpieCardManifestEntry[] = [
      { id: 'big', colSpan: 5 },
      { id: 'small', colSpan: 2 },
    ]
    const result = computeStretchedColSpans(entries, FALLBACK_COLSPAN)
    const rowTotal = (result.get('big') ?? 0) + (result.get('small') ?? 0)
    expect(rowTotal).toBe(12)
    // The heavier card should be at least as wide as the lighter one.
    expect(result.get('big') ?? 0).toBeGreaterThanOrEqual(
      result.get('small') ?? 0,
    )
  })

  test('partitions into multiple rows and stretches each independently', () => {
    // Row 1: a(6) + b(3) = 9 (under-filled → fills). Row 2: c(12) full.
    const entries: readonly MagpieCardManifestEntry[] = [
      { id: 'a', colSpan: 6 },
      { id: 'b', colSpan: 3 },
      { id: 'c', colSpan: 12 },
    ]
    const result = computeStretchedColSpans(entries, FALLBACK_COLSPAN)
    // Row 1 sums to 12 after stretch.
    expect((result.get('a') ?? 0) + (result.get('b') ?? 0)).toBe(12)
    // Row 2 is a single full-width card, unchanged.
    expect(result.get('c')).toBe(12)
  })

  test('falls back to the supplied span when an entry declares none', () => {
    const entries: readonly MagpieCardManifestEntry[] = [
      { id: 'a' },
      { id: 'b' },
      { id: 'c' },
    ]
    const result = computeStretchedColSpans(entries, FALLBACK_COLSPAN)
    // Three fallback-3 cards in one row → 4,4,4.
    expect([...result.values()]).toEqual([4, 4, 4])
  })
})
