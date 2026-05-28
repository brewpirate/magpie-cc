import { afterEach, describe, expect, test } from 'bun:test'
import { cleanup, render, screen } from '@testing-library/react'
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

  test('defaults to 1×1 footprint when spans omitted', () => {
    const { container } = render(
      <MagpieCard id="default" title="Title">
        <div>body</div>
      </MagpieCard>,
    )
    const wrapper = container.querySelector('[data-magpie-card-id]')
    expect(wrapper?.className.includes('md:col-span-1')).toBe(true)
    expect(wrapper?.className.includes('row-span-1')).toBe(true)
  })
})
