import {
  ChevronDown,
  ChevronRight,
  HelpCircle,
  Plus,
  Trash2,
} from 'lucide-react'
import type React from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { Button } from '@/components/ui/Button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/Select'
import { Skeleton } from '@/components/ui/Skeleton'
import { Textarea } from '@/components/ui/Textarea'
import { Tooltip } from '@/components/ui/Tooltip'
import { useCcSettings } from '@/hooks/useQueries'
import {
  api,
  type ClaudeSettings,
  type ClaudeSettingsBackup,
  type ClaudeSettingsHookRule,
} from '@/lib/api'

export const Route = createFileRoute('/cc-settings')({
  component: ClaudeSettingsPage,
})

// ---- Primitive components ----

function FieldRow({
  label,
  tooltip,
  helpText,
  children,
}: {
  label: string
  tooltip: string
  helpText?: string
  children: React.ReactNode
}) {
  return (
    <div className="flex items-start gap-4 border-border border-b py-3 last:border-0">
      <div className="flex w-52 shrink-0 items-center gap-1.5 pt-1">
        <span className="text-sm text-muted-foreground">{label}</span>
        <Tooltip content={tooltip}>
          <HelpCircle size={12} className="cursor-help text-muted-foreground" />
        </Tooltip>
      </div>
      <div className="min-w-0 flex-1">
        {children}
        {helpText && (
          <p className="mt-1 text-muted-foreground text-xs">{helpText}</p>
        )}
      </div>
    </div>
  )
}

function ToggleField({
  checked,
  onChange,
  label,
}: {
  checked: boolean
  onChange: (v: boolean) => void
  label?: string
}) {
  return (
    <label className="flex w-fit cursor-pointer items-center gap-2">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 rounded accent-[--color-primary]"
        style={{ accentColor: 'var(--color-primary, #4d7cff)' }}
      />
      {label && <span className="text-sm text-muted-foreground">{label}</span>}
    </label>
  )
}

// ---- KeyValueEditor ----

interface KVEntry {
  id: string
  key: string
  value: string
}

