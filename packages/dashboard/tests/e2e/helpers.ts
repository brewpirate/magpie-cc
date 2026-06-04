import type { Page } from '@playwright/test'

/**
 * Wires a `pageerror` listener and returns the mutable array it pushes
 * into. The "loads without JS errors" specs all open this exact way —
 * start collecting uncaught page errors, navigate, then assert the array
 * is empty at the end. Centralising the listener wiring keeps each spec
 * down to its own navigation + the final `expect(errors).toHaveLength(0)`,
 * and removes the copy-pasted two-line collector from every such test.
 *
 * Returns the array (not a snapshot) so the caller reads the same
 * reference after navigation: errors accumulate into it as the page runs.
 *
 * @param page - The Playwright page to attach the error listener to.
 * @returns The live array of uncaught page-error messages.
 */
export function collectPageErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('pageerror', (pageError) => errors.push(pageError.message))
  return errors
}
