import { useQueryClient } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { QRCodeSVG } from 'qrcode.react'
import { useCallback, useEffect, useState } from 'react'
import { CollapsibleSection } from '@/components/ui/CollapsibleSection'
import { Input } from '@/components/ui/Input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/Select'
import { Textarea } from '@/components/ui/Textarea'
import {
  useAccounts,
  useLoggingConfig,
  useTerminalConfig,
} from '@/hooks/useQueries'
import { api } from '@/lib/api'
import { TERMINAL_THEMES } from '@/lib/terminal-themes'

export const Route = createFileRoute('/config')({
  component: ConfigPage,
})

const THEME_KEY = 'cc-terminal-theme'
const TOTP_CODE_PATTERN = /^\d{6}$/
const TOTP_SESSION_TOKEN_KEY = 'cc-totp-session-token'
const TOTP_SESSION_EXPIRES_KEY = 'cc-totp-session-expires'

// ─── Terminal Settings ────────────────────────────────────────────────────────

type TotpSetupState = 'idle' | 'scanning' | 'confirmed'

interface PendingTotp {
  secret: string
  uri: string
}

function TotpSection({
  totpEnabled,
  onToggle,
}: {
  totpEnabled: boolean
  onToggle: () => void
}) {
  const [setupState, setSetupState] = useState<TotpSetupState>('idle')
  const [pending, setPending] = useState<PendingTotp | null>(null)
  const [totpCode, setTotpCode] = useState('')
  const [isBusy, setIsBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function startSetup() {
    setIsBusy(true)
    setError(null)
    try {
      const data = await api.totpSetup()
      setPending(data)
      setSetupState('scanning')
      setTotpCode('')
    } catch {
      setError('Setup failed — check server logs')
    } finally {
      setIsBusy(false)
    }
  }

  async function confirmSetup() {
    if (!(pending && TOTP_CODE_PATTERN.test(totpCode))) return
    setIsBusy(true)
    setError(null)
    try {
      await api.totpConfirm(pending.secret, totpCode)
      setSetupState('confirmed')
      setPending(null)
      setTotpCode('')
      onToggle()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Confirmation failed')
    } finally {
      setIsBusy(false)
    }
  }

  function cancelSetup() {
    setSetupState('idle')
    setPending(null)
    setTotpCode('')
    setError(null)
  }

  async function disableTotp() {
    if (
      !window.confirm(
        'Disable TOTP? Anyone with localhost access will be able to connect to the terminal.',
      )
    )
      return
    setIsBusy(true)
    setError(null)
    try {
      await api.totpDisable()
      localStorage.removeItem(TOTP_SESSION_TOKEN_KEY)
      localStorage.removeItem(TOTP_SESSION_EXPIRES_KEY)
      onToggle()
    } catch {
      setError('Failed to disable TOTP')
    } finally {
      setIsBusy(false)
    }
  }

  if (!totpEnabled && setupState === 'idle') {
    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className="text-muted-foreground">TOTP</span>
          <span className="font-mono text-muted-foreground">○ disabled</span>
        </div>
        <p className="text-muted-foreground text-xs">
          Terminal connects with no auth. Anyone with localhost access can spawn
          a shell.
        </p>
        <button
          type="button"
          onClick={startSetup}
          disabled={isBusy}
          className="rounded-lg border border-primary/40 bg-primary/10 px-3 py-1.5 text-primary text-xs transition-colors hover:bg-primary/20 disabled:opacity-50"
        >
          {isBusy ? '…' : 'Enable TOTP'}
        </button>
        {error && <p className="font-mono text-status-red text-xs">{error}</p>}
      </div>
    )
  }

  if (setupState === 'scanning' && pending) {
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between text-xs">
          <span className="text-muted-foreground">TOTP</span>
          <span className="font-mono text-status-amber">● setting up</span>
        </div>
        <p className="text-muted-foreground text-xs">
          Scan with your authenticator, then confirm with the current 6-digit
          code.
        </p>
        <div className="flex items-start gap-3">
          <div className="rounded bg-white p-2">
            <QRCodeSVG value={pending.uri} size={120} level="M" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="mb-1 text-muted-foreground text-xs">
              Or paste this secret:
            </p>
            <code className="block break-all rounded bg-muted px-2 py-1 font-mono text-xs text-foreground">
              {pending.secret}
            </code>
          </div>
        </div>
        <div className="flex gap-2">
          <Input
            value={totpCode}
            onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))}
            maxLength={6}
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="123456"
            className="flex-1 text-center font-mono tracking-widest"
          />
          <button
            type="button"
            onClick={confirmSetup}
            disabled={isBusy || !TOTP_CODE_PATTERN.test(totpCode)}
            className="rounded bg-primary px-3 py-2 font-mono text-white text-xs transition-colors hover:bg-primary/90 disabled:opacity-40"
          >
            {isBusy ? '…' : 'Confirm'}
          </button>
          <button
            type="button"
            onClick={cancelSetup}
            disabled={isBusy}
            className="px-3 py-2 font-mono text-muted-foreground text-xs transition-colors hover:text-foreground"
          >
            Cancel
          </button>
        </div>
        {error && <p className="font-mono text-status-red text-xs">{error}</p>}
      </div>
    )
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-xs">
        <span className="text-muted-foreground">TOTP</span>
        <span className="font-mono text-status-green">● enabled</span>
      </div>
      <p className="text-muted-foreground text-xs">
        Terminal connections require a 6-digit code from your authenticator.
      </p>
      <button
        type="button"
        onClick={disableTotp}
        disabled={isBusy}
        className="rounded-lg border border-status-red/30 bg-status-red/10 px-3 py-1.5 text-status-red text-xs transition-colors hover:bg-status-red/20 disabled:opacity-50"
      >
        {isBusy ? '…' : 'Disable TOTP'}
      </button>
      {error && <p className="font-mono text-status-red text-xs">{error}</p>}
    </div>
  )
}

