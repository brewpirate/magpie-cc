import { type QueryClient, useQueryClient } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { QRCodeSVG } from 'qrcode.react'
import type React from 'react'
import { useCallback, useEffect, useState } from 'react'
import { CollapsibleSection } from '@/components/ui/CollapsibleSection'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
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
  useDeleteAccount,
  useImportAccount,
  useLoggingConfig,
  useOpsConfig,
  usePatchAccount,
  useSwitchAccount,
  useTerminalConfig,
} from '@/hooks/useQueries'
import { api } from '@/lib/api'
import {
  ANTHROPIC_RATE_DEFAULT_PER_MIN,
  ANTHROPIC_USAGE_CACHE_TTL_DEFAULT_MS,
  type OpsConfig,
  REFRESH_BUCKET_DEFAULTS_MS,
  REFRESH_BUCKETS,
  type RefreshBucket,
  SERVER_TASK_DEFAULTS_MS,
  SERVER_TASK_KEYS,
  type ServerTaskKey,
} from '@/lib/schemas'
import {
  terminalColorTheme,
  totpSessionExpires,
  totpSessionToken,
} from '@/lib/storage-keys'
import { DEFAULT_THEME, TERMINAL_THEMES } from '@/lib/terminal-themes'
import { TOTP_CODE_PATTERN } from '@/lib/totp'

export const Route = createFileRoute('/config')({
  component: ConfigPage,
})

/** How long the "saved" confirmation flashes before clearing, in milliseconds. */
const SAVE_FLASH_MS = 2000

/**
 * Runs a config-save form's full lifecycle: flip into the saving state,
 * clear any prior error/success, run the `save` work, invalidate the cache
 * `queryKey` so the UI re-reads the persisted value, flash the success flag,
 * and on any failure surface a message — always clearing the saving flag.
 *
 * Both the terminal-settings and logging-settings `saveSettings` handlers ran
 * this identical try/catch/finally around their one differing API call. The
 * lifecycle is shared knowledge (how a save reports progress/success/failure
 * to the form), so it lives here once; each caller passes only the `save`
 * work, the `queryKey` to invalidate, and its own state setters.
 *
 * @param opts.queryClient - The query client whose cache entry to invalidate
 * @param opts.queryKey - Cache key to invalidate after a successful save
 * @param opts.save - The actual persistence call to await
 * @param opts.setIsSaving - Setter for the in-flight flag
 * @param opts.setSaveError - Setter for the error message (null clears it)
 * @param opts.setSavedOk - Setter for the success flag
 */
async function runSaveLifecycle(opts: {
  queryClient: QueryClient
  queryKey: readonly unknown[]
  // Returns the API call's promise; the resolved value is ignored, so any
  // shape is accepted (the save endpoints return `{ ok: boolean }`).
  save: () => Promise<unknown>
  setIsSaving: (saving: boolean) => void
  setSaveError: (message: string | null) => void
  setSavedOk: (ok: boolean) => void
}): Promise<void> {
  const { queryClient, queryKey, save, setIsSaving, setSaveError, setSavedOk } =
    opts
  setIsSaving(true)
  setSaveError(null)
  setSavedOk(false)
  try {
    await save()
    await queryClient.invalidateQueries({ queryKey })
    setSavedOk(true)
    setTimeout(() => setSavedOk(false), SAVE_FLASH_MS)
  } catch (err) {
    setSaveError(err instanceof Error ? err.message : 'Save failed')
  } finally {
    setIsSaving(false)
  }
}

// ─── Terminal Settings ────────────────────────────────────────────────────────

/** Stage of the TOTP enrolment flow: not started, showing the QR/secret to
 *  scan, or awaiting code confirmation. Drives which UI {@link TotpSection} shows. */
type TotpSetupState = 'idle' | 'scanning' | 'confirmed'

/** The freshly generated TOTP secret and its provisioning URI, held only
 *  during enrolment until the user confirms a code. */
interface PendingTotp {
  secret: string
  uri: string
}

/**
 * Renders the two-factor (TOTP) settings block: enrol with a QR/secret and
 * code confirmation when disabled, or offer to turn it off when enabled. The
 * authentication-hardening control on the config page.
 */
