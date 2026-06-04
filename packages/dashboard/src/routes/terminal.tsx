import { createFileRoute } from '@tanstack/react-router'
import { ClipboardAddon } from '@xterm/addon-clipboard'
import { FitAddon } from '@xterm/addon-fit'
import { Terminal } from '@xterm/xterm'
import type React from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { SessionStatsBar } from '@/components/terminal/SessionStatsBar'
import { mergeClassNames } from '@/components/ui/utils'
import {
  useTerminalAuthMode,
  useTerminalProjectsList,
} from '@/hooks/useQueries'
import { api } from '@/lib/api'
import { shortCwd, shortId } from '@/lib/format'
import {
  type TerminalTab,
  terminalActiveTabId,
  terminalClaudeSession,
  terminalColorTheme,
  terminalSessionId,
  terminalTabs,
} from '@/lib/storage-keys'
import { DEFAULT_THEME, TERMINAL_THEMES } from '@/lib/terminal-themes'
import { TOTP_CODE_PATTERN } from '@/lib/totp'
import '@xterm/xterm/css/xterm.css'
import '@/css/terminal.css'

export const Route = createFileRoute('/terminal')({
  component: TerminalPage,
  validateSearch: (search: Record<string, unknown>) => ({
    command: typeof search.command === 'string' ? search.command : undefined,
  }),
})

/**
 * Wraps a string in single quotes for safe injection into a shell command line,
 * escaping any embedded single quotes. Used when forwarding a `command` search param
 * into the PTY so arbitrary text can't break out of the quoting.
 */
function shellQuote(text: string): string {
  // Single-quote and escape any embedded single quotes
  return `'${text.replace(/'/g, "'\\''")}'`
}

/** Port the Bun dev server listens on for the dashboard SPA. */
const DEV_DASHBOARD_PORT = '5173'

/** Where the API server listens during dev — terminal WS bypasses the dev
 *  server's proxy and connects to the API directly. */
const DEV_API_HOST = '127.0.0.1:8765'

/** Caps the tab count to prevent rapid-click PTY fan-out. */
const MAX_TABS = 8

/**
 * Builds a fresh terminal tab with newly minted client (`id`) and server
 * (`sid`) identifiers and no Claude session yet. The two ids are distinct
 * because `id` keys the React tab list while `sid` keys the server-side PTY.
 */
function makeTab(cwd: string): TerminalTab {
  return {
    id: crypto.randomUUID(),
    sid: crypto.randomUUID(),
    claudeSessionId: null,
    cwd,
  }
}

/**
 * Restores the open tab list from local storage. Prefers the multi-tab key but
 * falls back to the legacy single-tab keys so an in-flight session from before
 * the multi-tab upgrade survives with its sid + Claude session id intact;
 * otherwise starts a single fresh tab.
 */
function loadTabs(): TerminalTab[] {
  // Prefer the multi-tab key; fall back to the legacy single-tab keys so an
  // existing in-flight session survives the upgrade with its sid + claude
  // session_id preserved.
  const stored = terminalTabs.get()
  if (stored !== null) return stored
  const legacySid = terminalSessionId.get()
  if (legacySid !== null) {
    return [
      {
        id: crypto.randomUUID(),
        sid: legacySid,
        claudeSessionId: terminalClaudeSession.get(),
        cwd: '',
      },
    ]
  }
  return [makeTab('')]
}

/**
 * Resolves which tab should be active on load: the persisted id if it still
 * matches an open tab, otherwise the first tab. Guards against a stale stored id
 * pointing at a tab that no longer exists.
 */
function loadActiveTabId(tabs: readonly TerminalTab[]): string {
  const stored = terminalActiveTabId.get()
  if (stored !== null && tabs.some((tab) => tab.id === stored)) return stored
  return tabs[0].id
}

