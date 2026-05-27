import { z } from 'zod'

/**
 * Probe response for `/api/terminal/config` — tells the dashboard whether the
 * terminal WebSocket endpoint requires a TOTP code before it renders the
 * prompt. `'none'` means open access (no second factor configured).
 */
export const TerminalAuthModeSchema = z.object({
  auth: z.enum(['totp', 'none']),
})
export type TerminalAuthMode = z.infer<typeof TerminalAuthModeSchema>

/**
 * Session token issued by `/api/terminal/totp/verify` after a valid code, so
 * reconnects within the configured window skip re-entry. `expiresAt` is the
 * absolute expiry instant (ISO); the client treats the token as opaque.
 */
export const TotpSessionSchema = z.object({
  token: z.string(),
  expiresAt: z.iso.datetime(),
})
export type TotpSession = z.infer<typeof TotpSessionSchema>

/**
 * One project entry in `/api/sessions/projects/list` — a distinct cwd with its
 * session count and most-recent activity. Lives in the terminal domain because
 * the terminal page consumes it to pick a working directory to open a shell in
 * (the route itself is served from `sessions.ts`).
 */
export const TerminalProjectListItemSchema = z.object({
  cwd: z.string(),
  session_count: z.number(),
  last_active: z.iso.datetime().nullable(),
})
export type TerminalProjectListItem = z.infer<
  typeof TerminalProjectListItemSchema
>

/** Response of `/api/sessions/projects/list` — distinct project cwds by recent activity. */
export const TerminalProjectsListSchema = z.object({
  projects: z.array(TerminalProjectListItemSchema),
})
export type TerminalProjectsList = z.infer<typeof TerminalProjectsListSchema>
