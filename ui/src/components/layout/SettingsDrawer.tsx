import { QRCodeSVG } from 'qrcode.react'
import { useCallback, useEffect, useState } from 'react'
import { Sheet } from '@/components/ui/Sheet'

interface TelegramStatus {
  enabled: boolean
  chat_id_masked: string | null
  webhook_url: string | null
  last_seen: string | null
}

interface PendingTotp {
  secret: string
  uri: string
}

function maskAge(ts: string | null) {
  if (!ts) return null
  const diff = Date.now() - new Date(ts).getTime()
  if (diff < 60_000) return 'just now'
  if (diff < 3600_000) return `${Math.floor(diff / 60_000)}m ago`
  return `${Math.floor(diff / 3600_000)}h ago`
}

function TerminalAccessSection({ open }: { open: boolean }) {
  const [configured, setConfigured] = useState<boolean | null>(null)
  const [pending, setPending] = useState<PendingTotp | null>(null)
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const refresh = useCallback(() => {
    fetch('/api/terminal/totp/status')
      .then((r) => r.json())
      .then((d: { configured: boolean }) => setConfigured(d.configured))
      .catch(() => setConfigured(null))
  }, [])

  useEffect(() => {
    if (open) refresh()
  }, [open, refresh])

  async function startSetup() {
    setBusy(true)
    setError(null)
    try {
      const r = await fetch('/api/terminal/totp/setup', { method: 'POST' })
      const data = (await r.json()) as PendingTotp
      setPending(data)
      setCode('')
    } catch {
      setError('setup failed')
    } finally {
      setBusy(false)
    }
  }

  async function confirm() {
    if (!(pending && /^\d{6}$/.test(code))) return
    setBusy(true)
    setError(null)
    try {
      const r = await fetch('/api/terminal/totp/confirm', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ secret: pending.secret, code }),
      })
      if (!r.ok) {
        const data = (await r.json().catch(() => ({}))) as { error?: string }
        setError(data.error ?? `verify failed (${r.status})`)
        return
      }
      setPending(null)
      setCode('')
      refresh()
    } finally {
      setBusy(false)
    }
  }

  async function disable() {
    if (
      !window.confirm(
        'Disable TOTP? Anyone with localhost access will be able to connect to the terminal again.',
      )
    )
      return
    setBusy(true)
    setError(null)
    try {
      await fetch('/api/terminal/totp/disable', { method: 'POST' })
      refresh()
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="mt-8">
      <h3 className="mb-3 font-semibold text-text-subtle text-xs uppercase tracking-widest">
        Terminal access
      </h3>

      {configured === null && <p className="text-text-dim text-xs">Loading…</p>}
      {configured !== null && pending && (
        <div className="space-y-3">
          <p className="text-text-dim text-xs">
            Scan with your authenticator (1Password / Authy / Google
            Authenticator), then confirm with the current 6-digit code.
          </p>
          <div className="flex items-start gap-3">
            <div className="rounded bg-white p-2">
              <QRCodeSVG value={pending.uri} size={120} level="M" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="mb-1 text-text-subtle text-xs">
                Or paste this secret:
              </p>
              <code className="block break-all rounded bg-surface-2 px-2 py-1 font-mono text-[10px] text-text">
                {pending.secret}
              </code>
            </div>
          </div>
          <div className="flex gap-2">
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              maxLength={6}
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="123456"
              className="flex-1 rounded border border-border bg-surface-2 px-3 py-2 text-center font-mono text-sm text-text tracking-widest focus:border-accent focus:outline-none"
            />
            <button
              type="button"
              onClick={confirm}
              disabled={busy || !/^\d{6}$/.test(code)}
              className="rounded bg-accent px-3 py-2 font-mono text-white text-xs transition-colors hover:bg-accent/90 disabled:opacity-40"
            >
              {busy ? '...' : 'Confirm'}
            </button>
            <button
              type="button"
              onClick={() => {
                setPending(null)
                setCode('')
                setError(null)
              }}
              disabled={busy}
              className="px-3 py-2 font-mono text-text-subtle text-xs transition-colors hover:text-text"
            >
              Cancel
            </button>
          </div>
          {error && (
            <p className="font-mono text-status-red text-xs">{error}</p>
          )}
        </div>
      )}
      {configured !== null && !pending && configured && (
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-text-subtle">TOTP</span>
            <span className="font-mono text-status-green">● enabled</span>
          </div>
          <p className="text-text-dim text-xs">
            Connecting to the embedded terminal requires a 6-digit code from
            your authenticator.
          </p>
          <button
            type="button"
            onClick={disable}
            disabled={busy}
            className="rounded-lg border border-status-red/30 bg-status-red/10 px-3 py-1.5 text-status-red text-xs transition-colors hover:bg-status-red/20 disabled:opacity-50"
          >
            {busy ? '...' : 'Disable TOTP'}
          </button>
        </div>
      )}
      {configured !== null && !pending && !configured && (
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-text-subtle">TOTP</span>
            <span className="font-mono text-text-subtle">○ disabled</span>
          </div>
          <p className="text-text-dim text-xs">
            Embedded terminal connects with no auth. Anyone with localhost
            access (other processes, browser tabs) can spawn a shell.
          </p>
          <button
            type="button"
            onClick={startSetup}
            disabled={busy}
            className="rounded-lg border border-accent/40 bg-accent/10 px-3 py-1.5 text-accent text-xs transition-colors hover:bg-accent/20 disabled:opacity-50"
          >
            {busy ? '...' : 'Enable TOTP'}
          </button>
          {error && (
            <p className="font-mono text-status-red text-xs">{error}</p>
          )}
        </div>
      )}
    </section>
  )
}