/**
 * Reads the persisted terminal colour theme, falling back to {@link
 * DEFAULT_THEME} when nothing is stored or the stored name is no longer a known
 * theme (e.g. it was removed in an upgrade).
 */
function loadTheme(): string {
  const saved = terminalColorTheme.get()
  return saved !== null && saved in TERMINAL_THEMES ? saved : DEFAULT_THEME
}

/**
 * Modal that prompts for the current 6-digit authenticator code when the server
 * requires TOTP before opening a terminal WebSocket. Auto-focuses the input and
 * only enables Connect once the code matches {@link TOTP_CODE_PATTERN}.
 */
function TotpModal(props: {
  error?: string
  onSubmit: (code: string) => void
  onCancel: () => void
}): React.ReactElement {
  const { error, onSubmit, onCancel } = props
  const [code, setCode] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  function submit(event: React.FormEvent): void {
    event.preventDefault()
    if (TOTP_CODE_PATTERN.test(code)) onSubmit(code)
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
        className="flex w-90 flex-col gap-3 rounded-xl border border-border bg-card p-6 shadow-2xl"
      >
        <h2 className="font-mono text-foreground text-sm">
          Authenticator code
        </h2>
        <p className="text-muted-foreground text-xs">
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
          onChange={(event: React.ChangeEvent<HTMLInputElement>): void =>
            setCode(event.target.value.replace(/\D/g, ''))
          }
          placeholder="123456"
          className="rounded border border-border bg-background px-3 py-2 text-center font-mono text-foreground text-sm tracking-widest focus:border-primary focus:outline-none"
        />
        {error && <p className="font-mono text-destructive text-xs">{error}</p>}
        <div className="mt-1 flex gap-2">
          <button
            type="submit"
            disabled={!TOTP_CODE_PATTERN.test(code)}
            className="flex-1 rounded bg-primary px-3 py-2 font-mono text-sm text-white transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Connect
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="rounded px-3 py-2 font-mono text-muted-foreground text-sm transition-colors hover:text-foreground"
          >
            Cancel
          </button>
        </div>
      </form>
    </div>
  )
}

/**
 * Renders the connect/disconnect control for the active terminal tab, switching
 * label and styling by connection state. The connected state doubles as the
 * disconnect button; its title reminds the user the PTY survives a disconnect
 * for reconnect.
 */
