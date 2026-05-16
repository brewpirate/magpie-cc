import { useQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { ClipboardAddon } from '@xterm/addon-clipboard'
import { FitAddon } from '@xterm/addon-fit'
import { Terminal } from '@xterm/xterm'
import { useEffect, useMemo, useRef, useState } from 'react'
import { z } from 'zod'
import { SessionStatsBar } from '@/components/terminal/SessionStatsBar'
import { cn } from '@/components/ui/utils'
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

/**
 * One terminal pane: a tab on the page, an isolated PTY on the server, and
 * (when launched) a Claude session linked by `--session-id`. Serialized to
 * localStorage as `cc-terminal-tabs`, so the schema doubles as the validator
 * for legacy / corrupt JSON.
 */
const TerminalTabSchema = z.object({
  // Stable tab identity. Independent of `sid` so resetting a tab's PTY (which
  // mints a new sid) doesn't shuffle the tab order or break focus tracking.
  id: z.string(),
  // PTY session id sent to the terminal WS. Maps to a Bun.spawn-ed shell on
  // the server (terminal_ws.ts: `sessions: Map<sid, Session>`).
  sid: z.string(),
  // Pre-generated UUID injected into `claude --session-id <uuid>` at launch.
  // null until the user picks a project (or types claude themselves).
  claudeSessionId: z.string().nullable(),
  // Selected project cwd; drives display label + project-picker remembered state.
  cwd: z.string(),
})
type TerminalTab = z.infer<typeof TerminalTabSchema>

const TerminalTabArraySchema = z.array(TerminalTabSchema).min(1)

function shortenPath(cwd: string): string {
  return cwd.replace(/^\/Users\/[^/]+/, '~').replace(/^\/home\/[^/]+/, '~')
}

function shellQuote(s: string): string {
  return `'${s.replace(/'/g, "'\\''")}'`
}

const TABS_KEY = 'cc-terminal-tabs'
const ACTIVE_TAB_KEY = 'cc-terminal-active-tab'
const LEGACY_SID_KEY = 'cc-terminal-sid'
const LEGACY_CLAUDE_SESSION_KEY = 'cc-terminal-claude-session'
const THEME_KEY = 'cc-terminal-theme'

/** Port the Bun dev server listens on for the dashboard SPA. */
const DEV_DASHBOARD_PORT = '5173'

/** Where the API server listens during dev — terminal WS bypasses the dev
 *  server's proxy and connects to the API directly. */
const DEV_API_HOST = '127.0.0.1:8765'

/** Caps the tab count to prevent rapid-click PTY fan-out. */
const MAX_TABS = 8

function makeTab(cwd: string): TerminalTab {
  return {
    id: crypto.randomUUID(),
    sid: crypto.randomUUID(),
    claudeSessionId: null,
    cwd,
  }
}

function loadTabs(): TerminalTab[] {
  // Prefer the multi-tab key; fall back to legacy single-tab keys so an
  // existing in-flight session survives the upgrade with its sid + claude
  // session_id preserved.
  const raw = localStorage.getItem(TABS_KEY)
  if (raw !== null) {
    try {
      const parsed = TerminalTabArraySchema.safeParse(JSON.parse(raw))
      if (parsed.success) return parsed.data
    } catch {
      // JSON.parse error — fall through to legacy migration.
    }
  }
  const legacySid = localStorage.getItem(LEGACY_SID_KEY)
  if (legacySid !== null) {
    return [
      {
        id: crypto.randomUUID(),
        sid: legacySid,
        claudeSessionId: localStorage.getItem(LEGACY_CLAUDE_SESSION_KEY),
        cwd: '',
      },
    ]
  }
  return [makeTab('')]
}

function loadActiveTabId(tabs: readonly TerminalTab[]): string {
  const stored = localStorage.getItem(ACTIVE_TAB_KEY)
  if (stored !== null && tabs.some((tab) => tab.id === stored)) return stored
  return tabs[0].id
}

function loadTheme(): string {
  const saved = localStorage.getItem(THEME_KEY)
  return saved && saved in TERMINAL_THEMES ? saved : DEFAULT_THEME
}

function TotpModal(props: {
  error?: string
  onSubmit: (code: string) => void
  onCancel: () => void
}) {
  const { error, onSubmit, onCancel } = props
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

function ConnButton(props: {
  state: 'idle' | 'connecting' | 'connected' | 'disconnected'
  onConnect: () => void
  onDisconnect: () => void
}) {
  const { state, onConnect, onDisconnect } = props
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

function TabStrip(props: {
  tabs: readonly TerminalTab[]
  activeTabId: string
  onSelect: (id: string) => void
  onCreate: () => void
  onClose: (id: string) => void
}) {
  const { tabs, activeTabId, onSelect, onCreate, onClose } = props
  return (
    <div className="flex items-center gap-1 overflow-x-auto border-[#2a2a3d] border-b bg-[#0a0a0f] px-3 py-1 font-mono text-xs">
      {tabs.map((tab, index) => {
        const isActive = tab.id === activeTabId
        const tabLabel =
          tab.cwd.length > 0 ? shortenPath(tab.cwd) : `Terminal ${index + 1}`
        return (
          <div
            key={tab.id}
            className={cn(
              'flex shrink-0 items-center gap-2 rounded px-2 py-1',
              isActive
                ? 'bg-[#12121a] text-[#e8e8f0]'
                : 'text-[#8888a0] hover:text-[#e8e8f0]',
            )}
          >
            <button
              type="button"
              onClick={() => onSelect(tab.id)}
              className="max-w-56 truncate text-left"
              title={tab.cwd.length > 0 ? tab.cwd : `Terminal ${index + 1}`}
            >
              {tabLabel}
            </button>
            {tabs.length > 1 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  onClose(tab.id)
                }}
                className="text-[#5a5a70] transition-colors hover:text-[#ef4444]"
                title="Close tab"
              >
                ×
              </button>
            )}
          </div>
        )
      })}
      {tabs.length < MAX_TABS && (
        <button
          type="button"
          onClick={onCreate}
          className="shrink-0 rounded px-2 py-1 text-[#5a5a70] transition-colors hover:bg-[#12121a] hover:text-[#e8e8f0]"
          title="New terminal"
        >
          +
        </button>
      )}
    </div>
  )
}