function KeyValueEditor({
  value,
  onChange,
  keyPlaceholder = 'KEY',
  valuePlaceholder = 'value',
}: {
  value: Record<string, string>
  onChange: (v: Record<string, string>) => void
  keyPlaceholder?: string
  valuePlaceholder?: string
}) {
  const [rows, setRows] = useState<KVEntry[]>(() =>
    Object.entries(value).map(([k, v], i) => ({
      id: String(i),
      key: k,
      value: v,
    })),
  )

  useEffect(() => {
    setRows(
      Object.entries(value).map(([k, v], i) => ({
        id: String(i),
        key: k,
        value: v,
      })),
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])

  function update(next: KVEntry[]) {
    setRows(next)
    const obj: Record<string, string> = {}
    for (const r of next) if (r.key.trim()) obj[r.key.trim()] = r.value
    onChange(obj)
  }

  return (
    <div className="space-y-2">
      {rows.map((row) => (
        <div key={row.id} className="flex items-center gap-2">
          <Input
            value={row.key}
            onChange={(e) =>
              update(
                rows.map((r) =>
                  r.id === row.id ? { ...r, key: e.target.value } : r,
                ),
              )
            }
            placeholder={keyPlaceholder}
            className="w-2/5 font-mono"
          />
          <Input
            value={row.value}
            onChange={(e) =>
              update(
                rows.map((r) =>
                  r.id === row.id ? { ...r, value: e.target.value } : r,
                ),
              )
            }
            placeholder={valuePlaceholder}
            className="flex-1 font-mono"
          />
          <button
            type="button"
            onClick={() => update(rows.filter((r) => r.id !== row.id))}
            className="shrink-0 p-1 text-muted-foreground transition-colors hover:text-status-red"
            aria-label="Remove row"
          >
            <Trash2 size={14} />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() =>
          update([...rows, { id: String(Date.now()), key: '', value: '' }])
        }
        className="flex items-center gap-1.5 px-1 py-1 text-muted-foreground text-xs transition-colors hover:text-foreground"
      >
        <Plus size={13} />
        Add row
      </button>
    </div>
  )
}

// ---- StringListEditor ----

interface SLEntry {
  id: string
  value: string
}

function StringListEditor({
  value,
  onChange,
  placeholder = 'value',
}: {
  value: string[]
  onChange: (v: string[]) => void
  placeholder?: string
}) {
  const [rows, setRows] = useState<SLEntry[]>(() =>
    value.map((v, i) => ({ id: String(i), value: v })),
  )

  useEffect(() => {
    setRows(value.map((v, i) => ({ id: String(i), value: v })))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value.map])

  function update(next: SLEntry[]) {
    setRows(next)
    onChange(next.map((r) => r.value).filter(Boolean))
  }

  return (
    <div className="space-y-2">
      {rows.map((row) => (
        <div key={row.id} className="flex items-center gap-2">
          <Input
            value={row.value}
            onChange={(e) =>
              update(
                rows.map((r) =>
                  r.id === row.id ? { ...r, value: e.target.value } : r,
                ),
              )
            }
            placeholder={placeholder}
            className="flex-1 font-mono"
          />
          <button
            type="button"
            onClick={() => update(rows.filter((r) => r.id !== row.id))}
            className="shrink-0 p-1 text-muted-foreground transition-colors hover:text-status-red"
            aria-label="Remove entry"
          >
            <Trash2 size={14} />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => update([...rows, { id: String(Date.now()), value: '' }])}
        className="flex items-center gap-1.5 px-1 py-1 text-muted-foreground text-xs transition-colors hover:text-foreground"
      >
        <Plus size={13} />
        Add entry
      </button>
    </div>
  )
}

// ---- HookRulesEditor ----

interface HookEntry {
  id: string
  matcher: string
  command: string
}

function HookRulesEditor({
  rules,
  onChange,
}: {
  rules: ClaudeSettingsHookRule[]
  onChange: (r: ClaudeSettingsHookRule[]) => void
}) {
  const [rows, setRows] = useState<HookEntry[]>(() =>
    rules.map((r, i) => ({
      id: String(i),
      matcher: r.matcher,
      command: r.hooks[0]?.command ?? '',
    })),
  )

  useEffect(() => {
    setRows(
      rules.map((r, i) => ({
        id: String(i),
        matcher: r.matcher,
        command: r.hooks[0]?.command ?? '',
      })),
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rules.map])

  function update(next: HookEntry[]) {
    setRows(next)
    onChange(
      next.map((r) => ({
        matcher: r.matcher,
        hooks: [{ type: 'command' as const, command: r.command }],
      })),
    )
  }

  return (
    <div className="space-y-3">
      {rows.map((row) => (
        <div
          key={row.id}
          className="flex items-start gap-2 rounded-lg border border-border bg-muted p-3"
        >
          <div className="grid flex-1 grid-cols-2 gap-2">
            <div>
              <label
                htmlFor={`hook-matcher-${row.id}`}
                className="mb-1 block text-muted-foreground text-xs"
              >
                Matcher
              </label>
              <Input
                id={`hook-matcher-${row.id}`}
                value={row.matcher}
                onChange={(e) =>
                  update(
                    rows.map((r) =>
                      r.id === row.id ? { ...r, matcher: e.target.value } : r,
                    ),
                  )
                }
                placeholder="Bash"
                className="font-mono"
              />
            </div>
            <div>
              <label
                htmlFor={`hook-command-${row.id}`}
                className="mb-1 block text-muted-foreground text-xs"
              >
                Command
              </label>
              <Input
                id={`hook-command-${row.id}`}
                value={row.command}
                onChange={(e) =>
                  update(
                    rows.map((r) =>
                      r.id === row.id ? { ...r, command: e.target.value } : r,
                    ),
                  )
                }
                placeholder="echo 'tool used'"
                className="font-mono"
              />
            </div>
          </div>
          <button
            type="button"
            onClick={() => update(rows.filter((r) => r.id !== row.id))}
            className="mt-5 shrink-0 p-1 text-muted-foreground transition-colors hover:text-status-red"
            aria-label="Remove rule"
          >
            <Trash2 size={14} />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() =>
          update([
            ...rows,
            { id: String(Date.now()), matcher: '', command: '' },
          ])
        }
        className="flex items-center gap-1.5 px-1 py-1 text-muted-foreground text-xs transition-colors hover:text-foreground"
      >
        <Plus size={13} />
        Add rule
      </button>
    </div>
  )
}

// ---- SectionCard ----

function SectionCard({
  title,
  description,
  saving,
  saveError,
  onSave,
  children,
}: {
  title: string
  description: string
  saving: boolean
  saveError: string | null
  onSave: () => void
  children: React.ReactNode
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>{children}</CardContent>
      <CardFooter>
        {saveError && (
          <p className="mr-auto font-mono text-status-red text-xs">
            {saveError}
          </p>
        )}
        <Button
          variant="primary"
          size="sm"
          onClick={onSave}
          disabled={saving}
          className="ml-auto"
        >
          {saving ? 'Saving…' : 'Save'}
        </Button>
      </CardFooter>
    </Card>
  )
}

// ---- HookSubSection ----

const HOOK_TYPES = [
  'PreToolUse',
  'PostToolUse',
  'Notification',
  'Stop',
  'SubagentStop',
] as const
type HookType = (typeof HOOK_TYPES)[number]

const HOOK_DESCRIPTIONS: Record<HookType, string> = {
  PreToolUse: 'Runs before a tool is invoked. Matcher matches tool names.',
  PostToolUse: 'Runs after a tool completes. Matcher matches tool names.',
  Notification: 'Runs when Claude emits a notification.',
  Stop: 'Runs when the main session stops.',
  SubagentStop: 'Runs when a subagent session stops.',
}

function HookSubSection({
  type,
  rules,
  onChange,
}: {
  type: HookType
  rules: ClaudeSettingsHookRule[]
  onChange: (r: ClaudeSettingsHookRule[]) => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <div className="mb-2 overflow-hidden rounded-lg border border-border">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between bg-muted px-4 py-3 transition-colors hover:bg-card"
      >
        <div className="flex items-center gap-3">
          {open ? (
            <ChevronDown size={13} className="text-muted-foreground" />
          ) : (
            <ChevronRight size={13} className="text-muted-foreground" />
          )}
          <span className="font-medium text-sm text-foreground">{type}</span>
          {rules.length > 0 && (
            <span className="font-mono text-primary text-xs">
              {rules.length} rule{rules.length !== 1 ? 's' : ''}
            </span>
          )}
        </div>
        <span className="text-muted-foreground text-xs">
          {HOOK_DESCRIPTIONS[type]}
        </span>
      </button>
      {open && (
        <div className="bg-card p-4">
          <HookRulesEditor rules={rules} onChange={onChange} />
        </div>
      )}
    </div>
  )
}

// ---- BackupsCard ----

const MAX_BACKUPS_DISPLAY = 10

function BackupsCard({ onRestored }: { onRestored: () => void }) {
  const [backups, setBackups] = useState<ClaudeSettingsBackup[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [restoring, setRestoring] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(() => {
    setLoading(true)
    api
      .ccSettingsBackups()
      .then((d) => {
        setBackups(d.backups)
        setError(null)
      })
      .catch((e) =>
        setError(e instanceof Error ? e.message : 'Failed to load backups'),
      )
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    load()
  }, [load])

  async function restore(filename: string) {
    if (
      !window.confirm(
        `Restore this backup? Your current settings will be backed up first.\n\n${filename}`,
      )
    )
      return
    setRestoring(filename)
    setError(null)
    try {
      await api.restoreCcSettingsBackup(filename)
      onRestored()
      load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Restore failed')
    } finally {
      setRestoring(null)
    }
  }

  async function deleteBackup(filename: string) {
    if (
      !window.confirm(
        `Delete this backup? This cannot be undone.\n\n${filename}`,
      )
    )
      return
    setDeleting(filename)
    setError(null)
    try {
      await api.deleteCcSettingsBackup(filename)
      load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Delete failed')
    } finally {
      setDeleting(null)
    }
  }

  function formatTs(ts: string): string {
    try {
      return new Date(ts).toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    } catch {
      return ts
    }
  }

  function formatSize(bytes: number): string {
    return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Backups</CardTitle>
        <CardDescription>
          A backup is saved automatically before every write. Up to{' '}
          {MAX_BACKUPS_DISPLAY} backups are kept. Restoring also backs up your
          current settings first.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {loading && (
          <p className="text-muted-foreground text-xs">Loading backups…</p>
        )}
        {error && <p className="font-mono text-status-red text-xs">{error}</p>}
        {!loading && backups !== null && backups.length === 0 && (
          <p className="text-muted-foreground text-xs">
            No backups yet. Save any section to create the first backup.
          </p>
        )}
        {!loading && backups && backups.length > 0 && (
          <div className="space-y-1">
            {backups.slice(0, MAX_BACKUPS_DISPLAY).map((b) => (
              <div
                key={b.filename}
                className="flex items-center justify-between gap-4 border-border border-b py-2.5 last:border-0"
              >
                <div className="min-w-0 flex-1">
                  <span className="text-sm text-foreground">
                    {formatTs(b.ts)}
                  </span>
                  <span className="ml-3 font-mono text-muted-foreground text-xs">
                    {formatSize(b.size_bytes)}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => restore(b.filename)}
                    disabled={
                      restoring === b.filename || deleting === b.filename
                    }
                    className="rounded-lg border border-border px-3 py-1 text-muted-foreground text-xs transition-colors hover:bg-muted hover:text-foreground disabled:opacity-40"
                  >
                    {restoring === b.filename ? 'Restoring…' : 'Restore'}
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteBackup(b.filename)}
                    disabled={
                      restoring === b.filename || deleting === b.filename
                    }
                    className="p-1 text-muted-foreground transition-colors hover:text-status-red disabled:opacity-40"
                    aria-label="Delete backup"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

// ---- Main page ----

const KNOWN_MODELS = [
  'claude-opus-4-7',
  'claude-sonnet-4-6',
  'claude-haiku-4-5',
  'claude-opus-4-5',
  'claude-sonnet-4-5',
  'claude-3-7-sonnet-20250219',
  'claude-3-5-sonnet-20241022',
  'claude-3-5-haiku-20241022',
]

function ClaudeSettingsPage() {
  const { data, isLoading, isError, error, refetch } = useCcSettings()

  // Tracks the last-known server state for merging — updated after every save
  // without triggering a form re-render (avoids clobbering other sections' edits).
  const serverSettingsRef = useRef<ClaudeSettings>({})
  // Prevents the useEffect from resetting form state after saves.
  const initializedRef = useRef(false)

  // ---- General ----
  const [model, setModel] = useState('')
  const [useCustomModel, setUseCustomModel] = useState(false)
  const [effortLevel, setEffortLevel] = useState('')
  const [alwaysThinking, setAlwaysThinking] = useState(false)
  const [cleanupDays, setCleanupDays] = useState<number | ''>(30)
  const [language, setLanguage] = useState('')

  // ---- UI & Experience ----
  const [editorMode, setEditorMode] = useState<'normal' | 'vim'>('normal')
  const [viewMode, setViewMode] = useState<'default' | 'verbose' | 'focus'>(
    'default',
  )
  const [notifChannel, setNotifChannel] = useState('auto')
  const [autoScroll, setAutoScroll] = useState(true)
  const [showDuration, setShowDuration] = useState(false)
  const [showThinkingSummaries, setShowThinkingSummaries] = useState(false)

  // ---- Env vars ----
  const [envVars, setEnvVars] = useState<Record<string, string>>({})

  // ---- Permissions ----
  const [defaultMode, setDefaultMode] = useState('')
  const [allowList, setAllowList] = useState<string[]>([])
  const [denyList, setDenyList] = useState<string[]>([])
  const [askList, setAskList] = useState<string[]>([])
  const [additionalDirs, setAdditionalDirs] = useState<string[]>([])

  // ---- Hooks ----
  const [hookRules, setHookRules] = useState<
    Record<HookType, ClaudeSettingsHookRule[]>
  >({
    PreToolUse: [],
    PostToolUse: [],
    Notification: [],
    Stop: [],
    SubagentStop: [],
  })

  // ---- Attribution ----
  const [commitAttrib, setCommitAttrib] = useState('')
  const [prAttrib, setPrAttrib] = useState('')

  // ---- Saving state ----
  const [saving, setSaving] = useState<Record<string, boolean>>({})
  const [saveErrors, setSaveErrors] = useState<Record<string, string | null>>(
    {},
  )

  // Sync from server — always update the ref for future merges; only reset form
  // state on first load so in-progress edits in other sections survive a save.
  useEffect(() => {
    if (!data) return
    serverSettingsRef.current = data.settings
    if (initializedRef.current) return
    initializedRef.current = true
    const s = data.settings
    setModel(s.model ?? '')
    setUseCustomModel(!!s.model && !KNOWN_MODELS.includes(s.model))
    setEffortLevel(s.effortLevel ?? '')
    setAlwaysThinking(s.alwaysThinkingEnabled ?? false)
    setCleanupDays(s.cleanupPeriodDays ?? 30)
    setLanguage(s.language ?? '')
    setEditorMode(s.editorMode ?? 'normal')
    setViewMode(s.viewMode ?? 'default')
    setNotifChannel(s.preferredNotifChannel ?? 'auto')
    setAutoScroll(s.autoScrollEnabled ?? true)
    setShowDuration(s.showTurnDuration ?? false)
    setShowThinkingSummaries(s.showThinkingSummaries ?? false)
    setEnvVars(s.env ?? {})
    setDefaultMode(s.permissions?.defaultMode ?? '')
    setAllowList(s.permissions?.allow ?? [])
    setDenyList(s.permissions?.deny ?? [])
    setAskList(s.permissions?.ask ?? [])
    setAdditionalDirs(s.permissions?.additionalDirectories ?? [])
    setHookRules({
      PreToolUse: s.hooks?.PreToolUse ?? [],
      PostToolUse: s.hooks?.PostToolUse ?? [],
      Notification: s.hooks?.Notification ?? [],
      Stop: s.hooks?.Stop ?? [],
      SubagentStop: s.hooks?.SubagentStop ?? [],
    })
    setCommitAttrib(s.attribution?.commit ?? '')
    setPrAttrib(s.attribution?.pr ?? '')
  }, [data])

  const saveSection = useCallback(
    async (key: string, partial: Partial<ClaudeSettings>) => {
      setSaving((s) => ({ ...s, [key]: true }))
      setSaveErrors((e) => ({ ...e, [key]: null }))
      try {
        const merged: ClaudeSettings = {
          ...serverSettingsRef.current,
          ...partial,
        }
        await api.saveCcSettings(merged)
        serverSettingsRef.current = merged
      } catch (err) {
        setSaveErrors((e) => ({
          ...e,
          [key]: err instanceof Error ? err.message : 'Save failed',
        }))
      } finally {
        setSaving((s) => ({ ...s, [key]: false }))
      }
    },
    [],
  )

  // Called by BackupsCard after a restore — resets form from the restored file.
  const reloadFromServer = useCallback(() => {
    initializedRef.current = false
    void refetch()
  }, [refetch])

  if (isLoading) {
    return (
      <div className="max-w-3xl space-y-6">
        <div>
          <div className="mb-2 h-6 w-48 animate-pulse rounded bg-muted" />
          <div className="h-4 w-96 animate-pulse rounded bg-muted" />
        </div>
        {(['general', 'ux', 'env', 'permissions'] as const).map((section) => (
          <Card key={section}>
            <CardContent>
              <Skeleton className="h-32 w-full" />
            </CardContent>
          </Card>
        ))}
      </div>
    )
  }

  if (isError) {
    return (
      <div className="max-w-3xl">
        <Card>
          <CardContent>
            <p className="font-mono text-sm text-status-red">
              Failed to load settings:{' '}
              {error instanceof Error ? error.message : 'Unknown error'}
            </p>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="max-w-3xl space-y-6">
      {/* Page header */}
      <div>
        <h2 className="font-semibold text-lg text-foreground">
          Claude Settings
        </h2>
        <p className="mt-1 text-muted-foreground text-xs">
          Manages{' '}
          <code className="rounded bg-muted px-1 font-mono">
            ~/.claude/settings.json
          </code>
          . Changes take effect in new Claude Code sessions.
        </p>
      </div>

      {/* Corruption warning */}
      {data?.parseError && (
        <div className="rounded-lg border border-yellow-500/30 bg-yellow-500/10 px-4 py-3 text-sm text-yellow-400">
          <strong>Warning:</strong> Settings file contains invalid JSON and
          could not be loaded. The form shows empty defaults. Saving any section
          will overwrite the corrupted file.
        </div>
      )}

      {/* General */}
      <SectionCard
        title="General"
        description="Default model and session behaviour."
        saving={saving.general ?? false}
        saveError={saveErrors.general ?? null}
        onSave={() =>
          saveSection('general', {
            model: model || undefined,
            effortLevel:
              (effortLevel as ClaudeSettings['effortLevel']) || undefined,
            alwaysThinkingEnabled: alwaysThinking,
            cleanupPeriodDays:
              cleanupDays === '' ? undefined : Number(cleanupDays),
            language: language || undefined,
          })
        }
      >
        <FieldRow
          label="Model"
          tooltip="The model Claude Code uses unless overridden per-session. Leave blank to use the default."
        >
          <Select
            value={useCustomModel ? '__custom__' : model || '__default__'}
            onValueChange={(v) => {
              if (v === '__custom__') {
                setUseCustomModel(true)
                setModel('')
              } else if (v === '__default__') {
                setUseCustomModel(false)
                setModel('')
              } else {
                setUseCustomModel(false)
                setModel(v)
              }
            }}
          >
            <SelectTrigger>
              <SelectValue placeholder="— default —" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__default__">— default —</SelectItem>
              {KNOWN_MODELS.map((m) => (
                <SelectItem key={m} value={m}>
                  {m}
                </SelectItem>
              ))}
              <SelectItem value="__custom__">Custom model ID…</SelectItem>
            </SelectContent>
          </Select>
          {useCustomModel && (
            <Input
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder="Model ID (e.g. claude-opus-4-7)"
              className="mt-1.5"
            />
          )}
        </FieldRow>

        <FieldRow
          label="Effort level"
          tooltip="Controls thinking budget. 'high' and 'xhigh' use extended thinking and consume more tokens."
        >
          <Select
            value={effortLevel || '__default__'}
            onValueChange={(v) => setEffortLevel(v === '__default__' ? '' : v)}
          >
            <SelectTrigger>
              <SelectValue placeholder="— default —" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__default__">— default —</SelectItem>
              <SelectItem value="low">low</SelectItem>
              <SelectItem value="medium">medium</SelectItem>
              <SelectItem value="high">high</SelectItem>
              <SelectItem value="xhigh">xhigh</SelectItem>
            </SelectContent>
          </Select>
        </FieldRow>

        <FieldRow
          label="Always thinking"
          tooltip="Enable extended thinking by default for every session."
        >
          <ToggleField
            checked={alwaysThinking}
            onChange={setAlwaysThinking}
            label="Enable extended thinking"
          />
        </FieldRow>

        <FieldRow
          label="Cleanup period"
          tooltip="Delete session data older than this many days. Default is 30."
          helpText="Days. Minimum 1."
        >
          <Input
            type="number"
            min={1}
            value={cleanupDays}
            onChange={(e) =>
              setCleanupDays(
                e.target.value === '' ? '' : Number(e.target.value),
              )
            }
            className="w-32"
          />
        </FieldRow>

        <FieldRow
          label="Response language"
          tooltip="Ask Claude to respond in a specific language. Leave blank to use the default (English)."
          helpText='e.g. "japanese", "spanish", "french"'
        >
          <Input
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            placeholder="english"
          />
        </FieldRow>
      </SectionCard>

      {/* UI & Experience */}
      <SectionCard
        title="UI & Experience"
        description="Terminal input mode, transcript view, and notification preferences."
        saving={saving.ux ?? false}
        saveError={saveErrors.ux ?? null}
        onSave={() =>
          saveSection('ux', {
            editorMode,
            viewMode,
            preferredNotifChannel: notifChannel || undefined,
            autoScrollEnabled: autoScroll,
            showTurnDuration: showDuration,
            showThinkingSummaries,
          })
        }
      >
        <FieldRow
          label="Editor mode"
          tooltip="Key bindings for the input field. 'vim' enables vi-style editing."
        >
          <Select
            value={editorMode}
            onValueChange={(v) => setEditorMode(v as 'normal' | 'vim')}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="normal">normal</SelectItem>
              <SelectItem value="vim">vim</SelectItem>
            </SelectContent>
          </Select>
        </FieldRow>

        <FieldRow
          label="View mode"
          tooltip="Default transcript display. 'verbose' shows all tool details; 'focus' hides them."
        >
          <Select
            value={viewMode}
            onValueChange={(v) =>
              setViewMode(v as 'default' | 'verbose' | 'focus')
            }
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="default">default</SelectItem>
              <SelectItem value="verbose">verbose</SelectItem>
              <SelectItem value="focus">focus</SelectItem>
            </SelectContent>
          </Select>
        </FieldRow>

        <FieldRow
          label="Notifications"
          tooltip="How Claude Code delivers notifications when it needs your attention or finishes a long task."
        >
          <Select value={notifChannel} onValueChange={setNotifChannel}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="auto">auto</SelectItem>
              <SelectItem value="terminal_bell">terminal_bell</SelectItem>
              <SelectItem value="iterm2">iterm2</SelectItem>
              <SelectItem value="iterm2_with_bell">iterm2_with_bell</SelectItem>
              <SelectItem value="kitty">kitty</SelectItem>
              <SelectItem value="ghostty">ghostty</SelectItem>
              <SelectItem value="notifications_disabled">disabled</SelectItem>
            </SelectContent>
          </Select>
        </FieldRow>

        <FieldRow
          label="Auto-scroll"
          tooltip="Automatically scroll to the bottom of output in fullscreen TUI mode."
        >
          <ToggleField
            checked={autoScroll}
            onChange={setAutoScroll}
            label="Scroll to latest output"
          />
        </FieldRow>

        <FieldRow
          label="Show turn duration"
          tooltip="Display how long each turn took at the end of every response."
        >
          <ToggleField
            checked={showDuration}
            onChange={setShowDuration}
            label="Show timing after each turn"
          />
        </FieldRow>

        <FieldRow
          label="Thinking summaries"
          tooltip="Show a brief summary of extended thinking when it runs."
        >
          <ToggleField
            checked={showThinkingSummaries}
            onChange={setShowThinkingSummaries}
            label="Show extended thinking summaries"
          />
        </FieldRow>
      </SectionCard>

      {/* Environment Variables */}
      <SectionCard
        title="Environment Variables"
        description="Key-value pairs injected into every Claude Code session subprocess."
        saving={saving.env ?? false}
        saveError={saveErrors.env ?? null}
        onSave={() =>
          saveSection('env', {
            env: Object.keys(envVars).length ? envVars : undefined,
          })
        }
      >
        <FieldRow
          label="Variables"
          tooltip="These are set in the environment of every tool Claude runs. Useful for OTEL, proxies, or custom flags."
          helpText="Keys and values are plain strings. Sensitive values like API keys are better set in your shell profile."
        >
          <KeyValueEditor
            value={envVars}
            onChange={setEnvVars}
            keyPlaceholder="VARIABLE_NAME"
            valuePlaceholder="value"
          />
        </FieldRow>
      </SectionCard>

      {/* Permissions */}
      <SectionCard
        title="Permissions"
        description="Control which tools Claude can use without asking. Rules use the format Tool(specifier), e.g. Bash(npm run *) or Read."
        saving={saving.permissions ?? false}
        saveError={saveErrors.permissions ?? null}
        onSave={() =>
          saveSection('permissions', {
            permissions: {
              ...(defaultMode ? { defaultMode } : {}),
              allow: allowList.length ? allowList : undefined,
              deny: denyList.length ? denyList : undefined,
              ask: askList.length ? askList : undefined,
              additionalDirectories: additionalDirs.length
                ? additionalDirs
                : undefined,
            },
          })
        }
      >
        <FieldRow
          label="Default mode"
          tooltip="The permission mode applied at the start of each session. 'auto' lets Claude act without confirmation; 'default' asks for risky actions."
        >
          <Select
            value={defaultMode || '__default__'}
            onValueChange={(v) => setDefaultMode(v === '__default__' ? '' : v)}
          >
            <SelectTrigger>
              <SelectValue placeholder="— default —" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__default__">— default —</SelectItem>
              <SelectItem value="default">default</SelectItem>
              <SelectItem value="acceptEdits">acceptEdits</SelectItem>
              <SelectItem value="plan">plan</SelectItem>
              <SelectItem value="auto">auto</SelectItem>
              <SelectItem value="bypassPermissions">
                bypassPermissions
              </SelectItem>
            </SelectContent>
          </Select>
        </FieldRow>

        <FieldRow
          label="Allow list"
          tooltip="Tools Claude may use without prompting. Supports globs: Bash(npm run *), Read, Edit(./src/**)."
          helpText='Examples: "Bash(npm run *)", "Read(~/.zshrc)", "WebFetch(domain:example.com)"'
        >
          <StringListEditor
            value={allowList}
            onChange={setAllowList}
            placeholder="Bash(npm run *)"
          />
        </FieldRow>

        <FieldRow
          label="Deny list"
          tooltip="Tools Claude is never allowed to use, even in auto mode."
          helpText='Examples: "Bash(curl *)", "Read(./.env)", "Bash(rm -rf *)"'
        >
          <StringListEditor
            value={denyList}
            onChange={setDenyList}
            placeholder="Bash(curl *)"
          />
        </FieldRow>

        <FieldRow
          label="Ask list"
          tooltip="Tools that always require your confirmation, even when running in auto mode."
          helpText='Examples: "Bash(git push *)", "WebFetch"'
        >
          <StringListEditor
            value={askList}
            onChange={setAskList}
            placeholder="Bash(git push *)"
          />
        </FieldRow>

        <FieldRow
          label="Additional directories"
          tooltip="Extra directories Claude is allowed to read and write, beyond the current project directory."
          helpText='Supports ~ for home directory. Example: "~/shared-notes"'
        >
          <StringListEditor
            value={additionalDirs}
            onChange={setAdditionalDirs}
            placeholder="~/projects/shared"
          />
        </FieldRow>
      </SectionCard>

      {/* Hooks */}
      <SectionCard
        title="Hooks"
        description="Shell commands run at lifecycle events. Each rule specifies a matcher (tool name or glob) and a shell command."
        saving={saving.hooks ?? false}
        saveError={saveErrors.hooks ?? null}
        onSave={() => {
          const hooks: ClaudeSettings['hooks'] = {}
          for (const type of HOOK_TYPES) {
            const rules = hookRules[type].filter(
              (r) => r.matcher && r.hooks[0]?.command,
            )
            if (rules.length) hooks[type] = rules
          }
          saveSection('hooks', {
            hooks: Object.keys(hooks).length ? hooks : undefined,
          })
        }}
      >
        <div className="-mx-1">
          {HOOK_TYPES.map((type) => (
            <HookSubSection
              key={type}
              type={type}
              rules={hookRules[type]}
              onChange={(r) => setHookRules((prev) => ({ ...prev, [type]: r }))}
            />
          ))}
        </div>
        <p className="mt-3 text-muted-foreground text-xs">
          Matcher examples:{' '}
          <code className="rounded bg-muted px-1 font-mono">Bash</code>,{' '}
          <code className="rounded bg-muted px-1 font-mono">*</code>,{' '}
          <code className="rounded bg-muted px-1 font-mono">Edit</code>. Command
          runs in your default shell.
        </p>
      </SectionCard>

      {/* Attribution */}
      <SectionCard
        title="Attribution"
        description="Text appended to git commits and pull requests created by Claude."
        saving={saving.attribution ?? false}
        saveError={saveErrors.attribution ?? null}
        onSave={() =>
          saveSection('attribution', {
            attribution: {
              commit: commitAttrib || undefined,
              pr: prAttrib || undefined,
            },
          })
        }
      >
        <FieldRow
          label="Commit footer"
          tooltip="Text appended after the commit message body. Leave blank to use the default co-author line."
          helpText="Default: '🤖 Generated with Claude Code\n\nCo-Authored-By: Claude <noreply@anthropic.com>'"
        >
          <Textarea
            value={commitAttrib}
            onChange={(e) => setCommitAttrib(e.target.value)}
            rows={4}
            placeholder={
              '🤖 Generated with Claude Code\n\nCo-Authored-By: Claude <noreply@anthropic.com>'
            }
            className="font-mono"
          />
        </FieldRow>

        <FieldRow
          label="PR footer"
          tooltip="Text added to the PR description. Set to an empty string to suppress the default attribution."
        >
          <Input
            value={prAttrib}
            onChange={(e) => setPrAttrib(e.target.value)}
            placeholder="Generated with Claude Code"
          />
        </FieldRow>
      </SectionCard>

      {/* Backups */}
      <BackupsCard onRestored={reloadFromServer} />
    </div>
  )
}
