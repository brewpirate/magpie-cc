import { useQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { ClipboardAddon } from '@xterm/addon-clipboard'
import { FitAddon } from '@xterm/addon-fit'
import { Terminal } from '@xterm/xterm'
import { useEffect, useRef, useState } from 'react'
import { SessionStatsBar } from '@/components/terminal/SessionStatsBar'
import { DEFAULT_THEME, TERMINAL_THEMES } from '../lib/terminal-themes'
import '@xterm/xterm/css/xterm.css'
import '../css/terminal.css'

export const Route = createFileRoute('/terminal')({
  component: TerminalPage,
  validateSearch: (s: Record<string, unknown>) => ({
    cmd: typeof s.cmd === 'string' ? s.cmd : undefined,
  }),
})

interface ProjectListItem {
  cwd: string
  session_count: number
  last_active: string | null
}

function shortenPath(cwd: string): string {
  // Strip /home/<user> or /Users/<user> → ~ for display
  return cwd.replace(/^\/Users\/[^/]+/, '~').replace(/^\/home\/[^/]+/, '~')
}

function shellQuote(s: string): string {
  // Single-quote and escape any embedded single quotes
  return `'${s.replace(/'/g, "'\\''")}'`
}

const SID_KEY = 'cc-terminal-sid'
const THEME_KEY = 'cc-terminal-theme'
const CLAUDE_SESSION_KEY = 'cc-terminal-claude-session'

/** Port the Bun dev server listens on for the dashboard SPA. */
const DEV_DASHBOARD_PORT = '5173'

/** Where the API server listens during dev — terminal WS bypasses the dev
 *  server's proxy and connects to the API directly. */
const DEV_API_HOST = '127.0.0.1:8765'

function getOrCreateSid(): string {
  let sid = localStorage.getItem(SID_KEY)
  if (!sid) {
    sid = crypto.randomUUID()
    localStorage.setItem(SID_KEY, sid)
  }
  return sid
}

function loadTheme(): string {
  const saved = localStorage.getItem(THEME_KEY)
  return saved && saved in TERMINAL_THEMES ? saved : DEFAULT_THEME
}

function loadClaudeSessionId(): string | null {
  return localStorage.getItem(CLAUDE_SESSION_KEY)
}

function TotpModal({
  error,
  onSubmit,
  onCancel,
}: {
  error?: string
  onSubmit: (code: string) => void
  onCancel: () => void
}) {
  const [code, setCode] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  function submit(e: React.FormEvent) {
    e.preventDefault()
    if (/^\d{6}$/.test(code)) onSubmit(code)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <button
        type="button"
        className="absolute inset-0 bg-black/60"
        aria-label="Cancel"
        onClick={onCancel}
      />
      <form
        onSubmit={submit}
        className="flex w-[360px] flex-col gap-3 rounded-xl border border-[#2a2a3d] bg-[#12121a] p-6 shadow-2xl"
      >
        <h2 className="font-mono text-[#e8e8f0] text-sm">Authenticator code</h2>
        <p className="text-[#8888a0] text-xs">
          Open your authenticator app and enter the current 6-digit code.
        </p>
        <input
          ref={inputRef}
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="\d{6}"
          maxLength={6}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
          placeholder="123456"
          className="rounded border border-[#2a2a3d] bg-[#0a0a0f] px-3 py-2 text-center font-mono text-[#e8e8f0] text-sm tracking-widest focus:border-[#4d7cff] focus:outline-none"
        />
        {error && <p className="font-mono text-[#ef4444] text-xs">{error}</p>}
        <div className="mt-1 flex gap-2">
          <button
            type="submit"
            disabled={!/^\d{6}$/.test(code)}
            className="flex-1 rounded bg-[#4d7cff] px-3 py-2 font-mono text-sm text-white transition-colors hover:bg-[#3d6cee] disabled:cursor-not-allowed disabled:opacity-40"
          >
            Connect
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="rounded px-3 py-2 font-mono text-[#8888a0] text-sm transition-colors hover:text-[#e8e8f0]"
          >
            Cancel
          </button>
        </div>
      </form>
    </div>
  )
}

function ConnButton({
  state,
  onConnect,
  onDisconnect,
}: {
  state: 'idle' | 'connecting' | 'connected' | 'disconnected'
  onConnect: () => void
  onDisconnect: () => void
}) {
  if (state === 'connecting') {
    return (
      <span className="rounded border border-[#f59e0b]/30 bg-[#f59e0b]/10 px-2 py-0.5 font-mono text-[#f59e0b] text-xs">
        connecting…
      </span>
    )
  }
  if (state === 'connected') {
    return (
      <button
        type="button"
        onClick={onDisconnect}
        className="rounded border border-[#10b981]/30 bg-[#10b981]/10 px-2 py-0.5 font-mono text-[#10b981] text-xs transition-colors hover:border-[#ef4444]/40 hover:bg-[#ef4444]/10 hover:text-[#ef4444]"
        title="Click to disconnect (PTY stays alive 10 min for reconnect)"
      >
        ● connected — disconnect
      </button>
    )
  }
  // idle or disconnected
  return (
    <button
      type="button"
      onClick={onConnect}
      className="rounded border border-[#4d7cff]/30 bg-[#4d7cff]/10 px-2 py-0.5 font-mono text-[#4d7cff] text-xs transition-colors hover:bg-[#4d7cff]/20"
    >
      ○ {state === 'disconnected' ? 'reconnect' : 'connect'}
    </button>
  )
}

function TerminalPage() {
  const containerRef = useRef<HTMLDivElement>(null)
  const wsRef = useRef<WebSocket | null>(null)
  const { cmd } = Route.useSearch()
  const [selectedCwd, setSelectedCwd] = useState<string>('')
  const [sid, setSid] = useState<string>(getOrCreateSid)
  const [themeName, setThemeName] = useState<string>(loadTheme)
  const [claudeSessionId, setClaudeSessionId] = useState<string | null>(
    loadClaudeSessionId,
  )
  const [connState, setConnState] = useState<
    'idle' | 'connecting' | 'connected' | 'disconnected'
  >('idle')
  const [shouldConnect, setShouldConnect] = useState(false)
  const [totpModal, setTotpModal] = useState<{ open: boolean; error?: string }>(
    { open: false },
  )
  const termRef = useRef<Terminal | null>(null)
  const pendingCmdRef = useRef<string | undefined>(cmd)
  const totpRef = useRef<string | null>(null)

  const { data: termConfig } = useQuery({
    queryKey: ['terminal-config'],
    queryFn: () =>
      fetch('/api/terminal/config').then((r) => r.json()) as Promise<{
        auth: 'totp' | 'none'
      }>,
    staleTime: 60_000,
  })
  const authRequired = termConfig?.auth === 'totp'

  const { data: projectData } = useQuery({
    queryKey: ['projects-list'],
    queryFn: () =>
      fetch('/api/sessions/projects/list').then((r) => r.json()) as Promise<{
        projects: ProjectListItem[]
      }>,
    staleTime: 60_000,
  })
  const projects = projectData?.projects ?? []

  function sendCdToProject(targetCwd: string) {
    if (!targetCwd) return
    // Pre-generate the Claude session UUID so the dashboard owns the link
    // between this terminal and the JSONL row populated by sync. `claude
    // --session-id <uuid>` accepts a caller-supplied UUID and uses it as
    // the session ID for the new conversation (CLI v2.1.x). Persist to
    // localStorage so the stats bar survives page reloads while the PTY
    // is still alive.
    const newClaudeSessionId = crypto.randomUUID()
    localStorage.setItem(CLAUDE_SESSION_KEY, newClaudeSessionId)
    setClaudeSessionId(newClaudeSessionId)
    const cmdLine = `cd ${shellQuote(targetCwd)} && claude --session-id ${newClaudeSessionId}\r`
    setSelectedCwd(targetCwd)
    const ws = wsRef.current
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'input', data: cmdLine }))
      return
    }
    // Defer until next connect (and route through auth modal if required)
    pendingCmdRef.current = cmdLine.replace(/\r$/, '')
    if (authRequired) {
      setTotpModal({ open: true })
    } else {
      setShouldConnect(true)
    }
  }

  // ──── xterm mount (once on page load, no WS yet) ─────────────────────────
  useEffect(() => {
    const el = containerRef.current
    if (!el) return

    const term = new Terminal({
      cursorBlink: true,
      fontFamily:
        "'JetBrainsMono Nerd Font', 'JetBrains Mono', 'MesloLGS NF', ui-monospace, monospace",
      fontSize: 13,
      lineHeight: 1.2,
      letterSpacing: 0,
      allowProposedApi: true,
      allowTransparency: false,
      scrollback: 5000,
      windowsMode: false,
      macOptionIsMeta: true,
      theme: TERMINAL_THEMES[loadTheme()] ?? TERMINAL_THEMES[DEFAULT_THEME],
    })
    termRef.current = term

    const fit = new FitAddon()
    const clipboard = new ClipboardAddon()
    term.loadAddon(fit)
    term.loadAddon(clipboard)
    term.open(el)
    el.classList.add('xterm-host')

    // Deferred + idempotent fit: rAF breaks the ResizeObserver feedback loop
    // (fit→term.resize→container reflow→observer), and proposeDimensions lets
    // us skip no-op resizes that still trigger viewport refreshes.
    let rafId = 0
    const safeFit = () => {
      if (el.clientWidth === 0 || el.clientHeight === 0) return
      try {
        const proposed = fit.proposeDimensions()
        if (!proposed) return
        if (proposed.cols === term.cols && proposed.rows === term.rows) return
        fit.fit()
      } catch {
        // Renderer not yet initialized — next observer tick will retry.
      }
    }
    const resizeObserver = new ResizeObserver(() => {
      cancelAnimationFrame(rafId)
      rafId = requestAnimationFrame(safeFit)
    })
    resizeObserver.observe(el)

    term.write('\x1b[2;37m── click [Connect] to attach a shell ──\x1b[0m\r\n')
    term.focus()

    return () => {
      resizeObserver.disconnect()
      cancelAnimationFrame(rafId)
      termRef.current = null
      term.dispose()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ──── WS lifecycle (only when user requests connect) ─────────────────────
  useEffect(() => {
    if (!shouldConnect) return
    const term = termRef.current
    if (!term) return

    setConnState('connecting')
    const totpParam = totpRef.current
      ? `&totp=${encodeURIComponent(totpRef.current)}`
      : ''
    totpRef.current = null // single-use; never reused on reconnect
    // Dev: the dashboard runs on :5173 (Bun dev server) but only `/api/*` and
    // `/v1/*` are proxied through to the API on :8765 — the WebSocket has to
    // bypass the proxy and connect directly. In production both are served
    // from the same origin, so `window.location.host` is correct.
    const wsHost =
      window.location.port === DEV_DASHBOARD_PORT
        ? DEV_API_HOST
        : window.location.host
    const wsScheme = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    const wsUrl = `${wsScheme}//${wsHost}/ws/terminal?sid=${encodeURIComponent(sid)}${totpParam}`
    const ws = new WebSocket(wsUrl)
    ws.binaryType = 'arraybuffer'
    wsRef.current = ws

    ws.addEventListener('open', () => {
      setConnState('connected')
      ws.send(
        JSON.stringify({ type: 'resize', cols: term.cols, rows: term.rows }),
      )
      if (pendingCmdRef.current) {
        const pending = pendingCmdRef.current
        pendingCmdRef.current = undefined
        setTimeout(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'input', data: `${pending}\r` }))
          }
        }, 150)
      }
    })

    ws.addEventListener('message', (ev) => {
      const data =
        typeof ev.data === 'string'
          ? ev.data
          : new TextDecoder().decode(new Uint8Array(ev.data as ArrayBuffer))
      term.write(data)
    })

    let everOpened = false
    ws.addEventListener('open', () => {
      everOpened = true
    })
    ws.addEventListener('close', (ev) => {
      // close without ever opening + auth required ⇒ totp rejection — re-prompt
      if (!everOpened && authRequired) {
        setShouldConnect(false)
        setConnState('idle')
        setTotpModal({ open: true, error: "Code didn't verify — try again" })
      } else {
        setConnState('disconnected')
        term.write(
          `\r\n\x1b[2;37m[disconnected: ${ev.reason || ev.code}]\x1b[0m\r\n`,
        )
      }
      wsRef.current = null
    })

    const onData = term.onData((data) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'input', data }))
      }
    })

    const onResize = term.onResize(({ cols, rows }) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'resize', cols, rows }))
      }
    })

    return () => {
      onData.dispose()
      onResize.dispose()
      try {
        ws.close()
      } catch {
        /* ignore */
      }
      wsRef.current = null
    }
  }, [shouldConnect, sid, authRequired])

  function connect() {
    if (authRequired) {
      setTotpModal({ open: true })
      return
    }
    setShouldConnect(true)
  }
  function submitTotp(code: string) {
    totpRef.current = code.replace(/\s+/g, '')
    setTotpModal({ open: false })
    setShouldConnect(true)
  }
  function disconnect() {
    setShouldConnect(false)
    // The effect cleanup closes the ws; setConnState updates via close handler
  }

  // Hot-swap theme without re-creating the terminal/PTY
  useEffect(() => {
    const term = termRef.current
    if (!term) return
    term.options.theme =
      TERMINAL_THEMES[themeName] ?? TERMINAL_THEMES[DEFAULT_THEME]
    localStorage.setItem(THEME_KEY, themeName)
  }, [themeName])

  function resetTerminal() {
    const ws = wsRef.current
    if (ws && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify({ type: 'kill' }))
      } catch {
        /* ignore */
      }
      try {
        ws.close()
      } catch {
        /* ignore */
      }
    }
    const fresh = crypto.randomUUID()
    localStorage.setItem(SID_KEY, fresh)
    setSid(fresh)
    setSelectedCwd('')
    localStorage.removeItem(CLAUDE_SESSION_KEY)
    setClaudeSessionId(null)
    setShouldConnect(false) // require explicit reconnect on fresh sid
    setConnState('idle')
  }

  return (
    <div
      // AppShell's <main> uses min-h-screen + py-6 (3rem); h-full creates a
      // circular height resolution. Pin an explicit viewport-derived height.
      className="flex flex-col overflow-hidden bg-[#0a0a0f]"
      style={{ height: 'calc(100dvh - 3rem)' }}
    >
      {totpModal.open && (
        <TotpModal
          error={totpModal.error}
          onSubmit={submitTotp}
          onCancel={() => setTotpModal({ open: false })}
        />
      )}
      <div className="flex items-center justify-between gap-3 border-[#2a2a3d] border-b px-4 py-2 font-mono text-[#8888a0] text-xs">
        <div className="flex items-center gap-3">
          <span>Terminal</span>
          <ConnButton
            state={connState}
            onConnect={connect}
            onDisconnect={disconnect}
          />
          {authRequired && (
            <span className="text-[#5a5a70]" title="TOTP required to connect">
              🔒
            </span>
          )}
          <span className="text-[#5a5a70]">·</span>
          <label className="flex items-center gap-2">
            <span className="text-[#5a5a70]">start claude in:</span>
            <select
              value={selectedCwd}
              onChange={(e) => sendCdToProject(e.target.value)}
              className="min-w-[260px] cursor-pointer rounded border border-[#2a2a3d] bg-[#12121a] px-2 py-1 font-mono text-[#e8e8f0] text-xs hover:border-[#3d3d5c] focus:border-[#4d7cff] focus:outline-none disabled:opacity-50"
              disabled={projects.length === 0}
              title={connState !== 'connected' ? '(picking will connect)' : ''}
            >
              <option value="">— pick a project —</option>
              {projects.map((p) => (
                <option key={p.cwd} value={p.cwd} title={p.cwd}>
                  {shortenPath(p.cwd)} ({p.session_count})
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2">
            <span className="text-[#5a5a70]">theme:</span>
            <select
              value={themeName}
              onChange={(e) => setThemeName(e.target.value)}
              className="cursor-pointer rounded border border-[#2a2a3d] bg-[#12121a] px-2 py-1 font-mono text-[#e8e8f0] text-xs hover:border-[#3d3d5c] focus:border-[#4d7cff] focus:outline-none"
            >
              {Object.keys(TERMINAL_THEMES).map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <span className="text-[#5a5a70]">·</span>
          <span className="text-[#5a5a70]">
            session: <code className="text-[#8888a0]">{sid.slice(0, 8)}</code>
          </span>
          <button
            type="button"
            onClick={resetTerminal}
            className="text-[#8888a0] transition-colors hover:text-[#ef4444]"
            title="Kill the current session and start fresh"
          >
            reset
          </button>
          <span className="text-[#5a5a70]">⌘C / ⌘V · OSC 52</span>
        </div>
      </div>
      <div ref={containerRef} className="flex-1 overflow-hidden p-2" />
      <SessionStatsBar sessionId={claudeSessionId} />
    </div>
  )
}