function TotpSection({
  totpEnabled,
  onToggle,
}: {
  totpEnabled: boolean
  onToggle: () => void
}): React.ReactElement {
  const [setupState, setSetupState] = useState<TotpSetupState>('idle')
  const [pending, setPending] = useState<PendingTotp | null>(null)
  const [totpCode, setTotpCode] = useState('')
  const [isBusy, setIsBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function startSetup(): Promise<void> {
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

  async function confirmSetup(): Promise<void> {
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

  function cancelSetup(): void {
    setSetupState('idle')
    setPending(null)
    setTotpCode('')
    setError(null)
  }

  async function disableTotp(): Promise<void> {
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
      totpSessionToken.remove()
      totpSessionExpires.remove()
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
            <code className="block break-all rounded bg-muted px-2 py-1 font-mono text-foreground text-xs">
              {pending.secret}
            </code>
          </div>
        </div>
        <div className="flex gap-2">
          <Input
            value={totpCode}
            onChange={(event: React.ChangeEvent<HTMLInputElement>): void =>
              setTotpCode(event.target.value.replace(/\D/g, ''))
            }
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

/**
 * Renders the terminal-appearance settings (color theme and related options),
 * persisting the choice locally and syncing it to the server. The "Terminal
 * Settings" section of the config page.
 */
function TerminalSettingsSection(): React.ReactElement {
  const queryClient = useQueryClient()
  const { data: terminalConfig, isLoading } = useTerminalConfig()

  const [theme, setTheme] = useState<string>(
    () => terminalColorTheme.get() ?? DEFAULT_THEME,
  )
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

  function handleThemeChange(themeName: string): void {
    setTheme(themeName)
    terminalColorTheme.set(themeName)
  }

  async function saveSettings(): Promise<void> {
    await runSaveLifecycle({
      queryClient,
      queryKey: ['terminalConfig'],
      save: () =>
        api.saveTerminalConfig({ sessionDurationMinutes, corsOrigins }),
      setIsSaving,
      setSaveError,
      setSavedOk,
    })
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
            max={10_080}
            value={sessionDurationMinutes}
            onChange={(event: React.ChangeEvent<HTMLInputElement>): void =>
              setSessionDurationMinutes(Number(event.target.value) || 60)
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
            {Object.keys(TERMINAL_THEMES).map((themeName) => (
              <SelectItem key={themeName} value={themeName}>
                {themeName}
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
          onChange={(event: React.ChangeEvent<HTMLInputElement>): void =>
            setCorsOrigins(event.target.value)
          }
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

/** Props for {@link ImportSessionModal}: `onImported` fires after a successful
 *  import so the parent can refresh its account list. */
interface ImportModalProps {
  onClose: () => void
  onImported: () => void
}

/** Allowed characters for an account identifier — restricted to a filesystem-
 *  and URL-safe set so the id can be used in paths and routes without escaping. */
const SAFE_ID_PATTERN = /^[a-zA-Z0-9_-]+$/

/**
 * Modal for importing an existing Claude account into the dashboard by
 * identifier, validating the id against {@link SAFE_ID_PATTERN} before
 * submitting. Launched from {@link AccountsSection}.
 */
function ImportSessionModal({
  onClose,
  onImported,
}: ImportModalProps): React.ReactElement {
  const importAccount = useImportAccount()
  const [accountId, setAccountId] = useState('')
  const [identifier, setIdentifier] = useState('')
  const [username, setUsername] = useState('')
  const [description, setDescription] = useState('')
  const [credentialsJson, setCredentialsJson] = useState('')
  const [validationError, setValidationError] = useState<string | null>(null)

  async function submit(): Promise<void> {
    setValidationError(null)

    if (!SAFE_ID_PATTERN.test(accountId)) {
      setValidationError(
        'ID must be alphanumeric with hyphens/underscores only',
      )
      return
    }
    if (!identifier.trim()) {
      setValidationError('Identifier is required')
      return
    }
    try {
      JSON.parse(credentialsJson)
    } catch {
      setValidationError('Credentials must be valid JSON')
      return
    }

    await importAccount.mutateAsync({
      id: accountId,
      identifier: identifier.trim(),
      username: username.trim(),
      description: description.trim(),
      credentials: credentialsJson,
    })
    onImported()
  }

  return (
    <Modal open onClose={onClose} title="Import Session" className="max-w-lg">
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
              onChange={(event: React.ChangeEvent<HTMLInputElement>): void =>
                setAccountId(event.target.value)
              }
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
              onChange={(event: React.ChangeEvent<HTMLInputElement>): void =>
                setIdentifier(event.target.value)
              }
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
              onChange={(event: React.ChangeEvent<HTMLInputElement>): void =>
                setUsername(event.target.value)
              }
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
              onChange={(event: React.ChangeEvent<HTMLInputElement>): void =>
                setDescription(event.target.value)
              }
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
            onChange={(event: React.ChangeEvent<HTMLTextAreaElement>): void =>
              setCredentialsJson(event.target.value)
            }
            rows={6}
            placeholder='{"claudeAiOauth":{"accessToken":"..."}}'
            className="font-mono text-xs"
          />
        </div>
        {(validationError ?? importAccount.error) && (
          <p className="font-mono text-status-red text-xs">
            {validationError ?? importAccount.error?.message}
          </p>
        )}
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <button
          type="button"
          onClick={onClose}
          disabled={importAccount.isPending}
          className="rounded-lg px-4 py-1.5 text-muted-foreground text-sm transition-colors hover:text-foreground"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={submit}
          disabled={importAccount.isPending}
          className="rounded-lg bg-primary px-4 py-1.5 text-sm text-white transition-colors hover:bg-primary/90 disabled:opacity-50"
        >
          {importAccount.isPending ? 'Importing…' : 'Import'}
        </button>
      </div>
    </Modal>
  )
}

/** Props for {@link EditAccountModal}: the account being edited plus a
 *  `onSaved` callback so the parent can refresh after a successful patch. */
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

/**
 * Modal for editing an account's editable fields (username, description) and
 * persisting them via the patch-account mutation. Launched from
 * {@link AccountsSection}'s per-row edit action.
 */
function EditAccountModal({
  account,
  onClose,
  onSaved,
}: EditAccountModalProps): React.ReactElement {
  const patchAccount = usePatchAccount()
  const [identifier, setIdentifier] = useState(account.identifier)
  const [username, setUsername] = useState(account.username)
  const [description, setDescription] = useState(account.description)
  const [validationError, setValidationError] = useState<string | null>(null)

  async function submit(): Promise<void> {
    if (!identifier.trim()) {
      setValidationError('Identifier is required')
      return
    }
    setValidationError(null)
    await patchAccount.mutateAsync({
      id: account.id,
      identifier: identifier.trim(),
      username: username.trim(),
      description: description.trim(),
    })
    onSaved()
  }

  return (
    <Modal open onClose={onClose} title="Edit Account" className="max-w-lg">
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
            onChange={(event: React.ChangeEvent<HTMLInputElement>): void =>
              setIdentifier(event.target.value)
            }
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
              onChange={(event: React.ChangeEvent<HTMLInputElement>): void =>
                setUsername(event.target.value)
              }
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
              onChange={(event: React.ChangeEvent<HTMLInputElement>): void =>
                setDescription(event.target.value)
              }
              placeholder="Work account"
            />
          </div>
        </div>
        {(validationError ?? patchAccount.error) && (
          <p className="font-mono text-status-red text-xs">
            {validationError ?? patchAccount.error?.message}
          </p>
        )}
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <button
          type="button"
          onClick={onClose}
          disabled={patchAccount.isPending}
          className="rounded-lg px-4 py-1.5 text-muted-foreground text-sm transition-colors hover:text-foreground"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={submit}
          disabled={patchAccount.isPending}
          className="rounded-lg bg-primary px-4 py-1.5 text-sm text-white transition-colors hover:bg-primary/90 disabled:opacity-50"
        >
          {patchAccount.isPending ? 'Saving…' : 'Save'}
        </button>
      </div>
    </Modal>
  )
}

/**
 * Renders the "Accounts" section of the config page: the list of Claude
 * accounts with switch / edit / delete actions, plus entry points to the
 * import ({@link ImportSessionModal}) and edit ({@link EditAccountModal})
 * modals. The hub for managing which account the system acts as.
 */
function AccountsSection(): React.ReactElement {
  const { data: accountsData, isLoading } = useAccounts()
  const switchAccount = useSwitchAccount()
  const deleteAccount = useDeleteAccount()
  const [showImportModal, setShowImportModal] = useState(false)
  const [editingAccount, setEditingAccount] = useState<{
    id: string
    identifier: string
    username: string
    description: string
  } | null>(null)

  async function handleSwitch(id: string): Promise<void> {
    await switchAccount.mutateAsync(id)
  }

  async function handleDelete(id: string, identifier: string): Promise<void> {
    if (
      !window.confirm(
        `Delete account "${identifier}" (${id})? This cannot be undone.`,
      )
    )
      return
    await deleteAccount.mutateAsync(id)
  }

  function handleImported(): void {
    setShowImportModal(false)
  }

  function handleSaved(): void {
    setEditingAccount(null)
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
                          onClick={(): void => {
                            void handleSwitch(account.id)
                          }}
                          disabled={
                            switchAccount.isPending &&
                            switchAccount.variables === account.id
                          }
                          className="rounded border border-border px-2 py-1 text-muted-foreground text-xs transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
                        >
                          {switchAccount.isPending &&
                          switchAccount.variables === account.id
                            ? '…'
                            : 'Switch'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={(): void =>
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
                        onClick={(): void => {
                          void handleDelete(account.id, account.identifier)
                        }}
                        disabled={
                          deleteAccount.isPending &&
                          deleteAccount.variables === account.id
                        }
                        className="rounded border border-status-red/20 px-2 py-1 text-status-red text-xs transition-colors hover:bg-status-red/10 disabled:opacity-50"
                      >
                        {deleteAccount.isPending &&
                        deleteAccount.variables === account.id
                          ? '…'
                          : 'Delete'}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {(switchAccount.error ?? deleteAccount.error) && (
        <p className="font-mono text-status-red text-xs">
          {(switchAccount.error ?? deleteAccount.error)?.message}
        </p>
      )}

      <button
        type="button"
        onClick={(): void => setShowImportModal(true)}
        className="rounded-lg border border-primary/40 bg-primary/10 px-4 py-1.5 text-primary text-xs transition-colors hover:bg-primary/20"
      >
        Import Session
      </button>

      {showImportModal && (
        <ImportSessionModal
          onClose={(): void => setShowImportModal(false)}
          onImported={handleImported}
        />
      )}

      {editingAccount !== null && (
        <EditAccountModal
          account={editingAccount}
          onClose={(): void => setEditingAccount(null)}
          onSaved={handleSaved}
        />
      )}
    </div>
  )
}

// ─── Logging Settings ─────────────────────────────────────────────────────────

/**
 * Renders the "Logging" section of the config page: toggles the server's debug
 * logging level and persists it via the logging-config mutation. The operator
 * control for turning verbose logs on/off at runtime.
 */
function LoggingSettingsSection(): React.ReactElement {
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

  async function saveSettings(): Promise<void> {
    await runSaveLifecycle({
      queryClient,
      queryKey: ['loggingConfig'],
      save: () =>
        api.saveLoggingConfig({
          debugEnabled,
          filePath: filePath.trim() === '' ? null : filePath.trim(),
        }),
      setIsSaving,
      setSaveError,
      setSavedOk,
    })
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
            onChange={(event: React.ChangeEvent<HTMLInputElement>): void =>
              setDebugEnabled(event.target.checked)
            }
            className="primary-primary h-4 w-4 rounded border-border"
          />
          <span className="text-foreground text-sm">Debug mode</span>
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
          onChange={(event: React.ChangeEvent<HTMLInputElement>): void =>
            setFilePath(event.target.value)
          }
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

// ─── Operational config (issue #339) ───────────────────────────────────────

/** Human labels for each refresh-interval bucket, shown beside its input. */
const REFRESH_BUCKET_LABELS: Record<RefreshBucket, string> = {
  realtime: 'Realtime — account version',
  live: 'Live — sessions, tasks, terminal',
  lists: 'Lists — attention, decisions, inbox',
  dashboards: 'Dashboards — health, summary, accounts',
  usage: 'Usage — limits, history',
}

/** One-line explanation of what each refresh bucket controls, shown under its input. */
const REFRESH_BUCKET_DESCRIPTIONS: Record<RefreshBucket, string> = {
  realtime:
    'How often the active account is re-checked, so a switch made elsewhere is noticed quickly.',
  live: 'Live session list, the Tasks page, and the terminal stats strip — the fastest-moving panels.',
  lists: 'The attention, decisions, and inbox lists.',
  dashboards: 'System health, the main-page summary, and the accounts panels.',
  usage: 'The Anthropic usage-limits card and the usage-history chart.',
}

/** Human labels for each server background-task loop, shown beside its input. */
const SERVER_TASK_LABELS: Record<ServerTaskKey, string> = {
  sync: 'Session sync',
  usageCapture: 'Usage capture',
  scheduleMaterialize: 'Schedule materializer',
  totpCleanup: 'TOTP session cleanup',
  retention: 'Retention sweep',
}

/** One-line explanation of what each server task loop does, shown under its input. */
const SERVER_TASK_DESCRIPTIONS: Record<ServerTaskKey, string> = {
  sync: 'How often the server re-scans Claude session JSONL files into the database.',
  usageCapture:
    "How often the active account's Anthropic usage is snapshotted for the history chart.",
  scheduleMaterialize: 'How often due schedules are turned into tasks.',
  totpCleanup:
    'How often expired terminal-auth sessions are purged from the database.',
  retention:
    'How often old OTEL events and tool calls are deleted (only acts when a retention window is set).',
}

/** Milliseconds per second — interval inputs are edited in seconds for legibility. */
const MS_PER_SECOND = 1000

/** Seconds per minute — for the human duration formatter below. */
const SECONDS_PER_MINUTE = 60
/** Minutes per hour — for the human duration formatter below. */
const MINUTES_PER_HOUR = 60

/**
 * The factory-default operational config — the core defaults the server falls
 * back to. Shown per-field ("Default …") and applied by the Revert button so
 * the operator can return to a known-good baseline.
 */
const DEFAULT_OPS_CONFIG: OpsConfig = {
  refreshBuckets: REFRESH_BUCKET_DEFAULTS_MS,
  serverTasks: SERVER_TASK_DEFAULTS_MS,
  anthropic: {
    rateLimitPerMin: ANTHROPIC_RATE_DEFAULT_PER_MIN,
    usageCacheTtlMs: ANTHROPIC_USAGE_CACHE_TTL_DEFAULT_MS,
  },
}

/**
 * Format a millisecond duration as a compact human label ("2s", "5m", "4h")
 * for the per-field default hint, so a 14_400_000 ms default reads as "4h"
 * rather than "14400 sec".
 */
function formatDurationLabel(milliseconds: number): string {
  const seconds = milliseconds / MS_PER_SECOND
  if (seconds < SECONDS_PER_MINUTE) return `${seconds}s`
  const minutes = seconds / SECONDS_PER_MINUTE
  if (minutes < MINUTES_PER_HOUR) return `${minutes}m`
  const hours = minutes / MINUTES_PER_HOUR
  return `${hours}h`
}

/**
 * Editor for the operational config (#339): the dashboard refresh-interval
 * buckets, the server task-loop cadences, and the Anthropic rate cap + usage
 * cache TTL. Intervals are edited in seconds (converted to ms on save). One
 * Save persists the whole config via `PUT /api/config/ops`; the resulting
 * `['opsConfig']` invalidation makes the new cadences take effect live, both
 * in the dashboard polling hooks and the server loops.
 */
function OpsConfigSection(): React.ReactElement {
  const queryClient = useQueryClient()
  const { data: opsConfig, isLoading } = useOpsConfig()

  const [draft, setDraft] = useState<OpsConfig | undefined>(opsConfig)
  const [isSaving, setIsSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [savedOk, setSavedOk] = useState(false)

  useEffect(() => {
    if (opsConfig) setDraft(opsConfig)
  }, [opsConfig])

  function setRefreshBucketSeconds(
    bucket: RefreshBucket,
    seconds: number,
  ): void {
    setDraft((previous) =>
      previous
        ? {
            ...previous,
            refreshBuckets: {
              ...previous.refreshBuckets,
              [bucket]: seconds * MS_PER_SECOND,
            },
          }
        : previous,
    )
  }

  function setServerTaskSeconds(task: ServerTaskKey, seconds: number): void {
    setDraft((previous) =>
      previous
        ? {
            ...previous,
            serverTasks: {
              ...previous.serverTasks,
              [task]: seconds * MS_PER_SECOND,
            },
          }
        : previous,
    )
  }

  function setRateLimitPerMin(perMin: number): void {
    setDraft((previous) =>
      previous
        ? {
            ...previous,
            anthropic: { ...previous.anthropic, rateLimitPerMin: perMin },
          }
        : previous,
    )
  }

  function setUsageCacheTtlSeconds(seconds: number): void {
    setDraft((previous) =>
      previous
        ? {
            ...previous,
            anthropic: {
              ...previous.anthropic,
              usageCacheTtlMs: seconds * MS_PER_SECOND,
            },
          }
        : previous,
    )
  }

  async function saveSettings(): Promise<void> {
    if (!draft) return
    setIsSaving(true)
    setSaveError(null)
    setSavedOk(false)
    try {
      await api.saveOpsConfig({
        refreshBuckets: draft.refreshBuckets,
        serverTasks: draft.serverTasks,
        anthropic: draft.anthropic,
      })
      await queryClient.invalidateQueries({ queryKey: ['opsConfig'] })
      setSavedOk(true)
      setTimeout(() => setSavedOk(false), 2000)
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Save failed')
    } finally {
      setIsSaving(false)
    }
  }

  // Reset the draft to the factory defaults. Does not persist — the operator
  // reviews the reset values then clicks Save, matching the rest of this page.
  function revertToDefaults(): void {
    setDraft(DEFAULT_OPS_CONFIG)
    setSavedOk(false)
    setSaveError(null)
  }

  if (isLoading || !draft) {
    return <p className="text-muted-foreground text-xs">Loading…</p>
  }

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h3 className="text-foreground text-sm">Dashboard refresh intervals</h3>
        <p className="text-muted-foreground text-xs">
          How often each group of dashboard panels re-fetches. Lower is fresher
          but busier. Takes effect immediately on save.
        </p>
        {REFRESH_BUCKETS.map((bucket) => (
          <div key={bucket} className="space-y-1">
            <label
              htmlFor={`ops-refresh-${bucket}`}
              className="flex items-center justify-between gap-3"
            >
              <span className="text-foreground text-xs">
                {REFRESH_BUCKET_LABELS[bucket]}
              </span>
              <span className="flex items-center gap-2">
                <Input
                  id={`ops-refresh-${bucket}`}
                  type="number"
                  min={1}
                  value={Math.round(
                    draft.refreshBuckets[bucket] / MS_PER_SECOND,
                  )}
                  onChange={(
                    event: React.ChangeEvent<HTMLInputElement>,
                  ): void => {
                    const seconds = Number(event.target.value)
                    if (Number.isFinite(seconds)) {
                      setRefreshBucketSeconds(bucket, seconds)
                    }
                  }}
                  className="w-24 text-right font-mono"
                />
                <span className="text-muted-foreground text-xs">sec</span>
              </span>
            </label>
            <p className="text-muted-foreground text-xs">
              {REFRESH_BUCKET_DESCRIPTIONS[bucket]} Default{' '}
              {formatDurationLabel(REFRESH_BUCKET_DEFAULTS_MS[bucket])}.
            </p>
          </div>
        ))}
      </div>

      <div className="space-y-2">
        <h3 className="text-foreground text-sm">Background tasks</h3>
        <p className="text-muted-foreground text-xs">
          Cadence of the server's background loops. A saved change reschedules
          the loop on its next tick — no restart.
        </p>
        {SERVER_TASK_KEYS.map((task) => (
          <div key={task} className="space-y-1">
            <label
              htmlFor={`ops-task-${task}`}
              className="flex items-center justify-between gap-3"
            >
              <span className="text-foreground text-xs">
                {SERVER_TASK_LABELS[task]}
              </span>
              <span className="flex items-center gap-2">
                <Input
                  id={`ops-task-${task}`}
                  type="number"
                  min={1}
                  value={Math.round(draft.serverTasks[task] / MS_PER_SECOND)}
                  onChange={(
                    event: React.ChangeEvent<HTMLInputElement>,
                  ): void => {
                    const seconds = Number(event.target.value)
                    if (Number.isFinite(seconds)) {
                      setServerTaskSeconds(task, seconds)
                    }
                  }}
                  className="w-24 text-right font-mono"
                />
                <span className="text-muted-foreground text-xs">sec</span>
              </span>
            </label>
            <p className="text-muted-foreground text-xs">
              {SERVER_TASK_DESCRIPTIONS[task]} Default{' '}
              {formatDurationLabel(SERVER_TASK_DEFAULTS_MS[task])}.
            </p>
          </div>
        ))}
      </div>

      <div className="space-y-2">
        <h3 className="text-foreground text-sm">Anthropic API</h3>
        <p className="text-muted-foreground text-xs">
          Controls on every upstream Anthropic call. The rate cap is a hard
          per-credential ceiling; the cache TTL is how long usage numbers are
          served before re-fetching.
        </p>
        <div className="space-y-1">
          <label
            htmlFor="ops-anthropic-rate"
            className="flex items-center justify-between gap-3"
          >
            <span className="text-foreground text-xs">Rate cap</span>
            <span className="flex items-center gap-2">
              <Input
                id="ops-anthropic-rate"
                type="number"
                min={1}
                value={draft.anthropic.rateLimitPerMin}
                onChange={(
                  event: React.ChangeEvent<HTMLInputElement>,
                ): void => {
                  const perMin = Number(event.target.value)
                  if (Number.isFinite(perMin)) setRateLimitPerMin(perMin)
                }}
                className="w-24 text-right font-mono"
              />
              <span className="text-muted-foreground text-xs">calls/min</span>
            </span>
          </label>
          <p className="text-muted-foreground text-xs">
            Hard ceiling on upstream Anthropic calls per credential — a safety
            limit; normal use stays well under it. Default{' '}
            {ANTHROPIC_RATE_DEFAULT_PER_MIN} calls/min.
          </p>
        </div>
        <div className="space-y-1">
          <label
            htmlFor="ops-anthropic-ttl"
            className="flex items-center justify-between gap-3"
          >
            <span className="text-foreground text-xs">Usage cache TTL</span>
            <span className="flex items-center gap-2">
              <Input
                id="ops-anthropic-ttl"
                type="number"
                min={0}
                value={Math.round(
                  draft.anthropic.usageCacheTtlMs / MS_PER_SECOND,
                )}
                onChange={(
                  event: React.ChangeEvent<HTMLInputElement>,
                ): void => {
                  const seconds = Number(event.target.value)
                  if (Number.isFinite(seconds)) setUsageCacheTtlSeconds(seconds)
                }}
                className="w-24 text-right font-mono"
              />
              <span className="text-muted-foreground text-xs">sec</span>
            </span>
          </label>
          <p className="text-muted-foreground text-xs">
            How long usage numbers are served from cache before re-fetching from
            Anthropic. Default{' '}
            {formatDurationLabel(ANTHROPIC_USAGE_CACHE_TTL_DEFAULT_MS)}.
          </p>
        </div>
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
        <button
          type="button"
          onClick={revertToDefaults}
          disabled={isSaving}
          className="rounded-lg border border-border px-4 py-1.5 text-muted-foreground text-xs transition-colors hover:text-foreground disabled:opacity-50"
        >
          Revert to defaults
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

/**
 * Renders the `/config` screen: the system settings page, stacking the
 * collapsible Terminal, Logging, Operational, and Accounts sections. The
 * top-level configuration surface for the dashboard.
 */
function ConfigPage(): React.ReactElement {
  return (
    <div className="mx-auto max-w-3xl px-6 py-8">
      <h1 className="mb-6 font-semibold text-foreground text-xl">Config</h1>

      <CollapsibleSection id="config-terminal" title="Terminal Settings">
        <TerminalSettingsSection />
      </CollapsibleSection>

      <CollapsibleSection id="config-logging" title="Logging">
        <LoggingSettingsSection />
      </CollapsibleSection>

      <CollapsibleSection id="config-ops" title="Refresh intervals & tasks">
        <OpsConfigSection />
      </CollapsibleSection>

      <CollapsibleSection id="config-accounts" title="Accounts">
        <AccountsSection />
      </CollapsibleSection>
    </div>
  )
}
