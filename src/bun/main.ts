/// <reference types="bun" />
import { BrowserWindow } from 'electrobun/bun'

// Side-effect import boots the existing Bun.serve in packages/server/index.ts.
// The server binds to ${HOST}:${PORT} (defaults 127.0.0.1:8765) and serves the
// dashboard dist alongside the API. Option-A spike: webview points at that URL.
await import('../../packages/server/index.ts')

const HOST = process.env.HOST ?? '127.0.0.1'
const PORT = parseInt(process.env.PORT ?? '8765', 10)
const SERVER_URL = `http://${HOST}:${PORT}`

const SERVER_READY_TIMEOUT_MS = 5000
const SERVER_READY_POLL_INTERVAL_MS = 50

async function waitForServerReady(): Promise<void> {
  const deadline = Date.now() + SERVER_READY_TIMEOUT_MS
  while (Date.now() < deadline) {
    try {
      const response = await fetch(SERVER_URL)
      if (response.status < 500) return
    } catch {
      // server not listening yet — keep polling
    }
    await new Promise((resolve) =>
      setTimeout(resolve, SERVER_READY_POLL_INTERVAL_MS),
    )
  }
  throw new Error(
    `Server did not become ready within ${SERVER_READY_TIMEOUT_MS}ms at ${SERVER_URL}`,
  )
}

await waitForServerReady()

new BrowserWindow({
  title: 'Helios',
  url: SERVER_URL,
  frame: { x: 100, y: 100, width: 1400, height: 900 },
})
