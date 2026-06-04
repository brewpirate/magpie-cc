import type React from 'react'
import { mergeClassNames } from '@/components/ui/utils'
import { ratioTone } from '@/lib/tone'

/**
 * Right-aligned headline success-rate block: a large, tone-coded percentage
 * (rounded to a whole number, with a muted `%` glyph) over a small muted
 * caption. Rendered in the actions slot of the outcome cards' chrome so the
 * operator's eye lands on the rate first.
 *
 * Extracted because SessionOutcomesCard and ProjectTimeline inlined a
 * byte-for-byte copy of the percent block: the big tone-coded number (toned by
 * {@link ratioTone}) with the muted percent glyph. That rendering is shared
 * knowledge — if the success-rate headline restyles (a new tone ladder, a
 * different glyph), it must restyle on every outcome surface at once. The
 * caption text legitimately differs between call sites (one shows
 * "ok / total", another shows "success rate"), so it is injected via
 * {@link SuccessRatePercentProps.caption} rather than baked in.
 */
export interface SuccessRatePercentProps {
  /** Success ratio in the 0–1 range; rendered as a whole-number percentage. */
  successRate: number
  /** Small muted caption below the percent (e.g. "12 ok / 40" or "success rate"). */
  caption: React.ReactNode
}

/**
 * See {@link SuccessRatePercentProps}. Renders the shared tone-coded
 * success-rate headline used in the outcome cards' actions slot.
 */
export function SuccessRatePercent({
  successRate,
  caption,
}: SuccessRatePercentProps): React.ReactElement {
  return (
    <div className="text-right">
      <p
        className={mergeClassNames(
          'font-bold font-mono text-3xl tabular-nums leading-none',
          ratioTone(successRate),
        )}
      >
        {Math.round(successRate * 100)}
        <span className="text-muted-foreground text-xl">%</span>
      </p>
      <p className="mt-0.5 font-mono text-muted-foreground text-xs">
        {caption}
      </p>
    </div>
  )
}
