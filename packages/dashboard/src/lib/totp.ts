/**
 * Validation pattern for a TOTP six-digit code. Authenticators in the wild
 * universally use six digits — the server's verification rejects anything
 * else, so the client gates on the same shape to avoid round-trips on
 * typos. Shared between the setup flow on `/config` and the unlock modal
 * on `/terminal`.
 */
export const TOTP_CODE_PATTERN = /^\d{6}$/
