import { createLogger } from '@helios/core'
import type { ServerWebSocket, Subprocess } from 'bun'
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

function pushToBuffer(s: Session, chunk: Uint8Array): void {
  s.buffer.push(chunk)
  s.bufferBytes += chunk.byteLength
  while (s.bufferBytes > BUFFER_MAX && s.buffer.length > 1) {
    const dropped = s.buffer.shift() as Uint8Array
    s.bufferBytes -= dropped.byteLength
  }
}

function destroySession(s: Session): void {
  if (s.killTimer) {
    clearTimeout(s.killTimer)
    s.killTimer = null
  }
  try {
    s.proc.terminal?.close()
  } catch {
    /* already closed */
  }
  try {
    s.proc.kill()
  } catch {
    /* already dead */
  }
  sessions.delete(s.sid)
  logger.info({ sessionId: s.sid }, 'terminal session destroyed')
}

function spawnSession(sid: string): Session {
  const s: Session = {
    sid,
    proc: null as unknown as Subprocess,
    buffer: [],
    bufferBytes: 0,
    ws: null,
    killTimer: null,
  }
  s.proc = Bun.spawn([config.shell], {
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
        pushToBuffer(s, bytes)
        if (s.ws) {
          try {
            s.ws.send(bytes)
          } catch {
            /* ws gone, will reattach later */
          }
        }
      },
    },
  })
  s.proc.exited.then((code) => {
    if (s.ws) {
      try {
        s.ws.send(`\r\n\x1b[33m[shell exited: ${code}]\x1b[0m\r\n`)
      } catch {
        /* ignore */
      }
      try {
        s.ws.close(1000, `shell exited (${code})`)
      } catch {
        /* ignore */
      }
    }
    sessions.delete(sid)
  })
  sessions.set(sid, s)
  logger.info({ sessionId: sid }, 'terminal session spawned')
  return s
}

export const terminalWs = {
  open(ws: ServerWebSocket<WSData>): void {
    const sid = ws.data.sid
    let s = sessions.get(sid)
    if (s) {
      // Reattach to existing session
      logger.debug({ sessionId: sid }, 'terminal client reattached')
      if (s.killTimer) {
        clearTimeout(s.killTimer)
        s.killTimer = null
      }
      // Kick any previously-attached ws (e.g., a stale tab)
      if (s.ws && s.ws !== ws) {
        try {
          s.ws.close(1000, 'replaced by newer connection')
        } catch {
          /* ignore */
        }
      }
      s.ws = ws
      // Replay rolling buffer so client sees recent output
      for (const chunk of s.buffer) {
        try {
          ws.send(chunk)
        } catch {
          return
        }
      }
    } else {
      s = spawnSession(sid)
      s.ws = ws
    }
  },

  message(ws: ServerWebSocket<WSData>, raw: string | Buffer): void {
    const s = sessions.get(ws.data.sid)
    if (!s) return
    const text = typeof raw === 'string' ? raw : raw.toString('utf8')
    let msg: ClientMsg
    try {
      msg = JSON.parse(text) as ClientMsg
    } catch {
      return
    }

    try {
      if (msg.type === 'input') s.proc.terminal?.write(msg.data)
      else if (msg.type === 'resize')
        s.proc.terminal?.resize(msg.cols, msg.rows)
      else if (msg.type === 'kill') destroySession(s)
    } catch (err) {
      try {
        ws.send(`\r\n\x1b[31m[pty error: ${(err as Error).message}]\x1b[0m\r\n`)
      } catch {
        /* ignore */
      }
    }
  },

  close(ws: ServerWebSocket<WSData>): void {
    const s = sessions.get(ws.data.sid)
    if (!s) return
    // Only detach if this was the active ws (not a stale duplicate that got replaced)
    if (s.ws === ws) s.ws = null
    // Keep PTY alive for grace window so reload/back-nav can reattach
    logger.debug(
      { sessionId: ws.data.sid },
      'terminal client disconnected, grace timer started',
    )
    s.killTimer = setTimeout(() => destroySession(s), DISCONNECT_GRACE_MS)
  },

  // Used by health/diagnostic endpoints if we add them later
  stats(): { activeSessions: number; totalBufferBytes: number } {
    let total = 0
    for (const s of sessions.values()) total += s.bufferBytes
    return { activeSessions: sessions.size, totalBufferBytes: total }
  },
}
