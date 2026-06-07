import { usePageContext } from '@/components/pages/PageContext'

/**
 * The page-level inputs every `/projects/$hash` card needs: the project's
 * content `hash` and the active `range`. Returned as plain strings because the
 * project cards (and the hooks they feed) take `range: string` — the project
 * range vocabulary includes `'all'`, which the unified `PageInputs.range` now
 * carries directly (it is a `RangePreset`), so this hook reads `range` from
 * context rather than a separate field.
 */
export interface ProjectCardScope {
  hash: string
  range: string
}

/**
 * Reads the active project `hash` + `range` from page context so a
 * project-detail card can drop its bespoke `hash` / `range` props and conform
 * to the uniform id-only registry `CardComponent` signature (#338 — the
 * `/projects/$hash` route conversion). Every project card calls this instead
 * of threading the two values down from the route by hand.
 *
 * `range` is read straight from the unified `PageInputs.range` (definite, with
 * a `'7d'` default when no provider supplied one) — the old separate
 * `projectRange` field and its `'7d'` fallback constant are gone now that the
 * one `range` field can express `'all'`. `hash` still floors to `''` for the
 * out-of-provider case (e.g. a stray render or a unit test).
 */
export function useProjectCardScope(): ProjectCardScope {
  const { projectHash, range } = usePageContext()
  return {
    hash: projectHash ?? '',
    range,
  }
}
