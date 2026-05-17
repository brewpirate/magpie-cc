import { z } from 'zod'
import { createStorageKey, type StorageKey } from './storage'

/**
 * Single source of truth for every `localStorage` key the dashboard owns.
 * Adding a new persisted preference? Declare it here, import the accessor
 * at the call site, and the value is automatically Zod-validated and
 * SSR/private-mode safe.
 *
 * Naming: prefer `cc:` (colon-namespaced) for new keys. The `cc-` prefix
 * exists for historical reasons on the terminal subsystem and is kept to
 * avoid invalidating users' existing preferences.
 */

/** Most recently viewed project hash on `/projects/$hash`. */
export const lastProjectHash = createStorageKey({
  key: 'cc:project:last-selected',
  schema: z.string(),
})

/** Whether the Project Memory card is expanded on `/projects/$hash`. */
export const projectMemoryOpen = createStorageKey({
  key: 'cc:project:memory-open',
  schema: z.boolean(),
})

/** Last selected time range, shared across `/`, `/projects`, `/tokens`, etc. */
export const lastRange = createStorageKey({
  key: 'cc:range:last-selected',
  schema: z.string(),
})

/** Dashboard light/dark mode. */
export const dashboardTheme = createStorageKey({
  key: 'cc-theme',
  schema: z.enum(['light', 'dark']),
})

/** Terminal colour-scheme name (e.g. `Dashboard`, `Dracula`). Validated against the live theme list at the call site. */
export const terminalColorTheme = createStorageKey({
  key: 'cc-terminal-theme',
  schema: z.string(),
})

/** Per-tab terminal session identifier; lets the WS server resume the same PTY on reload. */
export const terminalSessionId = createStorageKey({
  key: 'cc-terminal-sid',
  schema: z.string().min(1),
})

/**
 * Pre-generated Claude session UUID injected into `claude --session-id <uuid>`
 * by the terminal page's project picker. Persisted so the stats strip survives
 * page reloads while the PTY is still alive. Null when no tracked claude
 * session is associated with the current terminal.
 *
 * Single-tab legacy key; the multi-tab successor is {@link terminalTabs}.
 */
export const terminalClaudeSession = createStorageKey({
  key: 'cc-terminal-claude-session',
  schema: z.string().min(1),
})

/**
 * One terminal pane: a tab on the page, an isolated PTY on the server, and
 * (when launched) a Claude session linked by `--session-id`.
 */
export const TerminalTabSchema = z.object({
  /**
   * Stable tab identity. Independent of `sid` so resetting a tab's PTY (which
   * mints a new sid) doesn't shuffle the tab order or break focus tracking.
   */
  id: z.string(),
  /**
   * PTY session id sent to the terminal WS. Maps to a Bun.spawn-ed shell on
   * the server (`terminal_ws.ts: sessions: Map<sid, Session>`).
   */
  sid: z.string(),
  /**
   * Pre-generated UUID injected into `claude --session-id <uuid>` at launch.
   * `null` until the user picks a project (or types `claude` themselves).
   */
  claudeSessionId: z.string().nullable(),
  /** Selected project cwd; drives display label + remembered picker state. */
  cwd: z.string(),
})
export type TerminalTab = z.infer<typeof TerminalTabSchema>

/**
 * Open terminal tabs on the page. Replaces {@link terminalSessionId} +
 * {@link terminalClaudeSession} for the multi-tab UI; the legacy single-tab
 * keys remain for one-way migration on first load.
 */
export const terminalTabs = createStorageKey({
  key: 'cc-terminal-tabs',
  schema: z.array(TerminalTabSchema).min(1),
})

/** Tab id of the currently focused terminal pane. */
export const terminalActiveTabId = createStorageKey({
  key: 'cc-terminal-active-tab',
  schema: z.string().min(1),
})

/** TOTP session token returned by `/api/terminal/totp/verify`. */
export const totpSessionToken = createStorageKey({
  key: 'cc-totp-session-token',
  schema: z.string(),
})

/** Absolute expiry timestamp (ISO 8601) for {@link totpSessionToken}. */
export const totpSessionExpires = createStorageKey({
  key: 'cc-totp-session-expires',
  schema: z.string(),
})

/**
 * Per-section open/closed state for {@link CollapsibleSection}. The section
 * `id` is interpolated into the storage key so each section persists
 * independently; pass the same `id` from both render and toggle paths.
 */
export function collapsibleSectionOpen(id: string): StorageKey<boolean> {
  return createStorageKey({
    key: `cc:section:${id}`,
    schema: z.boolean(),
  })
}
