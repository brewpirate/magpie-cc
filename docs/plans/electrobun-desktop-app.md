# Electrobun desktop-app spike

Status: exploration only — no code changes. Decision pending.

## Framing

Electrobun is a desktop-app framework (Electron-but-Bun), not a JS bundler.
It uses Bun as the runtime for the main process and the system webview
(WebKit / WebView2 / WebKitGTK) for rendering. Output is a ~14 MB app
bundle with delta auto-updates.

The question is whether to ship Helios as a native `.app` / `.exe` /
`.AppImage` instead of (or alongside) the current "run `cc start`, open
localhost:8765" model.

## Two architectural choices

### Option A — Thin shell around the existing server

Main process imports `packages/server/index.ts` verbatim, keeps
`Bun.serve` on 127.0.0.1:8765, and the Electrobun window points its
webview at `http://127.0.0.1:8765`. Webview loads the existing built
`packages/dashboard/dist`.

- Minimal change. `cc start` semantics unchanged.
- `/v1/logs` and `/v1/metrics` keep working — Claude Code's OTEL
  exporter still posts over HTTP.
- SSE firehose and `/ws/terminal` keep working (browser stays inside the
  webview).
- Dev workflow (`bun run dev` + `dashboard:dev`) untouched.
- Still binds a port. Two installs (CLI + desktop app) will collide.
- Inherits Electrobun's OS floors (see Constraints).

### Option B — Native Electrobun (views:// + typed RPC, no HTTP)

Drop HTTP, expose `lib/*` over Electrobun's typed RPC, replace every
`fetch('/api/...')` in the dashboard.

- Breaks OTEL ingest — Claude Code's OTLP/HTTP exporter requires a
  real HTTP listener at `/v1/*`.
- Loses the "LAN / phone / tunnel" access model the local dashboard
  supports today.
- Large rewrite: every `useQuery`, the firehose SSE, the terminal WS.
- Smaller bundle, faster startup, no port binding.

**Option B is not viable while OTEL ingest is in scope.** Option A is the
only sensible first step.

## Helios-specific landmines

1. **PTY for the terminal feature** — uses Bun's built-in
   `Bun.spawn({ terminal: { ... } })` API (Bun ≥ 1.3.5), not node-pty.
   In-runtime, no native module to bundle. ✅
   The `@homebridge/node-pty-prebuilt-multiarch` line in
   `package.json` `trustedDependencies` is stale and should be removed
   (separate cleanup).
   POSIX-only caveat applies: Bun's PTY API is Linux/macOS only, so the
   Windows desktop build would need to disable the terminal route or
   pull in `bun-pty` (Rust FFI prebuilt) to fill the gap.
2. **`bun:sqlite`** — runs natively in the Bun main process. ✅
3. **Static file serving** — `serveStatic({ root: '../dashboard/dist' })`
   resolves with `import.meta.url`. Inside the Electrobun app bundle the
   path layout shifts; the `copy` rules in `electrobun.config.ts` must
   mirror the expected layout.
4. **`cors`, `Scalar`, OpenAPI** — fine, HTTP-only, all in main process.
5. **Per-platform CI** — Electrobun builds on the target platform (mac
   on mac, etc.). New release pipeline needed.
6. **Code signing** — real $ cost for distributable mac/windows builds.
7. **Two distribution models in parallel** — `cc` CLI + systemd unit
   (existing) vs. desktop app (new). Should be a deliberate product
   decision, not a side-effect.

## Constraints inherited from Electrobun

- macOS 14+
- Windows 11+
- Ubuntu 22.04+ (community gtk3 + webkit2gtk-4.1 for others)

Today Helios runs anywhere Bun ≥ 1.3 does. The desktop build floor is
strictly tighter.

## Recommended spike

Treat this as a packaging spike on a separate branch, not a bundler
swap. Concrete first step: throwaway Electrobun shell around the
existing server (Option A), keep `Bun.serve` and the React SPA as
today, point the webview at `http://127.0.0.1:8765`, and verify two
things:

1. The shell window loads the dashboard end-to-end (SSE, WS, API).
2. Bundle size and cold start are within target (≤30 MB, <500 ms).

If both pass, decide whether the desktop app supplants or supplements
`cc start`. Windows support is a separate question — the terminal
route relies on Bun's POSIX-only PTY API and would need to be disabled
or backed by `bun-pty` for a Windows build.

## Not in scope for this spike

- Replacing `Bun.build` for `packages/dashboard` (separate exploration).
- Removing the `cc` CLI.
- Auto-update infrastructure (the BSDIFF delta system).
- Code signing / notarization pipeline.

## Sources

- <https://github.com/blackboardsh/electrobun>
- <https://betterstack.com/community/guides/scaling-nodejs/electrobun-desktop-apps-typescript/>
- <https://github.com/mattgi/electrobun-starter>
- <https://blackboard.sh/electrobun/docs/>