export function SettingsDrawer({
  open,
  onClose,
}: {
  open: boolean
  onClose: () => void
}) {
  const [tg, setTg] = useState<TelegramStatus | null>(null)
  const [testStatus, setTestStatus] = useState<
    'idle' | 'sending' | 'ok' | 'err'
  >('idle')
  const [disabling, setDisabling] = useState(false)

  useEffect(() => {
    if (!open) return
    fetch('/api/telegram/status')
      .then((r) => r.json())
      .then(setTg)
      .catch(() => setTg(null))
  }, [open])

  async function sendTest() {
    setTestStatus('sending')
    try {
      const r = await fetch('/api/telegram/test', { method: 'POST' })
      setTestStatus(r.ok ? 'ok' : 'err')
    } catch {
      setTestStatus('err')
    }
    setTimeout(() => setTestStatus('idle'), 3000)
  }

  async function disable() {
    setDisabling(true)
    try {
      await fetch('/api/telegram/disable', { method: 'POST' })
      setTg((prev) =>
        prev ? { ...prev, enabled: false, chat_id_masked: null } : null,
      )
    } finally {
      setDisabling(false)
    }
  }

  return (
    <Sheet open={open} onClose={onClose} title="Settings">
      <section>
        <h3 className="mb-3 font-semibold text-text-subtle text-xs uppercase tracking-widest">
          Telegram
        </h3>
        {!tg && <p className="text-text-dim text-xs">Loading…</p>}
        {tg && !tg.enabled && (
          <p className="text-text-dim text-xs">
            Not configured. Run{' '}
            <code className="rounded bg-surface-2 px-1 font-mono">
              cc setup-telegram
            </code>{' '}
            to enable.
          </p>
        )}
        {tg?.enabled && (
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="text-text-subtle">Chat ID</span>
              <span className="font-mono text-text">
                {tg.chat_id_masked ?? '—'}
              </span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-text-subtle">Mode</span>
              <span className="font-mono text-text">
                {tg.webhook_url ? 'webhook' : 'long-poll'}
              </span>
            </div>
            {tg.last_seen && (
              <div className="flex items-center justify-between text-xs">
                <span className="text-text-subtle">Last seen</span>
                <span className="font-mono text-text">
                  {maskAge(tg.last_seen)}
                </span>
              </div>
            )}
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={sendTest}
                disabled={testStatus === 'sending'}
                className="flex-1 rounded-lg border border-border px-3 py-1.5 text-text-dim text-xs transition-colors hover:bg-surface-2 hover:text-text disabled:opacity-50"
              >
                {testStatus === 'sending' && 'Sending…'}
                {testStatus === 'ok' && 'Sent ✓'}
                {testStatus === 'err' && 'Failed ✗'}
                {testStatus === 'idle' && 'Send test message'}
              </button>
              <button
                type="button"
                onClick={disable}
                disabled={disabling}
                className="rounded-lg border border-status-red/30 bg-status-red/10 px-3 py-1.5 text-status-red text-xs transition-colors hover:bg-status-red/20 disabled:opacity-50"
              >
                {disabling ? 'Disabling…' : 'Disable'}
              </button>
            </div>
          </div>
        )}
      </section>
      <TerminalAccessSection open={open} />
    </Sheet>
  )
}