function ConnButton(props: {
  state: 'idle' | 'connecting' | 'connected' | 'disconnected'
  onConnect: () => void
  onDisconnect: () => void
}): React.ReactElement {
  const { state, onConnect, onDisconnect } = props
  if (state === 'connecting') {
    return (
      <span className="rounded border border-status-amber/30 bg-status-amber/10 px-2 py-0.5 font-mono text-status-amber text-xs">
        connecting…
      </span>
    )
  }
  if (state === 'connected') {
    return (
      <button
        type="button"
        onClick={onDisconnect}
        className="rounded border border-status-green/30 bg-status-green/10 px-2 py-0.5 font-mono text-status-green text-xs transition-colors hover:border-status-red/40 hover:bg-status-red/10 hover:text-destructive"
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
      className="rounded border border-primary/30 bg-primary/10 px-2 py-0.5 font-mono text-primary text-xs transition-colors hover:bg-primary/20"
    >
      ○ {state === 'disconnected' ? 'reconnect' : 'connect'}
    </button>
  )
}

/**
 * Renders the terminal's tab bar: one button per open PTY plus a "+" to spawn a
 * new one (capped at {@link MAX_TABS}). Each tab is labelled by its working
 * directory leaf, falling back to "Terminal N" before a cwd is known.
 */
function TabStrip(props: {
  tabs: readonly TerminalTab[]
  activeTabId: string
  onSelect: (id: string) => void
  onCreate: () => void
  onClose: (id: string) => void
}): React.ReactElement {
  const { tabs, activeTabId, onSelect, onCreate, onClose } = props
  return (
    <div className="flex items-center gap-1 overflow-x-auto border-border border-b bg-background px-3 py-1 font-mono text-xs">
      {tabs.map((tab, index) => {
        const isActive = tab.id === activeTabId
        const tabLabel =
          tab.cwd.length > 0 ? shortCwd(tab.cwd) : `Terminal ${index + 1}`
        return (
          <div
            key={tab.id}
            className={mergeClassNames(
              'flex shrink-0 items-center gap-2 rounded px-2 py-1',
              isActive
                ? 'bg-card text-foreground'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <button
              type="button"
              onClick={(): void => onSelect(tab.id)}
              className="max-w-56 truncate text-left"
              title={tab.cwd.length > 0 ? tab.cwd : `Terminal ${index + 1}`}
            >
              {tabLabel}
            </button>
            {tabs.length > 1 && (
              <button
                type="button"
                onClick={(event: React.MouseEvent): void => {
                  event.stopPropagation()
                  onClose(tab.id)
                }}
                className="text-muted-foreground transition-colors hover:text-destructive"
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
          className="shrink-0 rounded px-2 py-1 text-muted-foreground transition-colors hover:bg-card hover:text-foreground"
          title="New terminal"
        >
          +
        </button>
      )}
    </div>
  )
}

/**
 * Renders the /terminal screen: a multi-tab xterm.js front-end to server-side
 * PTYs over a WebSocket. Owns the tab list, the active tab, the colour theme,
 * and the connection lifecycle (including the optional TOTP gate). Tab and
 * session state is persisted to local storage so a reload reconnects to the same
 * PTYs (which the server keeps alive for ~10 minutes after a disconnect).
 */
function TerminalPage(): React.ReactElement {
  const containerRef = useRef<HTMLDivElement>(null)
  const wsRef = useRef<WebSocket | null>(null)
  const { command } = Route.useSearch()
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
  const pendingCmdRef = useRef<string | undefined>(command)
  const totpRef = useRef<string | null>(null)

  // Persist tabs + active selection. Cheap synchronous writes; no debounce
  // needed because edits are user-driven and infrequent.
  useEffect(() => {
    terminalTabs.set(tabs)
  }, [tabs])
  useEffect(() => {
    terminalActiveTabId.set(activeTabId)
  }, [activeTabId])

  const { data: termConfig } = useTerminalAuthMode()
  const authRequired = termConfig?.authMode === 'totp'

  const { data: projectData } = useTerminalProjectsList()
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
    const index = tabs.findIndex((tab) => tab.id === id)
    const nextActiveId =
      activeTabId === id
        ? (tabs[index - 1]?.id ?? tabs[index + 1]?.id)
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
    // Issue #155 — provision a placeholder row so the SessionStatsBar
    // poll has something to render between launch and the first user
    // message that creates the JSONL. Fire-and-forget; failure degrades
    // to the pre-P2 behaviour (one or two 404s until sync inserts the
    // row from JSONL).
    api
      .createSession({ id: newClaudeSessionId, cwd: targetCwd })
      .catch(() => {})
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
    const element = containerRef.current
    if (!element) return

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
    term.open(element)
    element.classList.add('xterm-host')

    // Deferred + idempotent fit: rAF breaks the ResizeObserver feedback loop
    // (fit→term.resize→container reflow→observer), and proposeDimensions lets
    // us skip no-op resizes that still trigger viewport refreshes.
    let rafId = 0
    const safeFit = (): void => {
      if (element.clientWidth === 0 || element.clientHeight === 0) return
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
    resizeObserver.observe(element)

    // Welcome text references the active tab's short sid; this is also what
    // keeps `activeTab.sid` a real (used) dep so the effect re-runs on switch.
    term.write(
      `\x1b[2;37m── ${shortId(activeTab.sid)}: click [Connect] to attach a shell ──\x1b[0m\r\n`,
    )
    term.focus()

    return (): void => {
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

    ws.addEventListener('message', (event) => {
      const data =
        typeof event.data === 'string'
          ? event.data
          : new TextDecoder().decode(new Uint8Array(event.data as ArrayBuffer))
      term.write(data)
    })

    let everOpened = false
    ws.addEventListener('open', () => {
      everOpened = true
    })
    ws.addEventListener('close', (event) => {
      if (!everOpened && authRequired) {
        setShouldConnect(false)
        setConnState('idle')
        setTotpModal({ open: true, error: "Code didn't verify — try again" })
      } else {
        setConnState('disconnected')
        term.write(
          `\r\n\x1b[2;37m[disconnected: ${event.reason || event.code}]\x1b[0m\r\n`,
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

    return (): void => {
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
    terminalColorTheme.set(themeName)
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
      // circular height resolution. Pin an explicit viewport-derived height
      // via the `h-terminal-pane` utility (defined in app.css).
      className="flex h-terminal-pane flex-col overflow-hidden bg-background"
    >
      {totpModal.open && (
        <TotpModal
          error={totpModal.error}
          onSubmit={submitTotp}
          onCancel={(): void => setTotpModal({ open: false })}
        />
      )}
      <div className="flex items-center justify-between gap-3 border-border border-b px-4 py-2 font-mono text-muted-foreground text-xs">
        <div className="flex items-center gap-3">
          <span>Terminal</span>
          <ConnButton
            state={connState}
            onConnect={connect}
            onDisconnect={disconnect}
          />
          {authRequired && (
            <span
              className="text-muted-foreground"
              title="TOTP required to connect"
            >
              🔒
            </span>
          )}
          <span className="text-muted-foreground">·</span>
          <label className="flex items-center gap-2">
            <span className="text-muted-foreground">start claude in:</span>
            <select
              value={activeTab.cwd}
              onChange={(event: React.ChangeEvent<HTMLSelectElement>): void =>
                sendCdToProject(event.target.value)
              }
              className="min-w-64 cursor-pointer rounded border border-border bg-card px-2 py-1 font-mono text-foreground text-xs hover:border-border focus:border-primary focus:outline-none disabled:opacity-50"
              disabled={projects.length === 0}
              title={connState !== 'connected' ? '(picking will connect)' : ''}
            >
              <option value="">— pick a project —</option>
              {projects.map((project) => (
                <option
                  key={project.cwd}
                  value={project.cwd}
                  title={project.cwd}
                >
                  {shortCwd(project.cwd)} ({project.session_count})
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2">
            <span className="text-muted-foreground">theme:</span>
            <select
              value={themeName}
              onChange={(event: React.ChangeEvent<HTMLSelectElement>): void =>
                setThemeName(event.target.value)
              }
              className="cursor-pointer rounded border border-border bg-card px-2 py-1 font-mono text-foreground text-xs hover:border-border focus:border-primary focus:outline-none"
            >
              {Object.keys(TERMINAL_THEMES).map((themeName) => (
                <option key={themeName} value={themeName}>
                  {themeName}
                </option>
              ))}
            </select>
          </label>
          <span className="text-muted-foreground">·</span>
          <span className="text-muted-foreground">
            session:{' '}
            <code className="text-muted-foreground">
              {shortId(activeTab.sid)}
            </code>
          </span>
          <button
            type="button"
            onClick={resetTerminal}
            className="text-muted-foreground transition-colors hover:text-destructive"
            title="Kill this tab's PTY and start fresh"
          >
            reset
          </button>
          <span className="text-muted-foreground">⌘C / ⌘V · OSC 52</span>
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
            label={tab.cwd.length > 0 ? shortCwd(tab.cwd) : undefined}
            isActive={tab.id === activeTab.id}
            onClick={
              tab.id === activeTab.id
                ? undefined
                : (): void => selectTab(tab.id)
            }
          />
        ))}
      </div>
    </div>
  )
}
