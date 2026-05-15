import type { ElectrobunConfig } from 'electrobun/bun'

/**
 * Electrobun config for the Helios desktop shell (Option A: thin shell
 * around the existing Bun.serve HTTP server). The main process imports
 * `packages/server/index.ts` for side effects, waits for the server to
 * be ready, then opens a webview pointed at the local server URL.
 *
 * The dashboard build (`bun run dashboard:build`) must run before
 * `electrobun build` so the server can serve `packages/dashboard/dist`.
 *
 * See `docs/plans/electrobun-desktop-app.md` for spike goals and the
 * open questions this config does not yet answer (auto-update, code
 * signing, Windows PTY).
 */
const config: ElectrobunConfig = {
  app: {
    name: 'Helios',
    identifier: 'sh.helios.desktop',
    version: '0.1.0',
    description: 'Local Claude Code observability + mission control dashboard',
  },
  build: {
    bun: {
      entrypoint: 'src/bun/main.ts',
    },
    copy: {
      // Dashboard dist must exist on disk at runtime — the server uses
      // `serveStatic` to serve the SPA. Source packages (server/core/
      // zqlite) are NOT copied: `Bun.build` inlines every import from
      // src/bun/main.ts into Resources/app/bun/main.js, so duplicating
      // them on disk just bloats the bundle (~70 MB of dead weight).
      'packages/dashboard/dist': 'Resources/dashboard/dist',
    },
  },
}

export default config
