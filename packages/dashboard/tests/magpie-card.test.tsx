import { afterEach, describe, expect, mock, test } from 'bun:test'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MagpieCard } from '../src/components/magpie/MagpieCard'

afterEach((): void => {
  cleanup()
})

describe('MagpieCard', () => {
  test('renders title and body children', () => {
    render(
      <MagpieCard id="basic" title="Basic Card">
        <div data-testid="body">body content</div>
      </MagpieCard>,
    )
    expect(screen.getByText('Basic Card')).toBeTruthy()
    expect(screen.getByTestId('body').textContent).toBe('body content')
  })

  test('renders subtitle when supplied', () => {
    render(
      <MagpieCard id="with-sub" title="Title" subtitle="some context">
        <div>body</div>
      </MagpieCard>,
    )
    expect(screen.getByText('some context')).toBeTruthy()
  })

  test('omits subtitle markup when subtitle is undefined', () => {
    render(
      <MagpieCard id="no-sub" title="Title">
        <div>body</div>
      </MagpieCard>,
    )
    // CardDescription renders as a <p>; with no subtitle, no <p>
    // emitted inside the title block. Assert there's no text node
    // matching the missing subtitle's placeholder.
    expect(screen.queryByText('some context')).toBeNull()
  })

  test('renders actions slot when supplied', () => {
    render(
      <MagpieCard
        id="with-actions"
        title="Title"
        actions={<button type="button">refresh</button>}
      >
        <div>body</div>
      </MagpieCard>,
    )
    expect(screen.getByRole('button', { name: 'refresh' })).toBeTruthy()
  })

  test('wrapper carries DOM id "card-<id>" for anchor links', () => {
    const { container } = render(
      <MagpieCard id="my-anchor" title="Title">
        <div>body</div>
      </MagpieCard>,
    )
    expect(container.querySelector('#card-my-anchor')).toBeTruthy()
  })

  test('wrapper carries data-magpie-card-id attribute matching the prop id', () => {
    const { container } = render(
      <MagpieCard id="grid-key" title="Title">
        <div>body</div>
      </MagpieCard>,
    )
    const wrapper = container.querySelector('[data-magpie-card-id]')
    expect(wrapper).toBeTruthy()
    expect(wrapper?.getAttribute('data-magpie-card-id')).toBe('grid-key')
  })

  test('applies md:col-span-N class for defaultColSpan', () => {
    const { container } = render(
      <MagpieCard id="span" title="Title" defaultColSpan={3}>
        <div>body</div>
      </MagpieCard>,
    )
    const wrapper = container.querySelector('[data-magpie-card-id]')
    expect(wrapper?.className.includes('md:col-span-3')).toBe(true)
  })

  test('applies row-span-N class for defaultRowSpan', () => {
    const { container } = render(
      <MagpieCard id="tall" title="Title" defaultRowSpan={2}>
        <div>body</div>
      </MagpieCard>,
    )
    const wrapper = container.querySelector('[data-magpie-card-id]')
    expect(wrapper?.className.includes('row-span-2')).toBe(true)
  })

  test('defaults to a quarter-width (3-col) × 240px (2 half-rows) footprint when spans omitted', () => {
    // #338: on the 12-column grid the implicit colSpan default is 3
    // (a quarter), preserving the pre-12-col "implicit = quarter-width"
    // behaviour. The row default is 2 — on the 120px half-row grid that's
    // 240px, the original "1 row tall" default height.
    const { container } = render(
      <MagpieCard id="default" title="Title">
        <div>body</div>
      </MagpieCard>,
    )
    const wrapper = container.querySelector('[data-magpie-card-id]')
    expect(wrapper?.className.includes('md:col-span-3')).toBe(true)
    expect(wrapper?.className.includes('row-span-2')).toBe(true)
  })

  // Chrome (collapse chevron + hide button) — only renders when the
  // corresponding callback is supplied; without callbacks the card
  // looks identical to the PR-2 base shape.

  test('chevron is omitted when onCollapsedChange is not supplied', () => {
    render(
      <MagpieCard id="no-chevron" title="Title">
        <div>body</div>
      </MagpieCard>,
    )
    expect(screen.queryByRole('button', { name: 'Collapse card' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Expand card' })).toBeNull()
  })

  test('chevron renders with aria-expanded=true when not collapsed', () => {
    render(
      <MagpieCard
        id="chev-expanded"
        title="Title"
        collapsed={false}
        onCollapsedChange={(): void => {}}
      >
        <div>body</div>
      </MagpieCard>,
    )
    const chevron = screen.getByRole('button', { name: 'Collapse card' })
    expect(chevron.getAttribute('aria-expanded')).toBe('true')
  })

  test('chevron renders with aria-expanded=false when collapsed', () => {
    render(
      <MagpieCard
        id="chev-collapsed"
        title="Title"
        collapsed={true}
        onCollapsedChange={(): void => {}}
      >
        <div>body</div>
      </MagpieCard>,
    )
    const chevron = screen.getByRole('button', { name: 'Expand card' })
    expect(chevron.getAttribute('aria-expanded')).toBe('false')
  })

  test('chevron click emits the toggled value to onCollapsedChange', () => {
    const onCollapsedChange = mock((_next: boolean) => {})
    render(
      <MagpieCard
        id="chev-click"
        title="Title"
        collapsed={false}
        onCollapsedChange={onCollapsedChange}
      >
        <div>body</div>
      </MagpieCard>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Collapse card' }))
    expect(onCollapsedChange).toHaveBeenCalledTimes(1)
    expect(onCollapsedChange).toHaveBeenCalledWith(true)
  })

  test('body is not rendered when collapsed=true', () => {
    render(
      <MagpieCard
        id="body-hidden"
        title="Title"
        collapsed={true}
        onCollapsedChange={(): void => {}}
      >
        <div data-testid="body">body content</div>
      </MagpieCard>,
    )
    expect(screen.queryByTestId('body')).toBeNull()
  })

  test('body renders when collapsed=false', () => {
    render(
      <MagpieCard
        id="body-shown"
        title="Title"
        collapsed={false}
        onCollapsedChange={(): void => {}}
      >
        <div data-testid="body">body content</div>
      </MagpieCard>,
    )
    expect(screen.getByTestId('body')).toBeTruthy()
  })

  test('hide button is omitted when onHide is not supplied', () => {
    render(
      <MagpieCard id="no-hide" title="Title">
        <div>body</div>
      </MagpieCard>,
    )
    expect(screen.queryByRole('button', { name: 'Hide card' })).toBeNull()
  })

  test('hide button click invokes onHide once', () => {
    const onHide = mock(() => {})
    render(
      <MagpieCard id="hideable" title="Title" onHide={onHide}>
        <div>body</div>
      </MagpieCard>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Hide card' }))
    expect(onHide).toHaveBeenCalledTimes(1)
  })

  // Edit mode (#338 Phase 2) — the chrome cluster pins visible
  // (opacity-100) instead of the at-rest opacity-0 hover-reveal, so the
  // drag/collapse/hide affordances are always reachable while editing.
  // The cluster only exists when at least one chrome callback is wired,
  // so these render with onHide to materialize it.

  test('edit mode pins the chrome cluster visible (opacity-100, not opacity-0)', () => {
    const { container } = render(
      <MagpieCard
        id="edit-on"
        title="Title"
        onHide={(): void => {}}
        isEditMode={true}
      >
        <div>body</div>
      </MagpieCard>,
    )
    const cluster = container.querySelector('.absolute.top-0.right-0')
    expect(cluster?.className.includes('opacity-100')).toBe(true)
    expect(cluster?.className.includes('opacity-0')).toBe(false)
  })

  test('read mode keeps the chrome cluster hover-revealed (opacity-0 at rest)', () => {
    const { container } = render(
      <MagpieCard id="edit-off" title="Title" onHide={(): void => {}}>
        <div>body</div>
      </MagpieCard>,
    )
    const cluster = container.querySelector('.absolute.top-0.right-0')
    expect(cluster?.className.includes('opacity-0')).toBe(true)
    // The hover/focus reveal classes are what bring it back in read mode.
    expect(cluster?.className.includes('group-hover:opacity-100')).toBe(true)
  })

  // Collapse-shrinks-card behaviour (the user-visible fix): the
  // wrapper carries a per-rowSpan min-height ONLY when expanded;
  // when collapsed, the constraint is dropped so the card visually
  // shrinks to its header height.

  test('expanded card wrapper carries md:min-h-30 for rowSpan=1', () => {
    const { container } = render(
      <MagpieCard id="exp-1" title="Title" defaultRowSpan={1}>
        <div>body</div>
      </MagpieCard>,
    )
    const wrapper = container.querySelector('[data-magpie-card-id]')
    // 120px half-row base: rowSpan 1 = 120px = min-h-30.
    expect(wrapper?.className.includes('md:min-h-30')).toBe(true)
  })

  test('expanded card wrapper carries md:min-h-64 for rowSpan=2', () => {
    const { container } = render(
      <MagpieCard id="exp-2" title="Title" defaultRowSpan={2}>
        <div>body</div>
      </MagpieCard>,
    )
    const wrapper = container.querySelector('[data-magpie-card-id]')
    // rowSpan 2 = 2×120 + 16 gap = 256px = min-h-64.
    expect(wrapper?.className.includes('md:min-h-64')).toBe(true)
  })

  test('collapsed card wrapper drops the min-height constraint', () => {
    const { container } = render(
      <MagpieCard
        id="collapsed-shrinks"
        title="Title"
        defaultRowSpan={2}
        collapsed={true}
        onCollapsedChange={(): void => {}}
      >
        <div>body</div>
      </MagpieCard>,
    )
    const wrapper = container.querySelector('[data-magpie-card-id]')
    // Neither the rowSpan=1 nor rowSpan=2 min-height should be
    // applied — the wrapper is allowed to shrink.
    expect(wrapper?.className.includes('md:min-h-30')).toBe(false)
    expect(wrapper?.className.includes('md:min-h-64')).toBe(false)
  })

  test('expanded Card inner element carries h-full so it fills the row track', () => {
    const { container } = render(
      <MagpieCard id="filler" title="Title">
        <div>body</div>
      </MagpieCard>,
    )
    // The visible Card primitive (the bordered box) is the child
    // with the `rounded-card` class. It should be h-full when
    // expanded so a row of cards with different content heights
    // stays visually aligned.
    const card = container.querySelector('.rounded-card')
    expect(card?.className.includes('h-full')).toBe(true)
  })

  test('collapsed Card inner element drops h-full so the box sizes to its header', () => {
    const { container } = render(
      <MagpieCard
        id="shrinker"
        title="Title"
        collapsed={true}
        onCollapsedChange={(): void => {}}
      >
        <div>body</div>
      </MagpieCard>,
    )
    const card = container.querySelector('.rounded-card')
    expect(card?.className.includes('h-full')).toBe(false)
  })
})
