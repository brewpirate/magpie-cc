import { usePageContext } from '@/components/pages/PageContext'

/**
 * Range a project card falls back to when it renders outside a project
 * `PageProvider`. There is no real call site for this — `/projects/$hash`
 * always publishes `projectRange` — so this is a safety floor for tests /
 * stray renders, not a live default. Mirrors the `?? ''` hash floor below.
 */
const PROJECT_CARD_FALLBACK_RANGE = '7d'

/**
 * The page-level inputs every `/projects/$hash` card needs: the project's
 * content `hash` and the active `range`. Returned as plain strings because
 * the project cards (and the hooks they feed) take `range: string` — the
 * project range vocabulary includes `'all'`, which is why the page publishes
 * it through {@link PageContextValue.projectRange} rather than the
 * `StandardRange`-typed `range`.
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
 */
export function useProjectCardScope(): ProjectCardScope {
  const { projectHash, projectRange } = usePageContext()
  return {
    hash: projectHash ?? '',
    range: projectRange ?? PROJECT_CARD_FALLBACK_RANGE,
  }
}
