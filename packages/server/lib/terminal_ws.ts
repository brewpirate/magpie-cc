import { createLogger } from '@helios/core'
import { spawnSubprocess, type Subprocess } from '@helios/core/fs'
import type { ServerWebSocket } from 'bun'
import { config } from '../config'

/** Module logger for the interactive-terminal WebSocket bridge. */
const logger = createLogger('terminal')

/** Inbound WS message from the browser terminal: keystrokes, a resize, or a kill request. */
type ClientMsg =
  | { type: 'input'; data: string }
  | { type: 'resize'; cols: number; rows: number }
  | { type: 'kill' }

/** Per-connection data attached to a WS — carries the session id through Bun's handlers. */
type WSData = { sid: string }

/**
 * Server-side state for one PTY-backed terminal session. Outlives any single
 * WebSocket so a client can reconnect within the grace window and replay the
 * buffered output; `ws` is null while detached and `killTimer` counts down the
 * grace period.
 */
type Session = {
  sid: string
  proc: Subprocess
  buffer: Uint8Array[]
  bufferBytes: number
  ws: ServerWebSocket<WSData> | null
  killTimer: ReturnType<typeof setTimeout> | null
}

/**
 * Cap on the per-session rolling output buffer (256KB). Output beyond this is
 * evicted oldest-first so a client that reattaches can replay recent terminal
 * output, while the buffer stays bounded for long-lived sessions.
 */
const BUFFER_MAX = 256 * 1024
/**
 * How long a detached PTY is kept alive after the WebSocket disconnects (10
 * minutes) before it is killed. The grace window lets a client reconnect
 * (network blip, page reload) and reattach to the same shell rather than
 * losing the session the instant the socket drops.
 */
const DISCONNECT_GRACE_MS = 10 * 60 * 1000

/** Process-global registry of live terminal sessions, keyed by session id, for reattach lookup. */
const sessions = new Map<string, Session>()

/**
 * Append a PTY output chunk to the session's replay buffer, evicting the oldest
 * chunks once total bytes exceed {@link BUFFER_MAX} so reattach replay stays
 * bounded.
 */
function pushToBuffer(session: Session, chunk: Uint8Array): void {
  session.buffer.push(chunk)
  session.bufferBytes += chunk.byteLength
  while (session.bufferBytes > BUFFER_MAX && session.buffer.length > 1) {
    const dropped = session.buffer.shift() as Uint8Array
    session.bufferBytes -= dropped.byteLength
  }
}

/**
 * Tear down a session for good: cancel any pending kill timer, close the PTY,
 * kill the process, and drop it from the registry. Safe to call on an
 * already-dead process — the close/kill calls swallow their own errors.
 */
function destroySession(session: Session): void {
  if (session.killTimer) {
    clearTimeout(session.killTimer)
    session.killTimer = null
  }
  try {
    session.proc.terminal?.close()
  } catch {
    /* already closed */
  }
  try {
    session.proc.kill()
  } catch {
    /* already dead */
  }
  sessions.delete(session.sid)
  logger.info({ sessionId: session.sid }, 'terminal session destroyed')
}

/**
 * Spawn a fresh login shell under a PTY for a new terminal session, wiring its
 * output into the session's replay buffer and any attached WebSocket. The
 * `proc` field is back-filled immediately after construction because the PTY
 * data handler closes over the `session` object it's being assigned to.
 */
function spawnSession(sid: string): Session {
  const session: Session = {
    sid,
    proc: null as unknown as Subprocess,
    buffer: [],
    bufferBytes: 0,
    ws: null,
    killTimer: null,
  }
  session.proc = spawnSubprocess([config.shell], {
    cwd: config.terminalHome,
    env: {
      ...config.inheritEnv,
      TERM: 'xterm-256color',
      COLORTERM: 'truecolor',
      FORCE_COLOR: '3',
    } as Record<string, string>,
    terminal: {
      cols: 80,
      rows: 24,
      data(_term: unknown, chunk: unknown): void {
        // chunk is Uint8Array
        const bytes = chunk as Uint8Array
        pushToBuffer(session, bytes)
        if (session.ws) {
          try {
            session.ws.send(bytes)
          } catch {
            /* ws gone, will reattach later */
          }
        }
      },
    },
  })
  session.proc.exited.then((code) => {
    if (session.ws) {
      try {
        session.ws.send(`\r\n\x1b[33m[shell exited: ${code}]\x1b[0m\r\n`)
      } catch {
        /* ignore */
      }
      try {
        session.ws.close(1000, `shell exited (${code})`)
      } catch {
        /* ignore */
      }
    }
    sessions.delete(sid)
  })
  sessions.set(sid, session)
  logger.info({ sessionId: sid }, 'terminal session spawned')
  return session
}

/**
 * Hono WebSocket handler exporting the terminal protocol — open/close/
 * message events backed by an in-memory `sessions` map keyed by the
 * shell session id. Spawned PTYs live across reconnects so the operator
 * can disconnect / reconnect without losing scrollback or background work.
 */
export const terminalWs = {
  open(ws: ServerWebSocket<WSData>): void {
    const sid = ws.data.sid
    let session = sessions.get(sid)
    if (session) {
      // Reattach to existing session
      logger.debug({ sessionId: sid }, 'terminal client reattached')
      if (session.killTimer) {
        clearTimeout(session.killTimer)
        session.killTimer = null
      }
      // Kick any previously-attached ws (e.g., a stale tab)
      if (session.ws && session.ws !== ws) {
        try {
          session.ws.close(1000, 'replaced by newer connection')
        } catch {
          /* ignore */
        }
      }
      session.ws = ws
      // Replay rolling buffer so client sees recent output
      for (const chunk of session.buffer) {
        try {
          ws.send(chunk)
        } catch {
          return
        }
      }
    } else {
      session = spawnSession(sid)
      session.ws = ws
    }
  },

  message(ws: ServerWebSocket<WSData>, raw: string | Buffer): void {
    const session = sessions.get(ws.data.sid)
    if (!session) return
    const text = typeof raw === 'string' ? raw : raw.toString('utf8')
    let message: ClientMsg
    try {
      message = JSON.parse(text) as ClientMsg
    } catch {
      return
    }

    try {
      if (message.type === 'input') session.proc.terminal?.write(message.data)
      else if (message.type === 'resize')
        session.proc.terminal?.resize(message.cols, message.rows)
      else if (message.type === 'kill') destroySession(session)
    } catch (err) {
      try {
        ws.send(`\r\n\x1b[31m[pty error: ${(err as Error).message}]\x1b[0m\r\n`)
      } catch {
        /* ignore */
      }
    }
  },

  close(ws: ServerWebSocket<WSData>): void {
    const session = sessions.get(ws.data.sid)
    if (!session) return
    // Only detach if this was the active ws (not a stale duplicate that got replaced)
    if (session.ws === ws) session.ws = null
    // Keep PTY alive for grace window so reload/back-nav can reattach
    logger.debug(
      { sessionId: ws.data.sid },
      'terminal client disconnected, grace timer started',
    )
    session.killTimer = setTimeout(
      () => destroySession(session),
      DISCONNECT_GRACE_MS,
    )
  },

  // Used by health/diagnostic endpoints if we add them later
  stats(): { activeSessions: number; totalBufferBytes: number } {
    let total = 0
    for (const session of sessions.values()) total += session.bufferBytes
    return { activeSessions: sessions.size, totalBufferBytes: total }
  },
}
