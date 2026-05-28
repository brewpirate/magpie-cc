/**
 * Preload script that registers happy-dom's DOM globals before any test
 * file runs. Wired via `bunfig.toml`'s `[test].preload`. Required for
 * `@testing-library/react` to mount components into a synthetic DOM — Bun
 * doesn't ship one by default for server-side tests.
 *
 * Server-side tests (e.g. `packages/server/tests/*.test.ts`) don't import
 * any DOM APIs, so registering the globals here is harmless to them — the
 * cost is a few milliseconds of init time at test startup. The
 * alternative (per-package bunfig.toml) would duplicate config; keeping
 * one global setup file is simpler.
 */
import { GlobalRegistrator } from '@happy-dom/global-registrator'

// Idempotent: registering twice throws. When the same module is imported
// across multiple test files (which Bun's preload mechanism does once but
// the dev-server hot-reload may re-evaluate), the second pass is a no-op.
if (typeof globalThis.document === 'undefined') {
  GlobalRegistrator.register()
}
