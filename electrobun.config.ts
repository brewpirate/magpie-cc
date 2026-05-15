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
      'packages/dashboard/dist': 'Resources/dashboard/dist',
      'packages/server': 'Resources/packages/server',
      'packages/core': 'Resources/packages/core',
      'packages/zqlite': 'Resources/packages/zqlite',
    },
  },
}

export default config