function TerminalPage() {
  const containerRef = useRef<HTMLDivElement>(null)
  const wsRef = useRef<WebSocket | null>(null)
  const { cmd } = Route.useSearch()
  const [tabs, setTabs] = useState<TerminalTab[]>(loadTabs)
  const [activeTabId, setActiveTabId] = useState<string>(() =>
    loadActiveTabId(tabs),
  )
  const activeTab = useMemo(
    () => tabs.find((tab) => tab.id === activeTabId) ?? tabs[0],
    [tabs, activeTabId],
  )
  const [themeName, setThemeName] = useState<string>(loadTheme)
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

  // Persist tabs and active selection. Cheap synchronous writes; no debounce
  // needed because edits are user-driven and infrequent.
  useEffect(() => {
    localStorage.setItem(TABS_KEY, JSON.stringify(tabs))
  }, [tabs])
  useEffect(() => {
    localStorage.setItem(ACTIVE_TAB_KEY, activeTabId)
  }, [activeTabId])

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

  function updateTab(
    id: string,
    patch: Partial<Omit<TerminalTab, 'id'>>,
  ): void {
    setTabs((prev) =>
      prev.map((tab) => (tab.id === id ? { ...tab, ...patch } : tab)),
    )
  }

  function createTab(): void {
    if (tabs.length >= MAX_TABS) return
    const fresh = makeTab('')
    setTabs((prev) => [...prev, fresh])
    setActiveTabId(fresh.id)
    setShouldConnect(false)
    setConnState('idle')
  }

  function closeTab(id: string): void {
    if (tabs.length <= 1) return
    // If we're closing the active tab, focus the neighbour on its left
    // (or right, if it was the leftmost) before removing — keeps the
    // user oriented.
    const idx = tabs.findIndex((tab) => tab.id === id)
    const nextActiveId =
      activeTabId === id
        ? (tabs[idx - 1]?.id ?? tabs[idx + 1]?.id)
        : activeTabId
    setTabs((prev) => prev.filter((tab) => tab.id !== id))
    if (nextActiveId !== undefined && nextActiveId !== activeTabId) {
      setActiveTabId(nextActiveId)
      setShouldConnect(false)
      setConnState('idle')
    }
  }

  function selectTab(id: string): void {
    if (id === activeTabId) return
    setActiveTabId(id)
    setShouldConnect(false)
    setConnState('idle')
  }

  function sendCdToProject(targetCwd: string): void {
    if (targetCwd.length === 0) return
    // Pre-generate the Claude session UUID so the dashboard owns the link
    // between this tab's PTY and the JSONL row populated by sync. `claude
    // --session-id <uuid>` accepts a caller-supplied UUID and uses it as
    // the session ID for the new conversation (CLI v2.1.x).
    const newClaudeSessionId = crypto.randomUUID()
    updateTab(activeTab.id, {
      cwd: targetCwd,
      claudeSessionId: newClaudeSessionId,
    })
    const cmdLine = `cd ${shellQuote(targetCwd)} && claude --session-id ${newClaudeSessionId}\r`
    const ws = wsRef.current
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'input', data: cmdLine }))
      return
    }
    pendingCmdRef.current = cmdLine.replace(/\r$/, '')
    if (authRequired) {
      setTotpModal({ open: true })
    } else {
      setShouldConnect(true)
    }
  }

  // ──── xterm mount — re-runs when the active tab's PTY id changes so each
  //       tab gets a fresh Terminal seeded by its own server buffer replay.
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

    // Welcome text references the active tab's short sid; this is also what
    // keeps `activeTab.sid` a real (used) dep so the effect re-runs on switch.
    term.write(
      `\x1b[2;37m── ${activeTab.sid.slice(0, 8)}: click [Connect] to attach a shell ──\x1b[0m\r\n`,
    )
    term.focus()

    return () => {
      resizeObserver.disconnect()
      cancelAnimationFrame(rafId)
      termRef.current = null
      term.dispose()
    }
  }, [activeTab.sid])

  // ──── WS lifecycle — re-runs on connect intent or active-tab change ──────
  useEffect(() => {
    if (!shouldConnect) return
    const term = termRef.current
    if (!term) return

    setConnState('connecting')
    const totpParam = totpRef.current
      ? `&totp=${encodeURIComponent(totpRef.current)}`
      : ''
    totpRef.current = null
    const wsHost =
      window.location.port === DEV_DASHBOARD_PORT
        ? DEV_API_HOST
        : window.location.host
    const wsScheme = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    const wsUrl = `${wsScheme}//${wsHost}/ws/terminal?sid=${encodeURIComponent(activeTab.sid)}${totpParam}`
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
  }, [shouldConnect, activeTab.sid, authRequired])

  function connect(): void {
    if (authRequired) {
      setTotpModal({ open: true })
      return
    }
    setShouldConnect(true)
  }
  function submitTotp(code: string): void {
    totpRef.current = code.replace(/\s+/g, '')
    setTotpModal({ open: false })
    setShouldConnect(true)
  }
  function disconnect(): void {
    setShouldConnect(false)
  }

  useEffect(() => {
    const term = termRef.current
    if (!term) return
    term.options.theme =
      TERMINAL_THEMES[themeName] ?? TERMINAL_THEMES[DEFAULT_THEME]
    localStorage.setItem(THEME_KEY, themeName)
  }, [themeName])

  function resetTerminal(): void {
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
    // Mint a fresh sid + drop the claude session for this tab only — sibling
    // tabs keep their PTYs.
    updateTab(activeTab.id, {
      sid: crypto.randomUUID(),
      claudeSessionId: null,
      cwd: '',
    })
    setShouldConnect(false)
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
              value={activeTab.cwd}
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
            session:{' '}
            <code className="text-[#8888a0]">{activeTab.sid.slice(0, 8)}</code>
          </span>
          <button
            type="button"
            onClick={resetTerminal}
            className="text-[#8888a0] transition-colors hover:text-[#ef4444]"
            title="Kill this tab's PTY and start fresh"
          >
            reset
          </button>
          <span className="text-[#5a5a70]">⌘C / ⌘V · OSC 52</span>
        </div>
      </div>
      <TabStrip
        tabs={tabs}
        activeTabId={activeTab.id}
        onSelect={selectTab}
        onCreate={createTab}
        onClose={closeTab}
      />
      <div ref={containerRef} className="flex-1 overflow-hidden p-2" />
      <div className="flex flex-col">
        {tabs.map((tab) => (
          <SessionStatsBar
            key={tab.id}
            sessionId={tab.claudeSessionId}
            label={tab.cwd.length > 0 ? shortenPath(tab.cwd) : undefined}
            isActive={tab.id === activeTab.id}
            onClick={
              tab.id === activeTab.id ? undefined : () => selectTab(tab.id)
            }
          />
        ))}
      </div>
    </div>
  )
}
