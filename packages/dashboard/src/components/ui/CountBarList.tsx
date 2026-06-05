import type React from 'react'

/**
 * Minimum bar width as a percentage, so a count of 1 against a large max still
 * renders a visible sliver rather than a zero-width bar.
 */
const MIN_BAR_WIDTH_PERCENT = 4

/** One row of a {@link CountBarList}: a labelled count with an optional prefix glyph and a colour for its bar. */
export interface CountBarRow {
  /** Stable React key for the row. */
  key: string
  /** Foreground label text shown left of the count. */
  label: React.ReactNode
  /** The count this row's bar is proportional to. */
  count: number
  /** Optional hover title for the whole row. */
  title?: string
  /** Optional small glyph/prefix rendered before the label (e.g. a source icon). */
  prefix?: React.ReactNode
  /**
   * Tailwind classes for the filled portion of the bar. Defaults to the
   * primary brand fill; callers that colour-code rows (e.g. per source) pass
   * their own.
   */
  barClassName?: string
}

/**
 * Ranked horizontal-bar count list: a summary line, then one row per entry
 * with a label, its count, and a bar whose width is proportional to the
 * largest count in the list. Shared by the per-session Tools and Skills cards,
 * which inlined a byte-for-byte copy of the bar mechanics (the
 * `Math.max(MIN, count/max*100)` width math and the muted-track-plus-fill
 * markup). Those mechanics are shared knowledge — a restyle of the bars must
 * land on both cards at once.
 *
 * The per-row content that legitimately differs (a source glyph, a per-source
 * bar colour, a hover title) is injected via {@link CountBarRow} fields rather
 * than baked in, so each card keeps its own row vocabulary while sharing the
 * geometry.
 *
 * @param rows - The ranked rows; the first row's count sets the bar scale
 * @param summary - The summary line rendered above the bars
 */
export function CountBarList({
  rows,
  summary,
}: {
  rows: readonly CountBarRow[]
  summary: React.ReactNode
}): React.ReactElement {
  // The largest count anchors every bar's width; an empty list yields 0,
  // which the per-row Math.max floor then handles without dividing by it.
  const maxCount = rows[0]?.count ?? 0
  return (
    <>
      {/* Summary is a descriptive line → SANS. The list stays font-mono so
          each row's count reads as data; only the row label is flipped to
          sans below (it's a named category, like the model-mix legend). */}
      <div className="font-sans text-muted-foreground text-xs">{summary}</div>
      <ul className="mt-3 space-y-2.5 font-mono text-xs">
        {rows.map((row) => {
          const widthPercent =
            maxCount > 0
              ? Math.max(MIN_BAR_WIDTH_PERCENT, (row.count / maxCount) * 100)
              : MIN_BAR_WIDTH_PERCENT
          return (
            <li key={row.key} title={row.title}>
              <div className="flex min-w-0 items-baseline gap-1.5">
                {row.prefix}
                <span className="min-w-0 flex-1 truncate font-sans text-foreground">
                  {row.label}
                </span>
                <span className="shrink-0 text-muted-foreground tabular-nums">
                  {row.count}
                </span>
              </div>
              <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className={`h-full rounded-full ${row.barClassName ?? 'bg-primary/70'}`}
                  style={{ width: `${widthPercent}%` }}
                  aria-hidden
                />
              </div>
            </li>
          )
        })}
      </ul>
    </>
  )
}
