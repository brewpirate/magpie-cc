import type React from 'react'
import type { MagpieCardGridForwardedProps } from '@/components/magpie/MagpieCard'
import { usePageContext } from '@/components/pages/PageContext'
import { toStandardRange } from '@/lib/schemas'
import { TokensTimeline } from './TokensTimeline'

/**
 * Card-library wrapper around {@link TokensTimeline} for the Main page.
 *
 * `TokensTimeline` is shared with the `/tokens` route, where it takes a rich
 * custom-window `TokensQuery` (range OR a from/to span). It therefore can't
 * read the page range itself. This thin adapter gives it the **uniform
 * card-library signature** (`{ id } & MagpieCardGridForwardedProps`): it pulls
 * the active range from {@link usePageContext} and builds the simple
 * `{ range }` query form, leaving `TokensTimeline` untouched for `/tokens`.
 *
 * The page `range` is narrowed through {@link toStandardRange} because
 * `TokensQuery`'s range enum excludes `'all'`, while the unified
 * `PageInputs.range` allows it.
 *
 * Registered in the card registry under `tokens-timeline` (the registry holds
 * this adapter, not `TokensTimeline` directly).
 */
export function TokensTimelineCard(
  props: { id: string } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, ...gridProps } = props
  const { range } = usePageContext()
  return (
    <TokensTimeline
      id={id}
      query={{ range: toStandardRange(range) }}
      {...gridProps}
    />
  )
}
