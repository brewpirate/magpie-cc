/**
 * Dashboard build-environment seam — the single place the client bundle reads
 * `process.env.NODE_ENV`.
 *
 * Mirrors the server's `packages/server/config.ts` pattern: the `noProcessEnv`
 * gate bans `process.env` reads everywhere except one allowlisted seam, so the
 * read lives here and the rest of the app imports the typed flag. The bundler
 * (`scripts/build-once.ts`) replaces `process.env.NODE_ENV` with a string
 * literal at build time, so this is a compile-time constant, not a runtime
 * config lookup — `isDevelopment` folds to `false` in production builds, which
 * lets dead-code elimination strip dev-only branches (e.g. devtools) and their
 * imports from the shipped bundle.
 */
export const isDevelopment: boolean = process.env.NODE_ENV !== 'production'
