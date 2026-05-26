import { createLogger } from '@helios/core'
import { spawnSubprocess, type Subprocess } from '@helios/core/fs'
import type { ServerWebSocket } from 'bun'
import { config } from '../config'

const logger = createLogger('terminal')

type ClientMsg =
  | { type: 'input'; data: string }
  | { type: 'resize'; cols: number; rows: number }
  | { type: 'kill' }

type WSData = { sid: string }

type Session = {
  sid: string
  proc: Subprocess
  buffer: Uint8Array[]
  bufferBytes: number
  ws: ServerWebSocket<WSData> | null
  killTimer: ReturnType<typeof setTimeout> | null
}

const BUFFER_MAX = 256 * 1024 // 256KB rolling output buffer for reattach replay
const DISCONNECT_GRACE_MS = 10 * 60 * 1000 // keep PTY alive 10 min after WS disconnect

const sessions = new Map<string, Session>()

function pushToBuffer(session: Session, chunk: Uint8Array): void {
  session.buffer.push(chunk)
  session.bufferBytes += chunk.byteLength
  while (session.bufferBytes > BUFFER_MAX && session.buffer.length > 1) {
    const dropped = session.buffer.shift() as Uint8Array
    session.bufferBytes -= dropped.byteLength
  }
}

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
