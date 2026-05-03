import { QRCodeSVG } from 'qrcode.react'
import { useCallback, useEffect, useState } from 'react'
import { z } from 'zod'
import { Sheet } from '@/components/ui/Sheet'

const TOTP_CODE_PATTERN = /^\d{6}$/

const PendingTotpSchema = z.object({ secret: z.string(), uri: z.string() })
const TotpStatusSchema = z.object({ configured: z.boolean() })
const TotpErrorSchema = z.object({ error: z.string().optional() })

type PendingTotp = z.infer<typeof PendingTotpSchema>

function TerminalAccessSection({ open }: { open: boolean }) {
  const [configured, setConfigured] = useState<boolean | null>(null)
  const [pending, setPending] = useState<PendingTotp | null>(null)
  const [totpCode, setTotpCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [isBusy, setIsBusy] = useState(false)

  const refresh = useCallback(() => {
    fetch('/api/terminal/totp/status')
      .then((r) => r.json())
      .then((data) => {
        const parsed = TotpStatusSchema.safeParse(data)
        setConfigured(parsed.success ? parsed.data.configured : null)
      })
      .catch(() => setConfigured(null))
  }, [])

  useEffect(() => {
    if (open) refresh()
  }, [open, refresh])

  async function startSetup() {
    setIsBusy(true)
    setError(null)
    try {
      const response = await fetch('/api/terminal/totp/setup', {
        method: 'POST',
      })
      const data = PendingTotpSchema.parse(await response.json())
      setPending(data)
      setTotpCode('')
    } catch {
      setError('setup failed')
    } finally {
      setIsBusy(false)
    }
  }

  async function confirm() {
    if (!(pending && TOTP_CODE_PATTERN.test(totpCode))) return
    setIsBusy(true)
    setError(null)
    try {
      const response = await fetch('/api/terminal/totp/confirm', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ secret: pending.secret, code: totpCode }),
      })
      if (!response.ok) {
        const raw = await response.json().catch(() => ({}))
        const parsed = TotpErrorSchema.safeParse(raw)
        setError(
          parsed.success && parsed.data.error
            ? parsed.data.error
            : `verify failed (${response.status})`,
        )
        return
      }
      setPending(null)
      setTotpCode('')
      refresh()
    } finally {
      setIsBusy(false)
    }
  }

  async function disable() {
    if (
      !window.confirm(
        'Disable TOTP? Anyone with localhost access will be able to connect to the terminal again.',
      )
    )
      return
    setIsBusy(true)
    setError(null)
    try {
      await fetch('/api/terminal/totp/disable', { method: 'POST' })
      refresh()
    } finally {
      setIsBusy(false)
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
              value={totpCode}
              onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))}
              maxLength={6}
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="123456"
              className="flex-1 rounded border border-border bg-surface-2 px-3 py-2 text-center font-mono text-sm text-text tracking-widest focus:border-accent focus:outline-none"
            />
            <button
              type="button"
              onClick={confirm}
              disabled={isBusy || !TOTP_CODE_PATTERN.test(totpCode)}
              className="rounded bg-accent px-3 py-2 font-mono text-white text-xs transition-colors hover:bg-accent/90 disabled:opacity-40"
            >
              {isBusy ? '...' : 'Confirm'}
            </button>
            <button
              type="button"
              onClick={() => {
                setPending(null)
                setTotpCode('')
                setError(null)
              }}
              disabled={isBusy}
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
            disabled={isBusy}
            className="rounded-lg border border-status-red/30 bg-status-red/10 px-3 py-1.5 text-status-red text-xs transition-colors hover:bg-status-red/20 disabled:opacity-50"
          >
            {isBusy ? '...' : 'Disable TOTP'}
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
            disabled={isBusy}
            className="rounded-lg border border-accent/40 bg-accent/10 px-3 py-1.5 text-accent text-xs transition-colors hover:bg-accent/20 disabled:opacity-50"
          >
            {isBusy ? '...' : 'Enable TOTP'}
          </button>
          {error && (
            <p className="font-mono text-status-red text-xs">{error}</p>
          )}
        </div>
      )}
    </section>
  )
}

/**
 * Slide-in settings drawer wrapping the terminal TOTP configuration section.
 * Delegates open/close state to the caller via {@link Sheet}.
 */
export function SettingsDrawer({
  open,
  onClose,
}: {
  open: boolean
  onClose: () => void
}) {
  return (
    <Sheet open={open} onClose={onClose} title="Settings">
      <TerminalAccessSection open={open} />
    </Sheet>
  )
}
