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
