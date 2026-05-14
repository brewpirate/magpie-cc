import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { randomUUID } from 'node:crypto'
import { terminalWs } from '../lib/terminal_ws'

/**
 * Round-trip smoke test for the terminal WebSocket handler. Spins up a real
 * Bun.serve with the same upgrade/handler wiring as index.ts, connects a real
 * WebSocket client, and exchanges input/output against a real PTY. This
 * exercises spawn → output buffering → ws.send → kill → cleanup end-to-end.
 *
 * Kept small: one happy-path test. A unit-level test would have to mock
 * Bun.spawn's `terminal:` option, which is the part we most want to validate.
 */

const ECHO_DEADLINE_MS = 5_000
const CLOSE_DEADLINE_MS = 2_000
const POLL_INTERVAL_MS = 50

interface TestServer {
  url: string
  stop: () => void
}

function startTerminalServer(): TestServer {
  const server = Bun.serve<{ sid: string }, never>({
    port: 0,
    fetch(req, s) {
      const url = new URL(req.url)
      const sid = url.searchParams.get('sid') ?? randomUUID()
      if (s.upgrade(req, { data: { sid } })) return
      return new Response('expected websocket upgrade', { status: 426 })
    },
    websocket: {
      open(ws) {
        terminalWs.open(ws)
      },
      message(ws, msg) {
        terminalWs.message(ws, msg)
      },
      close(ws) {
        terminalWs.close(ws)
      },
    },
  })
  return {
    url: `ws://${server.hostname}:${server.port}/ws/terminal`,
    stop: () => server.stop(true),
  }
}

describe('terminal_ws', () => {
  let server: TestServer

  beforeAll(() => {
    server = startTerminalServer()
  })

  afterAll(() => {
    server.stop()
  })

  test('spawns PTY, echoes input, and tears down on kill', async () => {
    const sid = randomUUID()
    const ws = new WebSocket(`${server.url}?sid=${sid}`)
    ws.binaryType = 'arraybuffer'

    const decoder = new TextDecoder()
    let received = ''
    ws.addEventListener('message', (event) => {
      const data = event.data
      received +=
        data instanceof ArrayBuffer
          ? decoder.decode(new Uint8Array(data))
          : String(data)
    })

    await new Promise<void>((resolve, reject) => {
      const onOpen = () => resolve()
      const onError = (event: Event) => reject(new Error(`ws error: ${event}`))
      ws.addEventListener('open', onOpen, { once: true })
      ws.addEventListener('error', onError, { once: true })
    })

    ws.send(JSON.stringify({ type: 'input', data: 'echo hello-pty\n' }))

    const deadline = Date.now() + ECHO_DEADLINE_MS
    while (Date.now() < deadline && !received.includes('hello-pty')) {
      await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS))
    }
    expect(received).toContain('hello-pty')
    expect(terminalWs.stats().activeSessions).toBeGreaterThanOrEqual(1)

    const closed = new Promise<void>((resolve) => {
      ws.addEventListener('close', () => resolve(), { once: true })
    })
    ws.send(JSON.stringify({ type: 'kill' }))
    await Promise.race([
      closed,
      new Promise<never>((_, reject) =>
        setTimeout(
          () => reject(new Error('ws did not close after kill')),
          CLOSE_DEADLINE_MS,
        ),
      ),
    ])

    // The kill path destroys the session synchronously; the PTY exit handler
    // then closes the ws. By the time close has fired, the session map should
    // no longer reference this sid.
    const stats = terminalWs.stats()
    const stillPresent = stats.activeSessions
    expect(stillPresent).toBe(0)
  })
})
