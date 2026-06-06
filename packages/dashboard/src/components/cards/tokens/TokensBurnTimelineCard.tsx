import type React from 'react'
import type { MagpieCardGridForwardedProps } from '@/components/magpie/MagpieCard'
import { TokensTimeline } from '@/components/cards/tokens/TokensTimeline'
import { useTokensQuery } from '@/components/panels/tokens/useTokensQuery'

/**
 * Card-library wrapper around {@link TokensTimeline} for the `/tokens` route.
 *
 * `TokensTimeline` takes a rich custom-window `TokensQuery` (a named range OR a
 * from/to span). The Main page's {@link TokensTimelineCard} adapter feeds it the
 * simple `{ range }` form from page context; this Tokens-page adapter feeds it
 * the **full** Tokens query — custom window, cwd, and account facet — built by
 * {@link useTokensQuery} from the same page context. Two adapters rather than
 * one because the two pages publish different context shapes (the Main page has
 * no custom-window / cwd / account inputs), and `TokensTimeline` itself stays
 * untouched, serving both.
 *
 * Registered in the card registry under `tokens-burn-timeline` (distinct from
 * the Main page's `tokens-timeline`, which holds the range-only adapter).
 */
export function TokensBurnTimelineCard(
  props: { id: string } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, ...gridProps } = props
  const tokensQuery = useTokensQuery()
  return <TokensTimeline id={id} query={tokensQuery} {...gridProps} />
}
