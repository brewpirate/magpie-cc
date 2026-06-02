import { type ClassValue, clsx } from 'clsx'
// Aliased on import: tailwind-merge exports this as `twMerge`, but the
// abbreviation breaks the-posture's no-abbreviations rule, so it is bound to a
// full descriptive name at the seam (the only site that touches the library).
import { twMerge as mergeTailwindClasses } from 'tailwind-merge'

/**
 * Compose Tailwind classnames with conflict resolution. `clsx` handles
 * conditional / array inputs; `mergeTailwindClasses` (tailwind-merge) then
 * de-duplicates conflicting utility-class collisions (e.g., `px-2` + `px-4` →
 * `px-4`). Used by every UI primitive that accepts a `className` prop so
 * caller-provided classes always win over the primitive's defaults.
 */
export function mergeClassNames(...inputs: ClassValue[]): string {
  return mergeTailwindClasses(clsx(inputs))
}
