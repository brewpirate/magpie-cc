import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

/**
 * Compose Tailwind classnames with conflict resolution. `clsx` handles
 * conditional / array inputs; `twMerge` then de-duplicates conflicting
 * utility-class collisions (e.g., `px-2` + `px-4` → `px-4`). Used by
 * every UI primitive that accepts a `className` prop so caller-provided
 * classes always win over the primitive's defaults.
 */
export function mergeClassNames(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs))
}