function TerminalSettingsSection() {
  const queryClient = useQueryClient()
  const { data: terminalConfig, isLoading } = useTerminalConfig()

  const [theme, setTheme] = useState<string>(() => {
    return localStorage.getItem(THEME_KEY) ?? 'Dashboard'
  })
  const [sessionDurationMinutes, setSessionDurationMinutes] = useState<number>(
    terminalConfig?.sessionDurationMinutes ?? 60,
  )
  const [corsOrigins, setCorsOrigins] = useState<string>(
    terminalConfig?.corsOrigins ?? '*',
  )
  const [isSaving, setIsSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [savedOk, setSavedOk] = useState(false)

  useEffect(() => {
    if (terminalConfig) {
      setSessionDurationMinutes(terminalConfig.sessionDurationMinutes)
      setCorsOrigins(terminalConfig.corsOrigins)
    }
  }, [terminalConfig])

  function handleThemeChange(themeName: string) {
    setTheme(themeName)
    localStorage.setItem(THEME_KEY, themeName)
  }

  async function saveSettings() {
    setIsSaving(true)
    setSaveError(null)
    setSavedOk(false)
    try {
      await api.saveTerminalConfig({ sessionDurationMinutes, corsOrigins })
      await queryClient.invalidateQueries({ queryKey: ['terminalConfig'] })
      setSavedOk(true)
      setTimeout(() => setSavedOk(false), 2000)
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Save failed')
    } finally {
      setIsSaving(false)
    }
  }

  const handleTotpToggle = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ['terminalConfig'] })
  }, [queryClient])

  if (isLoading) {
    return <p className="text-muted-foreground text-xs">Loading…</p>
  }

  return (
    <div className="space-y-6">
      <TotpSection
        totpEnabled={terminalConfig?.totpEnabled ?? false}
        onToggle={handleTotpToggle}
      />

      {terminalConfig?.totpEnabled && (
        <div className="space-y-1.5">
          <label
            htmlFor="session-duration"
            className="text-muted-foreground text-xs"
          >
            Verification session duration (minutes)
          </label>
          <p className="text-muted-foreground text-xs">
            After a successful TOTP verification, reconnecting within this
            window skips the code prompt.
          </p>
          <Input
            id="session-duration"
            type="number"
            min={1}
            max={10080}
            value={sessionDurationMinutes}
            onChange={(e) =>
              setSessionDurationMinutes(Number(e.target.value) || 60)
            }
            className="w-32"
          />
        </div>
      )}

      <div className="space-y-1.5">
        <label
          htmlFor="terminal-theme"
          className="text-muted-foreground text-xs"
        >
          Terminal theme
        </label>
        <Select value={theme} onValueChange={handleThemeChange}>
          <SelectTrigger id="terminal-theme">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.keys(TERMINAL_THEMES).map((name) => (
              <SelectItem key={name} value={name}>
                {name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-muted-foreground text-xs">
          Takes effect immediately on the terminal page.
        </p>
      </div>

      <div className="space-y-1.5">
        <label htmlFor="cors-origins" className="text-muted-foreground text-xs">
          CORS allow-origin
        </label>
        <p className="text-muted-foreground text-xs">
          Controls which origins the server accepts. Use <code>*</code> for any
          origin, or comma-separated values for a specific allow-list.
        </p>
        <Input
          id="cors-origins"
          type="text"
          value={corsOrigins}
          onChange={(e) => setCorsOrigins(e.target.value)}
          placeholder="*"
          className="max-w-sm"
        />
      </div>

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={saveSettings}
          disabled={isSaving}
          className="rounded-lg bg-primary px-4 py-1.5 text-sm text-white transition-colors hover:bg-primary/90 disabled:opacity-50"
        >
          {isSaving ? 'Saving…' : 'Save'}
        </button>
        {savedOk && (
          <span className="font-mono text-status-green text-xs">Saved</span>
        )}
        {saveError && (
          <span className="font-mono text-status-red text-xs">{saveError}</span>
        )}
      </div>
    </div>
  )
}

// ─── Account Management ───────────────────────────────────────────────────────

interface ImportModalProps {
  onClose: () => void
  onImported: () => void
}

function ImportSessionModal({ onClose, onImported }: ImportModalProps) {
  const [accountId, setAccountId] = useState('')
  const [identifier, setIdentifier] = useState('')
  const [username, setUsername] = useState('')
  const [description, setDescription] = useState('')
  const [credentialsJson, setCredentialsJson] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const SAFE_ID_PATTERN = /^[a-zA-Z0-9_-]+$/

  async function submit() {
    setError(null)

    if (!SAFE_ID_PATTERN.test(accountId)) {
      setError('ID must be alphanumeric with hyphens/underscores only')
      return
    }
    if (!identifier.trim()) {
      setError('Identifier is required')
      return
    }
    try {
      JSON.parse(credentialsJson)
    } catch {
      setError('Credentials must be valid JSON')
      return
    }

    setIsSubmitting(true)
    try {
      await api.importAccount({
        id: accountId,
        identifier: identifier.trim(),
        username: username.trim(),
        description: description.trim(),
        credentials: credentialsJson,
      })
      onImported()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: backdrop dismiss is supplementary to the Cancel button
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm"
      onClick={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
    >
      <div className="w-full max-w-lg rounded-xl border border-border bg-card p-6 shadow-xl">
        <h2 className="mb-4 font-semibold text-sm text-foreground">
          Import Session
        </h2>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label
                htmlFor="import-id"
                className="text-muted-foreground text-xs"
              >
                ID <span className="text-status-red">*</span>
              </label>
              <Input
                id="import-id"
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                placeholder="work-account"
              />
            </div>
            <div className="space-y-1">
              <label
                htmlFor="import-identifier"
                className="text-muted-foreground text-xs"
              >
                Identifier <span className="text-status-red">*</span>
              </label>
              <Input
                id="import-identifier"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="user@example.com"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label
                htmlFor="import-username"
                className="text-muted-foreground text-xs"
              >
                Username
              </label>
              <Input
                id="import-username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Jane Doe"
              />
            </div>
            <div className="space-y-1">
              <label
                htmlFor="import-description"
                className="text-muted-foreground text-xs"
              >
                Description
              </label>
              <Input
                id="import-description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Work account"
              />
            </div>
          </div>
          <div className="space-y-1">
            <label
              htmlFor="import-credentials"
              className="text-muted-foreground text-xs"
            >
              Credentials JSON <span className="text-status-red">*</span>
            </label>
            <Textarea
              id="import-credentials"
              value={credentialsJson}
              onChange={(e) => setCredentialsJson(e.target.value)}
              rows={6}
              placeholder='{"claudeAiOauth":{"accessToken":"..."}}'
              className="font-mono text-xs"
            />
          </div>
          {error && (
            <p className="font-mono text-status-red text-xs">{error}</p>
          )}
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="rounded-lg px-4 py-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={isSubmitting}
            className="rounded-lg bg-primary px-4 py-1.5 text-sm text-white transition-colors hover:bg-primary/90 disabled:opacity-50"
          >
            {isSubmitting ? 'Importing…' : 'Import'}
          </button>
        </div>
      </div>
    </div>
  )
}

interface EditAccountModalProps {
  account: {
    id: string
    identifier: string
    username: string
    description: string
  }
  onClose: () => void
  onSaved: () => void
}

function EditAccountModal({
  account,
  onClose,
  onSaved,
}: EditAccountModalProps) {
  const [identifier, setIdentifier] = useState(account.identifier)
  const [username, setUsername] = useState(account.username)
  const [description, setDescription] = useState(account.description)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit() {
    if (!identifier.trim()) {
      setError('Identifier is required')
      return
    }
    setError(null)
    setIsSubmitting(true)
    try {
      await api.patchAccount(account.id, {
        identifier: identifier.trim(),
        username: username.trim(),
        description: description.trim(),
      })
      onSaved()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: backdrop dismiss is supplementary to the Cancel button
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm"
      onClick={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
    >
      <div className="w-full max-w-lg rounded-xl border border-border bg-card p-6 shadow-xl">
        <h2 className="mb-1 font-semibold text-sm text-foreground">
          Edit Account
        </h2>
        <p className="mb-4 font-mono text-muted-foreground text-xs">
          {account.id}
        </p>
        <div className="space-y-3">
          <div className="space-y-1">
            <label
              htmlFor="edit-identifier"
              className="text-muted-foreground text-xs"
            >
              Identifier <span className="text-status-red">*</span>
            </label>
            <Input
              id="edit-identifier"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="user@example.com"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label
                htmlFor="edit-username"
                className="text-muted-foreground text-xs"
              >
                Username
              </label>
              <Input
                id="edit-username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Jane Doe"
              />
            </div>
            <div className="space-y-1">
              <label
                htmlFor="edit-description"
                className="text-muted-foreground text-xs"
              >
                Description
              </label>
              <Input
                id="edit-description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Work account"
              />
            </div>
          </div>
          {error && (
            <p className="font-mono text-status-red text-xs">{error}</p>
          )}
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="rounded-lg px-4 py-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={isSubmitting}
            className="rounded-lg bg-primary px-4 py-1.5 text-sm text-white transition-colors hover:bg-primary/90 disabled:opacity-50"
          >
            {isSubmitting ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  )
}

function AccountsSection() {
  const queryClient = useQueryClient()
  const { data: accountsData, isLoading } = useAccounts()
  const [showImportModal, setShowImportModal] = useState(false)
  const [editingAccount, setEditingAccount] = useState<{
    id: string
    identifier: string
    username: string
    description: string
  } | null>(null)
  const [switchingId, setSwitchingId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  async function handleSwitch(id: string) {
    setSwitchingId(id)
    setActionError(null)
    try {
      await api.switchAccount(id)
      await queryClient.invalidateQueries({ queryKey: ['accounts'] })
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Switch failed')
    } finally {
      setSwitchingId(null)
    }
  }

  async function handleDelete(id: string, identifier: string) {
    if (
      !window.confirm(
        `Delete account "${identifier}" (${id})? This cannot be undone.`,
      )
    )
      return
    setDeletingId(id)
    setActionError(null)
    try {
      await api.deleteAccount(id)
      await queryClient.invalidateQueries({ queryKey: ['accounts'] })
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Delete failed')
    } finally {
      setDeletingId(null)
    }
  }

  function handleImported() {
    setShowImportModal(false)
    queryClient.invalidateQueries({ queryKey: ['accounts'] })
  }

  function handleSaved() {
    setEditingAccount(null)
    queryClient.invalidateQueries({ queryKey: ['accounts'] })
  }

  if (isLoading) {
    return <p className="text-muted-foreground text-xs">Loading…</p>
  }

  const accounts = accountsData?.accounts ?? []

  return (
    <div className="space-y-4">
      {!accountsData?.available && (
        <p className="text-muted-foreground text-xs">
          No accounts directory found at <code>~/.claude-switch</code>. Import a
          session to create it.
        </p>
      )}

      {accounts.length > 0 && (
        <div className="overflow-hidden rounded-lg border border-border">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-border border-b text-left text-muted-foreground">
                <th className="px-4 py-2 font-medium">Account</th>
                <th className="px-4 py-2 font-medium">Identifier</th>
                <th className="px-4 py-2 font-medium">Last used</th>
                <th className="px-4 py-2 font-medium">Status</th>
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody>
              {accounts.map((account) => (
                <tr
                  key={account.id}
                  className="border-border border-b last:border-0 hover:bg-muted"
                >
                  <td className="px-4 py-2.5">
                    <div className="font-mono text-foreground">
                      {account.id}
                    </div>
                    {account.username && (
                      <div className="text-muted-foreground">
                        {account.username}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-muted-foreground">
                    {account.identifier}
                  </td>
                  <td className="px-4 py-2.5 text-muted-foreground">
                    {account.lastUsed
                      ? new Date(account.lastUsed).toLocaleDateString()
                      : '—'}
                  </td>
                  <td className="px-4 py-2.5">
                    {account.isActive ? (
                      <span className="font-mono text-status-green">
                        ● active
                      </span>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="flex items-center justify-end gap-2">
                      {!account.isActive && (
                        <button
                          type="button"
                          onClick={() => handleSwitch(account.id)}
                          disabled={switchingId === account.id}
                          className="rounded border border-border px-2 py-1 text-muted-foreground text-xs transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
                        >
                          {switchingId === account.id ? '…' : 'Switch'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          setEditingAccount({
                            id: account.id,
                            identifier: account.identifier,
                            username: account.username,
                            description: account.description,
                          })
                        }
                        className="rounded border border-border px-2 py-1 text-muted-foreground text-xs transition-colors hover:bg-muted hover:text-foreground"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleDelete(account.id, account.identifier)
                        }
                        disabled={deletingId === account.id}
                        className="rounded border border-status-red/20 px-2 py-1 text-status-red text-xs transition-colors hover:bg-status-red/10 disabled:opacity-50"
                      >
                        {deletingId === account.id ? '…' : 'Delete'}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {actionError && (
        <p className="font-mono text-status-red text-xs">{actionError}</p>
      )}

      <button
        type="button"
        onClick={() => setShowImportModal(true)}
        className="rounded-lg border border-primary/40 bg-primary/10 px-4 py-1.5 text-primary text-xs transition-colors hover:bg-primary/20"
      >
        Import Session
      </button>

      {showImportModal && (
        <ImportSessionModal
          onClose={() => setShowImportModal(false)}
          onImported={handleImported}
        />
      )}

      {editingAccount !== null && (
        <EditAccountModal
          account={editingAccount}
          onClose={() => setEditingAccount(null)}
          onSaved={handleSaved}
        />
      )}
    </div>
  )
}

// ─── Logging Settings ─────────────────────────────────────────────────────────

function LoggingSettingsSection() {
  const queryClient = useQueryClient()
  const { data: loggingConfig, isLoading } = useLoggingConfig()

  const [debugEnabled, setDebugEnabled] = useState<boolean>(
    loggingConfig?.debugEnabled ?? false,
  )
  const [filePath, setFilePath] = useState<string>(
    loggingConfig?.filePath ?? '',
  )
  const [isSaving, setIsSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [savedOk, setSavedOk] = useState(false)

  useEffect(() => {
    if (loggingConfig) {
      setDebugEnabled(loggingConfig.debugEnabled)
      setFilePath(loggingConfig.filePath ?? '')
    }
  }, [loggingConfig])

  async function saveSettings() {
    setIsSaving(true)
    setSaveError(null)
    setSavedOk(false)
    try {
      await api.saveLoggingConfig({
        debugEnabled,
        filePath: filePath.trim() === '' ? null : filePath.trim(),
      })
      await queryClient.invalidateQueries({ queryKey: ['loggingConfig'] })
      setSavedOk(true)
      setTimeout(() => setSavedOk(false), 2000)
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Save failed')
    } finally {
      setIsSaving(false)
    }
  }

  if (isLoading) {
    return <p className="text-muted-foreground text-xs">Loading…</p>
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <label className="flex cursor-pointer items-center gap-3">
          <input
            type="checkbox"
            checked={debugEnabled}
            onChange={(e) => setDebugEnabled(e.target.checked)}
            className="h-4 w-4 rounded border-border primary-primary"
          />
          <span className="text-sm text-foreground">Debug mode</span>
        </label>
        <p className="text-muted-foreground text-xs">
          Logs raw OTLP payloads at debug level on every ingest. Takes effect
          immediately — no restart required.
        </p>
      </div>

      <div className="space-y-1.5">
        <label
          htmlFor="log-file-path"
          className="text-muted-foreground text-xs"
        >
          Log file path
        </label>
        <p className="text-muted-foreground text-xs">
          File path to write structured NDJSON logs (in addition to stdout). Can
          be a directory — server appends{' '}
          <code className="font-mono">/server.log</code> automatically. Takes
          effect on next server restart.
        </p>
        <Input
          id="log-file-path"
          type="text"
          value={filePath}
          onChange={(e) => setFilePath(e.target.value)}
          placeholder="/home/user/.magpie/logs/server.log"
          className="max-w-md font-mono"
        />
      </div>

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={saveSettings}
          disabled={isSaving}
          className="rounded-lg border border-primary/40 bg-primary/10 px-4 py-1.5 text-primary text-xs transition-colors hover:bg-primary/20 disabled:opacity-50"
        >
          {isSaving ? 'Saving…' : 'Save'}
        </button>
        {savedOk && (
          <span className="font-mono text-status-green text-xs">Saved</span>
        )}
        {saveError && (
          <span className="font-mono text-status-red text-xs">{saveError}</span>
        )}
      </div>
    </div>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

function ConfigPage() {
  return (
    <div className="mx-auto max-w-3xl px-6 py-8">
      <h1 className="mb-6 font-semibold text-foreground text-xl">Config</h1>

      <CollapsibleSection id="config-terminal" title="Terminal Settings">
        <TerminalSettingsSection />
      </CollapsibleSection>

      <CollapsibleSection id="config-logging" title="Logging">
        <LoggingSettingsSection />
      </CollapsibleSection>

      <CollapsibleSection id="config-accounts" title="Accounts">
        <AccountsSection />
      </CollapsibleSection>
    </div>
  )
}
