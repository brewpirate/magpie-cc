import { createFileRoute } from '@tanstack/react-router'
import {
  ArchiveRestore,
  Box,
  Check,
  ChevronDown,
  ChevronRight,
  Database,
  GitBranch,
  GitCommit,
  HelpCircle,
  Mic,
  Monitor,
  Plus,
  Puzzle,
  Server,
  Settings2,
  ShieldCheck,
  Sliders,
  Terminal,
  Trash2,
  Users,
  Zap,
} from 'lucide-react'
import type React from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'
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
import { mergeClassNames } from '@/components/ui/utils'
import { useCcSettings } from '@/hooks/useQueries'
import {
  api,
  type ClaudeSettings,
  type ClaudeSettingsBackup,
  type ClaudeSettingsHookRule,
  type ClaudeSettingsMcpServer,
  type ClaudeSettingsSshConfig,
} from '@/lib/api'

export const Route = createFileRoute('/cc-settings')({
  component: ClaudeSettingsPage,
})

// ── Primitive components ──────────────────────────────────────────────────────

/**
 * Layout primitive for one labelled setting row: a label with a help tooltip
 * in the left column and the control plus optional help text on the right.
 * Gives every field on the Claude-settings page a consistent two-column shape.
 */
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
}): React.ReactElement {
  return (
    <div className="grid grid-cols-[13rem_1fr] items-start gap-6 border-border border-b py-4 last:border-0">
      <div className="flex items-center gap-1.5 pt-1.5">
        <span className="font-medium text-foreground text-sm">{label}</span>
        <Tooltip content={tooltip}>
          <HelpCircle
            size={13}
            className="cursor-help text-muted-foreground/60 transition-colors hover:text-muted-foreground"
          />
        </Tooltip>
      </div>
      <div className="min-w-0">
        {children}
        {helpText && (
          <p className="mt-1.5 text-muted-foreground text-xs">{helpText}</p>
        )}
      </div>
    </div>
  )
}

/**
 * Accessible on/off switch primitive (ARIA `switch` role) with an optional
 * trailing label. The reusable boolean control for the settings page's many
 * toggle fields.
 */
function ToggleField({
  checked,
  onChange,
  label,
}: {
  checked: boolean
  onChange: (next: boolean) => void
  label?: string
}): React.ReactElement {
  return (
    <label className="flex w-fit cursor-pointer items-center gap-2.5">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={(): void => onChange(!checked)}
        className={mergeClassNames(
          'relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
          checked ? 'bg-primary' : 'bg-muted',
        )}
      >
        <span
          className={mergeClassNames(
            'pointer-events-none inline-block h-4 w-4 rounded-full bg-white shadow ring-0 transition-transform duration-200',
            checked ? 'translate-x-4' : 'translate-x-0',
          )}
        />
      </button>
      {label && (
        <span className="select-none text-muted-foreground text-sm">
          {label}
        </span>
      )}
    </label>
  )
}

// ── KeyValueEditor ────────────────────────────────────────────────────────────

/** One editable key/value row in {@link KeyValueEditor}; `id` is a stable React
 *  key so reordering or editing a row doesn't remount its inputs. */
interface KVEntry {
  id: string
  key: string
  value: string
}

/**
 * Expands a `Record<string, string>` into the row array {@link KeyValueEditor}
 * edits, assigning each row a stable id from its index. Bridges the flat object
 * the settings store keeps and the ordered, individually-keyed rows the UI needs.
 */
function deriveRowsFromValue(value: Record<string, string>): KVEntry[] {
  return Object.entries(value).map(([key, entryValue], rowIndex) => ({
    id: String(rowIndex),
    key,
    value: entryValue,
  }))
}

/**
 * Reusable editor for a string-to-string map (e.g. environment variables):
 * add / edit / remove rows, emitting the rebuilt object via `onChange`. Used
 * across the settings page wherever a free-form key/value map is configured.
 */
function KeyValueEditor({
  value,
  onChange,
  keyPlaceholder = 'KEY',
  valuePlaceholder = 'value',
}: {
  value: Record<string, string>
  onChange: (next: Record<string, string>) => void
  keyPlaceholder?: string
  valuePlaceholder?: string
}): React.ReactElement {
  const [rows, setRows] = useState<KVEntry[]>(() => deriveRowsFromValue(value))
  const [valueSnapshot, setValueSnapshot] = useState(value)

  // Reset `rows` when the parent's `value` changes externally. Uses React's
  // "Adjusting state when a prop changes" state-during-render pattern
  // (react.dev/learn/you-might-not-need-an-effect) instead of useEffect — an
  // effect needs `rows` in its deps to read them honestly, but including it
  // would re-trigger the very reset this guard prevents (clicking "Add row" →
  // onChange → parent value update → effect → rows reset → empty row vanishes).
  if (value !== valueSnapshot) {
    setValueSnapshot(value)
    const emitted: Record<string, string> = {}
    for (const row of rows)
      if (row.key.trim()) emitted[row.key.trim()] = row.value
    const sameKeys =
      Object.keys(emitted).length === Object.keys(value).length &&
      Object.keys(emitted).every((key) => emitted[key] === value[key])
    if (!sameKeys) {
      setRows(deriveRowsFromValue(value))
    }
  }

  function update(next: KVEntry[]): void {
    setRows(next)
    const mapping: Record<string, string> = {}
    for (const row of next)
      if (row.key.trim()) mapping[row.key.trim()] = row.value
    onChange(mapping)
  }

  return (
    <div className="space-y-2">
      {rows.map((row) => (
        <div key={row.id} className="flex items-center gap-2">
          <Input
            value={row.key}
            onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
              update(
                rows.map((kvEntry) =>
                  kvEntry.id === row.id
                    ? { ...kvEntry, key: event.target.value }
                    : kvEntry,
                ),
              )
            }
            placeholder={keyPlaceholder}
            className="w-2/5 font-mono"
          />
          <Input
            value={row.value}
            onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
              update(
                rows.map((kvEntry) =>
                  kvEntry.id === row.id
                    ? { ...kvEntry, value: event.target.value }
                    : kvEntry,
                ),
              )
            }
            placeholder={valuePlaceholder}
            className="flex-1 font-mono"
          />
          <button
            type="button"
            onClick={(): void =>
              update(rows.filter((kvEntry) => kvEntry.id !== row.id))
            }
            className="shrink-0 p-1 text-muted-foreground transition-colors hover:text-status-red"
            aria-label="Remove row"
          >
            <Trash2 size={14} />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={(): void =>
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

// ── StringListEditor ──────────────────────────────────────────────────────────

/** One editable row in {@link StringListEditor}; `id` is a stable React key so
 *  editing or reordering a row doesn't remount its input. */
interface SLEntry {
  id: string
  value: string
}

/**
 * Reusable editor for an ordered list of strings (add / edit / remove),
 * emitting the rebuilt array via `onChange`. Used across the settings page
 * wherever a free-form string list is configured.
 */
function StringListEditor({
  value,
  onChange,
  placeholder = 'value',
}: {
  value: string[]
  onChange: (next: string[]) => void
  placeholder?: string
}): React.ReactElement {
  const [rows, setRows] = useState<SLEntry[]>(() =>
    value.map((entryValue, rowIndex) => ({
      id: String(rowIndex),
      value: entryValue,
    })),
  )

  useEffect(() => {
    setRows(
      value.map((entryValue, rowIndex) => ({
        id: String(rowIndex),
        value: entryValue,
      })),
    )
  }, [value.map])

  function update(nextRows: SLEntry[]): void {
    setRows(nextRows)
    onChange(nextRows.map((listEntry) => listEntry.value).filter(Boolean))
  }

  return (
    <div className="space-y-2">
      {rows.map((row) => (
        <div key={row.id} className="flex items-center gap-2">
          <Input
            value={row.value}
            onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
              update(
                rows.map((listEntry) =>
                  listEntry.id === row.id
                    ? { ...listEntry, value: event.target.value }
                    : listEntry,
                ),
              )
            }
            placeholder={placeholder}
            className="flex-1 font-mono"
          />
          <button
            type="button"
            onClick={(): void =>
              update(rows.filter((listEntry) => listEntry.id !== row.id))
            }
            className="shrink-0 p-1 text-muted-foreground transition-colors hover:text-status-red"
            aria-label="Remove entry"
          >
            <Trash2 size={14} />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={(): void =>
          update([...rows, { id: String(Date.now()), value: '' }])
        }
        className="flex items-center gap-1.5 px-1 py-1 text-muted-foreground text-xs transition-colors hover:text-foreground"
      >
        <Plus size={13} />
        Add entry
      </button>
    </div>
  )
}

// ── HookRulesEditor ───────────────────────────────────────────────────────────

/** One editable hook rule in {@link HookRulesEditor}: the `matcher` pattern and
 *  the `command` to run; `id` is a stable React key across edits. */
interface HookEntry {
  id: string
  matcher: string
  command: string
}

/**
 * Editor for the matcher/command pairs of a single hook type, emitting the
 * rebuilt rule array via `onChange`. Rendered inside each
 * {@link HookSubSection} so each Claude Code hook type gets its own rule list.
 */
function HookRulesEditor({
  rules,
  onChange,
}: {
  rules: ClaudeSettingsHookRule[]
  onChange: (next: ClaudeSettingsHookRule[]) => void
}): React.ReactElement {
  const [rows, setRows] = useState<HookEntry[]>(() =>
    rules.map((rule, ruleIndex) => ({
      id: String(ruleIndex),
      matcher: rule.matcher,
      command: rule.hooks[0]?.command ?? '',
    })),
  )

  useEffect(() => {
    setRows(
      rules.map((rule, ruleIndex) => ({
        id: String(ruleIndex),
        matcher: rule.matcher,
        command: rule.hooks[0]?.command ?? '',
      })),
    )
  }, [rules.map])

  function update(nextRows: HookEntry[]): void {
    setRows(nextRows)
    onChange(
      nextRows.map((hookRule) => ({
        matcher: hookRule.matcher,
        hooks: [{ type: 'command' as const, command: hookRule.command }],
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
                onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                  update(
                    rows.map((hookRule) =>
                      hookRule.id === row.id
                        ? { ...hookRule, matcher: event.target.value }
                        : hookRule,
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
                onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                  update(
                    rows.map((hookRule) =>
                      hookRule.id === row.id
                        ? { ...hookRule, command: event.target.value }
                        : hookRule,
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
            onClick={(): void =>
              update(rows.filter((hookRule) => hookRule.id !== row.id))
            }
            className="mt-5 shrink-0 p-1 text-muted-foreground transition-colors hover:text-status-red"
            aria-label="Remove rule"
          >
            <Trash2 size={14} />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={(): void =>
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

// ── McpServerEntry ────────────────────────────────────────────────────────────

/**
 * Collapsible card editing a single MCP server's name and configuration, with
 * a remove action. One row within {@link McpServersEditor}.
 */
function McpServerEntry({
  name,
  server,
  onChangeName,
  onChangeServer,
  onRemove,
}: {
  name: string
  server: ClaudeSettingsMcpServer
  onChangeName: (newName: string) => void
  onChangeServer: (server: ClaudeSettingsMcpServer) => void
  onRemove: () => void
}): React.ReactElement {
  const [open, setOpen] = useState(false)
  return (
    <div className="mb-2 overflow-hidden rounded-lg border border-border">
      <button
        type="button"
        onClick={(): void => setOpen((open) => !open)}
        className="flex w-full items-center justify-between bg-muted/50 px-4 py-3 transition-colors hover:bg-muted"
      >
        <div className="flex items-center gap-3">
          {open ? (
            <ChevronDown size={13} className="text-muted-foreground" />
          ) : (
            <ChevronRight size={13} className="text-muted-foreground" />
          )}
          <span className="font-medium font-mono text-foreground text-sm">
            {name || '(unnamed)'}
          </span>
          <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-muted-foreground text-xs">
            {server.type}
          </span>
          {server.command && (
            <span className="hidden truncate font-mono text-muted-foreground/60 text-xs sm:block">
              {server.command}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={(event: React.MouseEvent): void => {
            event.stopPropagation()
            onRemove()
          }}
          className="shrink-0 p-1 text-muted-foreground transition-colors hover:text-status-red"
          aria-label="Remove server"
        >
          <Trash2 size={14} />
        </button>
      </button>
      {open && (
        <div className="space-y-3 border-border border-t bg-card p-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="mb-1 text-muted-foreground text-xs">Server name</p>
              <Input
                value={name}
                onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                  onChangeName(event.target.value)
                }
                placeholder="my-server"
                className="font-mono"
              />
            </div>
            <div>
              <p className="mb-1 text-muted-foreground text-xs">Type</p>
              <Select
                value={server.type}
                onValueChange={(nextValue: string) =>
                  onChangeServer({
                    ...server,
                    type: nextValue as 'stdio' | 'sse',
                  })
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="stdio">stdio — subprocess</SelectItem>
                  <SelectItem value="sse">sse — HTTP stream</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div>
            <p className="mb-1 text-muted-foreground text-xs">
              {server.type === 'sse' ? 'URL' : 'Command'}
            </p>
            <Input
              value={server.command ?? ''}
              onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                onChangeServer({
                  ...server,
                  command: event.target.value || undefined,
                })
              }
              placeholder={
                server.type === 'sse' ? 'https://localhost:3000/sse' : 'npx'
              }
              className="font-mono"
            />
          </div>
          {server.type === 'stdio' && (
            <>
              <div>
                <p className="mb-1 text-muted-foreground text-xs">Arguments</p>
                <StringListEditor
                  value={server.args ?? []}
                  onChange={(args: string[]): void =>
                    onChangeServer({
                      ...server,
                      args: args.length > 0 ? args : undefined,
                    })
                  }
                  placeholder="-y @modelcontextprotocol/server-filesystem"
                />
              </div>
              <div>
                <p className="mb-1 text-muted-foreground text-xs">
                  Environment variables
                </p>
                <KeyValueEditor
                  value={server.env ?? {}}
                  onChange={(env: Record<string, string>) =>
                    onChangeServer({
                      ...server,
                      env: Object.keys(env).length > 0 ? env : undefined,
                    })
                  }
                />
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}

// ── McpServersEditor ──────────────────────────────────────────────────────────

/**
 * Editor for the full map of configured MCP servers: lists each as a
 * {@link McpServerEntry}, supports add / remove, and emits the rebuilt map via
 * `onChange`. The MCP-servers block of the Claude-settings page.
 */
function McpServersEditor({
  value,
  onChange,
}: {
  value: Record<string, ClaudeSettingsMcpServer>
  onChange: (next: Record<string, ClaudeSettingsMcpServer>) => void
}): React.ReactElement {
  const entries = Object.entries(value)

  function renameServer(oldName: string, newName: string): void {
    if (oldName === newName || !newName.trim()) return
    const next = { ...value }
    const server = next[oldName]
    delete next[oldName]
    next[newName.trim()] = server
    onChange(next)
  }

  function updateServer(name: string, server: ClaudeSettingsMcpServer): void {
    onChange({ ...value, [name]: server })
  }

  function removeServer(name: string): void {
    const next = { ...value }
    delete next[name]
    onChange(next)
  }

  function addServer(): void {
    const newName = `new-server-${Date.now()}`
    onChange({ ...value, [newName]: { type: 'stdio' } })
  }

  return (
    <div>
      {entries.length > 0 ? (
        <div className="mb-3">
          {entries.map(([name, server]) => (
            <McpServerEntry
              key={name}
              name={name}
              server={server}
              onChangeName={(newName: string): void =>
                renameServer(name, newName)
              }
              onChangeServer={(updated: ClaudeSettingsMcpServer): void =>
                updateServer(name, updated)
              }
              onRemove={(): void => removeServer(name)}
            />
          ))}
        </div>
      ) : (
        <p className="mb-3 text-muted-foreground text-sm">
          No MCP servers configured. Add one below.
        </p>
      )}
      <button
        type="button"
        onClick={addServer}
        className="flex items-center gap-1.5 px-1 py-1 text-muted-foreground text-xs transition-colors hover:text-foreground"
      >
        <Plus size={13} />
        Add server
      </button>
    </div>
  )
}

// ── SshConfigEntry ────────────────────────────────────────────────────────────

/**
 * Card editing a single SSH host configuration with a remove action. One row
 * within the SSH-config section of the Claude-settings page.
 */
function SshConfigEntry({
  config,
  onChange,
  onRemove,
}: {
  config: ClaudeSettingsSshConfig
  onChange: (config: ClaudeSettingsSshConfig) => void
  onRemove: () => void
}): React.ReactElement {
  const [open, setOpen] = useState(false)
  return (
    <div className="mb-2 overflow-hidden rounded-lg border border-border">
      <button
        type="button"
        onClick={(): void => setOpen((open) => !open)}
        className="flex w-full items-center justify-between bg-muted/50 px-4 py-3 transition-colors hover:bg-muted"
      >
        <div className="flex items-center gap-3">
          {open ? (
            <ChevronDown size={13} className="text-muted-foreground" />
          ) : (
            <ChevronRight size={13} className="text-muted-foreground" />
          )}
          <span className="font-medium text-foreground text-sm">
            {config.name || '(unnamed)'}
          </span>
          {config.sshHost && (
            <span className="font-mono text-muted-foreground/60 text-xs">
              {config.sshHost}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={(event: React.MouseEvent): void => {
            event.stopPropagation()
            onRemove()
          }}
          className="shrink-0 p-1 text-muted-foreground transition-colors hover:text-status-red"
          aria-label="Remove SSH config"
        >
          <Trash2 size={14} />
        </button>
      </button>
      {open && (
        <div className="space-y-3 border-border border-t bg-card p-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="mb-1 text-muted-foreground text-xs">Display name</p>
              <Input
                value={config.name}
                onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                  onChange({ ...config, name: event.target.value })
                }
                placeholder="My Server"
              />
            </div>
            <div>
              <p className="mb-1 text-muted-foreground text-xs">Host</p>
              <Input
                value={config.sshHost}
                onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                  onChange({ ...config, sshHost: event.target.value })
                }
                placeholder="user@hostname"
                className="font-mono"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="mb-1 text-muted-foreground text-xs">
                Port (default: 22)
              </p>
              <Input
                type="number"
                value={config.sshPort ?? ''}
                onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                  onChange({
                    ...config,
                    sshPort: event.target.value
                      ? Number(event.target.value)
                      : undefined,
                  })
                }
                placeholder="22"
                className="font-mono"
              />
            </div>
            <div>
              <p className="mb-1 text-muted-foreground text-xs">
                Start directory (optional)
              </p>
              <Input
                value={config.startDirectory ?? ''}
                onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                  onChange({
                    ...config,
                    startDirectory: event.target.value || undefined,
                  })
                }
                placeholder="~/projects"
                className="font-mono"
              />
            </div>
          </div>
          <div>
            <p className="mb-1 text-muted-foreground text-xs">
              Identity file (optional)
            </p>
            <Input
              value={config.sshIdentityFile ?? ''}
              onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                onChange({
                  ...config,
                  sshIdentityFile: event.target.value || undefined,
                })
              }
              placeholder="~/.ssh/id_ed25519"
              className="font-mono"
            />
          </div>
        </div>
      )}
    </div>
  )
}

// ── MarketplaceEntry ──────────────────────────────────────────────────────────

/** Shape of one plugin-marketplace source as the UI edits it: a name plus
 *  either a GitHub `repo` or a local `directory` `path`, keyed by `sourceType`. */
type MarketplaceConfig = {
  name: string
  sourceType: 'github' | 'directory'
  repo?: string
  path?: string
}

/**
 * Card editing a single plugin-marketplace source (GitHub repo or local
 * directory) with a remove action. One row within the marketplace section of
 * the Claude-settings page.
 */
function MarketplaceEntry({
  marketplace,
  onChange,
  onRemove,
}: {
  marketplace: MarketplaceConfig
  onChange: (marketplace: MarketplaceConfig) => void
  onRemove: () => void
}): React.ReactElement {
  const [open, setOpen] = useState(false)
  const sourceLabel =
    marketplace.sourceType === 'github'
      ? (marketplace.repo ?? '')
      : (marketplace.path ?? '')
  return (
    <div className="mb-2 overflow-hidden rounded-lg border border-border">
      <div className="flex items-center justify-between bg-muted/50 transition-colors hover:bg-muted">
        <button
          type="button"
          onClick={(): void => setOpen((open) => !open)}
          className="flex flex-1 items-center gap-3 px-4 py-3 text-left"
        >
          {open ? (
            <ChevronDown size={13} className="text-muted-foreground" />
          ) : (
            <ChevronRight size={13} className="text-muted-foreground" />
          )}
          <span className="font-medium text-foreground text-sm">
            {marketplace.name || '(unnamed)'}
          </span>
          {sourceLabel && (
            <span className="font-mono text-muted-foreground/60 text-xs">
              {marketplace.sourceType}/{sourceLabel}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={onRemove}
          className="shrink-0 p-1 pr-4 text-muted-foreground transition-colors hover:text-status-red"
          aria-label="Remove marketplace"
        >
          <Trash2 size={14} />
        </button>
      </div>
      {open && (
        <div className="space-y-3 border-border border-t bg-card p-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="mb-1 text-muted-foreground text-xs">Name</p>
              <Input
                value={marketplace.name}
                onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                  onChange({ ...marketplace, name: event.target.value })
                }
                placeholder="my-marketplace"
                className="font-mono"
              />
            </div>
            <div>
              <p className="mb-1 text-muted-foreground text-xs">Source type</p>
              <Select
                value={marketplace.sourceType}
                onValueChange={(value: string) =>
                  onChange({
                    ...marketplace,
                    sourceType: value as 'github' | 'directory',
                    repo: undefined,
                    path: undefined,
                  })
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="github">GitHub</SelectItem>
                  <SelectItem value="directory">Local directory</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          {marketplace.sourceType === 'github' && (
            <div>
              <p className="mb-1 text-muted-foreground text-xs">
                Repository (owner/repo)
              </p>
              <Input
                value={marketplace.repo ?? ''}
                onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                  onChange({
                    ...marketplace,
                    repo: event.target.value || undefined,
                  })
                }
                placeholder="owner/plugin-repo"
                className="font-mono"
              />
            </div>
          )}
          {marketplace.sourceType === 'directory' && (
            <div>
              <p className="mb-1 text-muted-foreground text-xs">Local path</p>
              <Input
                value={marketplace.path ?? ''}
                onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                  onChange({
                    ...marketplace,
                    path: event.target.value || undefined,
                  })
                }
                placeholder="/home/user/my-plugins"
                className="font-mono"
              />
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ── SectionCard ───────────────────────────────────────────────────────────────

/**
 * Wrapper card for one settings section: header (icon, title, description), a
 * dirty/saving/saved/error-aware save button, and the section's fields as
 * children. Gives every section on the Claude-settings page a consistent frame
 * and its own independent save lifecycle.
 */
function SectionCard({
  id,
  title,
  description,
  icon: Icon,
  accentClass,
  dirty,
  saving,
  saved,
  saveError,
  onSave,
  children,
}: {
  id: string
  title: string
  description: string
  icon: React.ElementType
  accentClass: string
  dirty: boolean
  saving: boolean
  saved: boolean
  saveError: string | null
  onSave: () => void
  children: React.ReactNode
}): React.ReactElement {
  const showButton = dirty || saving || saved
  return (
    <Card id={id} className={mergeClassNames('border-l-2', accentClass)}>
      <CardHeader>
        <div className="flex items-center gap-2.5">
          <Icon size={15} className="shrink-0 text-muted-foreground" />
          <CardTitle>{title}</CardTitle>
        </div>
        <CardDescription className="ml-6">{description}</CardDescription>
      </CardHeader>
      <CardContent>{children}</CardContent>
      <CardFooter>
        {saveError && (
          <p className="mr-auto font-mono text-status-red text-xs">
            {saveError}
          </p>
        )}
        {showButton && (
          <Button
            variant="primary"
            size="sm"
            onClick={onSave}
            disabled={saving || saved}
            className={mergeClassNames(
              'ml-auto transition-colors',
              saved && 'bg-status-green hover:bg-status-green',
            )}
          >
            {saving && 'Saving…'}
            {saved && (
              <span className="flex items-center gap-1.5">
                <Check size={13} />
                Saved
              </span>
            )}
            {!(saving || saved) && 'Save'}
          </Button>
        )}
      </CardFooter>
    </Card>
  )
}

// ── HookSubSection ────────────────────────────────────────────────────────────

/** The Claude Code hook lifecycle points the settings page lets users wire
 *  commands into; drives one {@link HookSubSection} per entry. */
const HOOK_TYPES = [
  'PreToolUse',
  'PostToolUse',
  'Notification',
  'Stop',
  'SubagentStop',
] as const
/** A single hook lifecycle point, derived from {@link HOOK_TYPES}. */
type HookType = (typeof HOOK_TYPES)[number]

/** Human-readable explanation of when each hook type fires, shown as inline
 *  help in {@link HookSubSection}'s header. */
const HOOK_DESCRIPTIONS: Record<HookType, string> = {
  PreToolUse: 'Runs before a tool is invoked. Matcher matches tool names.',
  PostToolUse: 'Runs after a tool completes. Matcher matches tool names.',
  Notification: 'Runs when Claude emits a notification.',
  Stop: 'Runs when the main session stops.',
  SubagentStop: 'Runs when a subagent session stops.',
}

/**
 * Collapsible section for one hook type, showing its rule count and
 * description and wrapping a {@link HookRulesEditor} for its rules. One entry
 * per {@link HookType} in the hooks section of the settings page.
 */
function HookSubSection({
  type,
  rules,
  onChange,
}: {
  type: HookType
  rules: ClaudeSettingsHookRule[]
  onChange: (next: ClaudeSettingsHookRule[]) => void
}): React.ReactElement {
  const [open, setOpen] = useState(false)
  return (
    <div className="mb-2 overflow-hidden rounded-lg border border-border">
      <button
        type="button"
        onClick={(): void => setOpen((open) => !open)}
        className="flex w-full items-center justify-between bg-muted/50 px-4 py-3 transition-colors hover:bg-muted"
      >
        <div className="flex items-center gap-3">
          {open ? (
            <ChevronDown size={13} className="text-muted-foreground" />
          ) : (
            <ChevronRight size={13} className="text-muted-foreground" />
          )}
          <span className="font-medium text-foreground text-sm">{type}</span>
          {rules.length > 0 ? (
            <span className="rounded-full bg-primary/15 px-2 py-0.5 font-mono text-primary text-xs">
              {rules.length} rule{rules.length !== 1 ? 's' : ''}
            </span>
          ) : (
            <span className="text-muted-foreground/50 text-xs">no rules</span>
          )}
        </div>
        <span className="hidden text-muted-foreground text-xs sm:block">
          {HOOK_DESCRIPTIONS[type]}
        </span>
      </button>
      {open && (
        <div className="border-border border-t bg-card p-4">
          <HookRulesEditor rules={rules} onChange={onChange} />
        </div>
      )}
    </div>
  )
}

// ── BackupsCard ───────────────────────────────────────────────────────────────

/** Cap on how many recent settings backups the card lists, so a long backup
 *  history doesn't flood the section. */
const MAX_BACKUPS_DISPLAY = 10

/**
 * Card listing recent settings.json backups with a restore action, calling
 * `onRestored` so the page can reload the freshly restored settings. The
 * recovery surface of the Claude-settings page.
 */
function BackupsCard({
  onRestored,
}: {
  onRestored: () => void
}): React.ReactElement {
  const [backups, setBackups] = useState<ClaudeSettingsBackup[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [restoring, setRestoring] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(() => {
    setLoading(true)
    api
      .ccSettingsBackups()
      .then((response) => {
        setBackups(response.backups)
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

  async function restore(filename: string): Promise<void> {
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

  async function deleteBackup(filename: string): Promise<void> {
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

  function formatTs(timestamp: string): string {
    try {
      return new Date(timestamp).toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    } catch {
      return timestamp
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
            {backups.slice(0, MAX_BACKUPS_DISPLAY).map((backup) => (
              <div
                key={backup.filename}
                className="flex items-center justify-between gap-4 border-border border-b py-2.5 last:border-0"
              >
                <div className="min-w-0 flex-1">
                  <span className="text-foreground text-sm">
                    {formatTs(backup.timestamp)}
                  </span>
                  <span className="ml-3 font-mono text-muted-foreground text-xs">
                    {formatSize(backup.size_bytes)}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={(): void => {
                      void restore(backup.filename)
                    }}
                    disabled={
                      restoring === backup.filename ||
                      deleting === backup.filename
                    }
                    className="rounded-lg border border-border px-3 py-1 text-muted-foreground text-xs transition-colors hover:bg-muted hover:text-foreground disabled:opacity-40"
                  >
                    {restoring === backup.filename ? 'Restoring…' : 'Restore'}
                  </button>
                  <button
                    type="button"
                    onClick={(): void => {
                      void deleteBackup(backup.filename)
                    }}
                    disabled={
                      restoring === backup.filename ||
                      deleting === backup.filename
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

// ── Main page ─────────────────────────────────────────────────────────────────

/** Built-in model ids offered in the model picker; a user can still type a
 *  custom id, so this is a convenience list rather than an exhaustive allowlist. */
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

/**
 * Renders the `/cc-settings` screen: the full editor for Claude Code's
 * `settings.json` — general/model options, environment, hooks, MCP servers,
 * SSH configs, plugin marketplaces, and backups — with per-section save. The
 * single place to view and edit the live Claude Code configuration.
 */
function ClaudeSettingsPage(): React.ReactElement {
  const { data, isLoading, isError, error, refetch } = useCcSettings()

  const serverSettingsRef = useRef<ClaudeSettings>({})
  const initializedRef = useRef(false)

  // ── General ────────────────────────────────────────────────────
  const [model, setModel] = useState('')
  const [useCustomModel, setUseCustomModel] = useState(false)
  const [availableModels, setAvailableModels] = useState<string[]>([])
  const [autoUpdatesChannel, setAutoUpdatesChannel] = useState<
    'stable' | 'latest' | ''
  >('')
  const [minimumVersion, setMinimumVersion] = useState('')
  const [language, setLanguage] = useState('')
  const [defaultShell, setDefaultShell] = useState<'bash' | 'powershell' | ''>(
    '',
  )
  const [cleanupDays, setCleanupDays] = useState<number | ''>(30)

  // ── Model & Thinking ───────────────────────────────────────────
  const [effortLevel, setEffortLevel] = useState('')
  const [alwaysThinking, setAlwaysThinking] = useState(false)
  const [showThinkingSummaries, setShowThinkingSummaries] = useState(false)

  // ── UI & Display ───────────────────────────────────────────────
  const [theme, setTheme] = useState<'dark' | 'light' | 'system' | ''>('')
  const [tui, setTui] = useState<'fullscreen' | 'default' | ''>('')
  const [editorMode, setEditorMode] = useState<'normal' | 'vim'>('normal')
  const [viewMode, setViewMode] = useState<'default' | 'verbose' | 'focus'>(
    'default',
  )
  const [notifChannel, setNotifChannel] = useState('auto')
  const [autoScroll, setAutoScroll] = useState(true)
  const [awaySummary, setAwaySummary] = useState(true)
  const [showDuration, setShowDuration] = useState(false)
  const [terminalProgressBar, setTerminalProgressBar] = useState(true)
  const [syntaxHighlightingDisabled, setSyntaxHighlightingDisabled] =
    useState(false)
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false)
  const [spinnerTipsEnabled, setSpinnerTipsEnabled] = useState(true)

  // ── Files & Memory ─────────────────────────────────────────────
  const [respectGitignore, setRespectGitignore] = useState(true)
  const [autoMemoryEnabled, setAutoMemoryEnabled] = useState(true)
  const [autoMemoryDirectory, setAutoMemoryDirectory] = useState('')
  const [plansDirectory, setPlansDirectory] = useState('')

  // ── Environment ────────────────────────────────────────────────
  const [envVars, setEnvVars] = useState<Record<string, string>>({})
  const [apiKeyHelper, setApiKeyHelper] = useState('')

  // ── Permissions ────────────────────────────────────────────────
  const [defaultMode, setDefaultMode] = useState('')
  const [allowList, setAllowList] = useState<string[]>([])
  const [denyList, setDenyList] = useState<string[]>([])
  const [askList, setAskList] = useState<string[]>([])
  const [additionalDirs, setAdditionalDirs] = useState<string[]>([])
  const [disableBypassMode, setDisableBypassMode] = useState(false)
  const [skipDangerousPrompt, setSkipDangerousPrompt] = useState(false)

  // ── Hooks ──────────────────────────────────────────────────────
  const [hookRules, setHookRules] = useState<
    Record<HookType, ClaudeSettingsHookRule[]>
  >({
    PreToolUse: [],
    PostToolUse: [],
    Notification: [],
    Stop: [],
    SubagentStop: [],
  })

  // ── MCP Servers ────────────────────────────────────────────────
  const [mcpServers, setMcpServers] = useState<
    Record<string, ClaudeSettingsMcpServer>
  >({})
  const [enableAllProjectMcp, setEnableAllProjectMcp] = useState(false)
  const [enabledMcpjsonServers, setEnabledMcpjsonServers] = useState<string[]>(
    [],
  )
  const [disabledMcpjsonServers, setDisabledMcpjsonServers] = useState<
    string[]
  >([])

  // ── Attribution ────────────────────────────────────────────────
  const [commitAttrib, setCommitAttrib] = useState('')
  const [prAttrib, setPrAttrib] = useState('')
  const [includeGitInstructions, setIncludeGitInstructions] = useState(true)
  const [prUrlTemplate, setPrUrlTemplate] = useState('')

  // ── Agent Teams ────────────────────────────────────────────────
  const [teammateMode, setTeammateMode] = useState<
    'auto' | 'in-process' | 'tmux' | ''
  >('')

  // ── Voice ──────────────────────────────────────────────────────
  const [voiceEnabled, setVoiceEnabled] = useState(false)
  const [voiceMode, setVoiceMode] = useState<'hold' | 'tap'>('hold')
  const [voiceAutoSubmit, setVoiceAutoSubmit] = useState(false)

  // ── Worktrees ──────────────────────────────────────────────────
  const [worktreeBaseRef, setWorktreeBaseRef] = useState<'fresh' | 'head'>(
    'fresh',
  )
  const [worktreeSymlinkDirs, setWorktreeSymlinkDirs] = useState<string[]>([])
  const [worktreeSparsePaths, setWorktreeSparsePaths] = useState<string[]>([])

  // ── Sandbox ────────────────────────────────────────────────────
  const [sandboxEnabled, setSandboxEnabled] = useState(false)
  const [sandboxFailIfUnavailable, setSandboxFailIfUnavailable] =
    useState(false)
  const [sandboxAutoAllow, setSandboxAutoAllow] = useState(true)
  const [sandboxAllowUnsandboxed, setSandboxAllowUnsandboxed] = useState(true)
  const [sandboxExcludedCommands, setSandboxExcludedCommands] = useState<
    string[]
  >([])
  const [sandboxFsAllowWrite, setSandboxFsAllowWrite] = useState<string[]>([])
  const [sandboxFsDenyWrite, setSandboxFsDenyWrite] = useState<string[]>([])
  const [sandboxFsDenyRead, setSandboxFsDenyRead] = useState<string[]>([])
  const [sandboxFsAllowRead, setSandboxFsAllowRead] = useState<string[]>([])
  const [sandboxNetAllowedDomains, setSandboxNetAllowedDomains] = useState<
    string[]
  >([])
  const [sandboxNetDeniedDomains, setSandboxNetDeniedDomains] = useState<
    string[]
  >([])

  // ── SSH ────────────────────────────────────────────────────────
  const [sshConfigs, setSshConfigs] = useState<ClaudeSettingsSshConfig[]>([])

  // ── Plugins ────────────────────────────────────────────────────
  const [enabledPlugins, setEnabledPlugins] = useState<Record<string, boolean>>(
    {},
  )
  const [marketplaces, setMarketplaces] = useState<MarketplaceConfig[]>([])

  // ── Saving ─────────────────────────────────────────────────────
  const [saving, setSaving] = useState<Record<string, boolean>>({})
  const [saved, setSaved] = useState<Record<string, boolean>>({})
  const [saveErrors, setSaveErrors] = useState<Record<string, string | null>>(
    {},
  )
  const [dirty, setDirty] = useState<Record<string, boolean>>({})

  const markDirty = useCallback(
    (section: string) => setDirty((prev) => ({ ...prev, [section]: true })),
    [],
  )

  useEffect(() => {
    if (!data) return
    serverSettingsRef.current = data.settings
    if (initializedRef.current) return
    initializedRef.current = true
    const settings = data.settings

    setModel(settings.model ?? '')
    setUseCustomModel(
      settings.model !== undefined &&
        settings.model !== '' &&
        !KNOWN_MODELS.includes(settings.model),
    )
    setAvailableModels(settings.availableModels ?? [])
    setAutoUpdatesChannel(settings.autoUpdatesChannel ?? '')
    setMinimumVersion(settings.minimumVersion ?? '')
    setLanguage(settings.language ?? '')
    setDefaultShell(settings.defaultShell ?? '')
    setCleanupDays(settings.cleanupPeriodDays ?? 30)

    setEffortLevel(settings.effortLevel ?? '')
    setAlwaysThinking(settings.alwaysThinkingEnabled ?? false)
    setShowThinkingSummaries(settings.showThinkingSummaries ?? false)

    setTheme(settings.theme ?? '')
    setTui(settings.tui ?? '')
    setEditorMode(settings.editorMode ?? 'normal')
    setViewMode(settings.viewMode ?? 'default')
    setNotifChannel(settings.preferredNotifChannel ?? 'auto')
    setAutoScroll(settings.autoScrollEnabled ?? true)
    setAwaySummary(settings.awaySummaryEnabled ?? true)
    setShowDuration(settings.showTurnDuration ?? false)
    setTerminalProgressBar(settings.terminalProgressBarEnabled ?? true)
    setSyntaxHighlightingDisabled(settings.syntaxHighlightingDisabled ?? false)
    setPrefersReducedMotion(settings.prefersReducedMotion ?? false)
    setSpinnerTipsEnabled(settings.spinnerTipsEnabled ?? true)

    setRespectGitignore(settings.respectGitignore ?? true)
    setAutoMemoryEnabled(settings.autoMemoryEnabled ?? true)
    setAutoMemoryDirectory(settings.autoMemoryDirectory ?? '')
    setPlansDirectory(settings.plansDirectory ?? '')

    setEnvVars(settings.env ?? {})
    setApiKeyHelper(settings.apiKeyHelper ?? '')

    setDefaultMode(settings.permissions?.defaultMode ?? '')
    setAllowList(settings.permissions?.allow ?? [])
    setDenyList(settings.permissions?.deny ?? [])
    setAskList(settings.permissions?.ask ?? [])
    setAdditionalDirs(settings.permissions?.additionalDirectories ?? [])
    setDisableBypassMode(
      settings.permissions?.disableBypassPermissionsMode === 'disable',
    )
    setSkipDangerousPrompt(
      settings.permissions?.skipDangerousModePermissionPrompt ?? false,
    )

    setHookRules({
      PreToolUse: settings.hooks?.PreToolUse ?? [],
      PostToolUse: settings.hooks?.PostToolUse ?? [],
      Notification: settings.hooks?.Notification ?? [],
      Stop: settings.hooks?.Stop ?? [],
      SubagentStop: settings.hooks?.SubagentStop ?? [],
    })

    setMcpServers(settings.mcpServers ?? {})
    setEnableAllProjectMcp(settings.enableAllProjectMcpServers ?? false)
    setEnabledMcpjsonServers(settings.enabledMcpjsonServers ?? [])
    setDisabledMcpjsonServers(settings.disabledMcpjsonServers ?? [])

    setCommitAttrib(settings.attribution?.commit ?? '')
    setPrAttrib(settings.attribution?.pr ?? '')
    setIncludeGitInstructions(settings.includeGitInstructions ?? true)
    setPrUrlTemplate(settings.prUrlTemplate ?? '')

    setTeammateMode(settings.teammateMode ?? '')

    setVoiceEnabled(settings.voice?.enabled ?? false)
    setVoiceMode(settings.voice?.mode ?? 'hold')
    setVoiceAutoSubmit(settings.voice?.autoSubmit ?? false)

    setWorktreeBaseRef(settings.worktree?.baseRef ?? 'fresh')
    setWorktreeSymlinkDirs(settings.worktree?.symlinkDirectories ?? [])
    setWorktreeSparsePaths(settings.worktree?.sparsePaths ?? [])

    setSandboxEnabled(settings.sandbox?.enabled ?? false)
    setSandboxFailIfUnavailable(settings.sandbox?.failIfUnavailable ?? false)
    setSandboxAutoAllow(settings.sandbox?.autoAllowBashIfSandboxed ?? true)
    setSandboxAllowUnsandboxed(
      settings.sandbox?.allowUnsandboxedCommands ?? true,
    )
    setSandboxExcludedCommands(settings.sandbox?.excludedCommands ?? [])
    setSandboxFsAllowWrite(settings.sandbox?.filesystem?.allowWrite ?? [])
    setSandboxFsDenyWrite(settings.sandbox?.filesystem?.denyWrite ?? [])
    setSandboxFsDenyRead(settings.sandbox?.filesystem?.denyRead ?? [])
    setSandboxFsAllowRead(settings.sandbox?.filesystem?.allowRead ?? [])
    setSandboxNetAllowedDomains(settings.sandbox?.network?.allowedDomains ?? [])
    setSandboxNetDeniedDomains(settings.sandbox?.network?.deniedDomains ?? [])

    setSshConfigs(settings.sshConfigs ?? [])

    setEnabledPlugins(settings.enabledPlugins ?? {})
    setMarketplaces(
      Object.entries(settings.extraKnownMarketplaces ?? {}).map(
        ([name, config]) => ({
          name,
          sourceType: config.source.source,
          repo: config.source.repo,
          path: config.source.path,
        }),
      ),
    )

    setDirty({})
  }, [data])

  const saveSection = useCallback(
    async (key: string, partial: Partial<ClaudeSettings>) => {
      setSaving((saving) => ({ ...saving, [key]: true }))
      setSaveErrors((errors) => ({ ...errors, [key]: null }))
      try {
        const merged: ClaudeSettings = {
          ...serverSettingsRef.current,
          ...partial,
        }
        await api.saveCcSettings(merged)
        serverSettingsRef.current = merged
        setDirty((prev) => ({ ...prev, [key]: false }))
        setSaved((saved) => ({ ...saved, [key]: true }))
        setTimeout(
          () => setSaved((saved) => ({ ...saved, [key]: false })),
          2000,
        )
      } catch (err) {
        setSaveErrors((errors) => ({
          ...errors,
          [key]: err instanceof Error ? err.message : 'Save failed',
        }))
      } finally {
        setSaving((saving) => ({ ...saving, [key]: false }))
      }
    },
    [],
  )

  const reloadFromServer = useCallback(() => {
    initializedRef.current = false
    setDirty({})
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

  const NAV_SECTIONS = [
    { id: 'general', label: 'General', icon: Settings2 },
    { id: 'model', label: 'Model & Thinking', icon: Settings2 },
    { id: 'ux', label: 'UI & Display', icon: Sliders },
    { id: 'memory', label: 'Memory & Files', icon: Database },
    { id: 'env', label: 'Environment', icon: Terminal },
    { id: 'permissions', label: 'Permissions', icon: ShieldCheck },
    { id: 'hooks', label: 'Hooks', icon: Zap },
    { id: 'mcp', label: 'MCP Servers', icon: Server },
    { id: 'attribution', label: 'Attribution', icon: GitCommit },
    { id: 'teams', label: 'Agent Teams', icon: Users },
    { id: 'voice', label: 'Voice', icon: Mic },
    { id: 'worktrees', label: 'Worktrees', icon: GitBranch },
    { id: 'sandbox', label: 'Sandbox', icon: Box },
    { id: 'ssh', label: 'SSH', icon: Monitor },
    { id: 'plugins', label: 'Plugins', icon: Puzzle },
    { id: 'backups', label: 'Backups', icon: ArchiveRestore },
  ]

  return (
    <div className="flex gap-8">
      {/* Sticky section navigator */}
      <nav className="hidden w-44 shrink-0 xl:block">
        <div className="sticky top-6 space-y-0.5">
          <p className="mb-3 font-mono text-muted-foreground text-xs uppercase tracking-widest">
            Sections
          </p>
          {NAV_SECTIONS.map(({ id, label, icon: NavIcon }) => (
            <a
              key={id}
              href={`#${id}`}
              className="flex items-center gap-2 rounded-md px-2 py-1.5 text-muted-foreground text-sm transition-colors hover:bg-muted hover:text-foreground"
            >
              <NavIcon size={13} className="shrink-0" />
              {label}
            </a>
          ))}
        </div>
      </nav>

      <div className="min-w-0 flex-1 space-y-6">
        {/* Page header */}
        <div>
          <h2 className="font-semibold text-foreground text-lg">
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

        {data?.parseError && (
          <div className="rounded-lg border border-yellow-500/30 bg-yellow-500/10 px-4 py-3 text-sm text-yellow-400">
            <strong>Warning:</strong> Settings file contains invalid JSON and
            could not be loaded. The form shows empty defaults. Saving any
            section will overwrite the corrupted file.
          </div>
        )}

        {/* General */}
        <SectionCard
          id="general"
          icon={Settings2}
          accentClass="border-l-primary"
          title="General"
          description="Session language, update channel, shell, and cleanup behaviour."
          dirty={dirty.general ?? false}
          saving={saving.general ?? false}
          saved={saved.general ?? false}
          saveError={saveErrors.general ?? null}
          onSave={(): Promise<void> =>
            saveSection('general', {
              model: model || undefined,
              availableModels:
                availableModels.length > 0 ? availableModels : undefined,
              autoUpdatesChannel: autoUpdatesChannel || undefined,
              minimumVersion: minimumVersion || undefined,
              language: language || undefined,
              defaultShell: defaultShell || undefined,
              cleanupPeriodDays:
                cleanupDays === '' ? undefined : Number(cleanupDays),
            })
          }
        >
          <FieldRow
            label="Model"
            tooltip="The model Claude Code uses unless overridden per-session. Leave blank to use the default."
          >
            <Select
              value={useCustomModel ? '__custom__' : model || '__default__'}
              onValueChange={(nextValue: string): void => {
                if (nextValue === '__custom__') {
                  setUseCustomModel(true)
                  setModel('')
                } else if (nextValue === '__default__') {
                  setUseCustomModel(false)
                  setModel('')
                } else {
                  setUseCustomModel(false)
                  setModel(nextValue)
                }
                markDirty('general')
              }}
            >
              <SelectTrigger>
                <SelectValue placeholder="— default —" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__default__">— default —</SelectItem>
                {KNOWN_MODELS.map((modelId) => (
                  <SelectItem key={modelId} value={modelId}>
                    {modelId}
                  </SelectItem>
                ))}
                <SelectItem value="__custom__">Custom model ID…</SelectItem>
              </SelectContent>
            </Select>
            {useCustomModel && (
              <Input
                value={model}
                onChange={(
                  event: React.ChangeEvent<HTMLInputElement>,
                ): void => {
                  setModel(event.target.value)
                  markDirty('general')
                }}
                placeholder="Model ID (e.g. claude-opus-4-7)"
                className="mt-1.5"
              />
            )}
          </FieldRow>

          <FieldRow
            label="Available models"
            tooltip="Restrict which models users can select via /model, --model, or ANTHROPIC_MODEL. Leave empty for no restriction."
            helpText="One model ID per entry. If set, only these models appear in the picker."
          >
            <StringListEditor
              value={availableModels}
              onChange={(nextValue: string[]): void => {
                setAvailableModels(nextValue)
                markDirty('general')
              }}
              placeholder="claude-sonnet-4-6"
            />
          </FieldRow>

          <FieldRow
            label="Auto-updates"
            tooltip="Which release channel to track. 'stable' gets tested releases; 'latest' gets the newest features sooner."
          >
            <Select
              value={autoUpdatesChannel || '__default__'}
              onValueChange={(nextValue: string): void => {
                setAutoUpdatesChannel(
                  nextValue === '__default__'
                    ? ''
                    : (nextValue as 'stable' | 'latest'),
                )
                markDirty('general')
              }}
            >
              <SelectTrigger>
                <SelectValue placeholder="— default (latest) —" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__default__">
                  — default (latest) —
                </SelectItem>
                <SelectItem value="stable">stable</SelectItem>
                <SelectItem value="latest">latest</SelectItem>
              </SelectContent>
            </Select>
          </FieldRow>

          <FieldRow
            label="Minimum version"
            tooltip="Enforce a minimum Claude Code version. Sessions on older versions will be prompted to update."
            helpText='e.g. "2.1.100"'
          >
            <Input
              value={minimumVersion}
              onChange={(event: React.ChangeEvent<HTMLInputElement>): void => {
                setMinimumVersion(event.target.value)
                markDirty('general')
              }}
              placeholder="2.1.100"
              className="w-40 font-mono"
            />
          </FieldRow>

          <FieldRow
            label="Response language"
            tooltip="Ask Claude to respond in a specific language. Leave blank to use the default (English)."
            helpText='e.g. "japanese", "spanish", "french"'
          >
            <Input
              value={language}
              onChange={(event: React.ChangeEvent<HTMLInputElement>): void => {
                setLanguage(event.target.value)
                markDirty('general')
              }}
              placeholder="english"
            />
          </FieldRow>

          <FieldRow
            label="Default shell"
            tooltip="Shell used for Bash tool commands. 'powershell' is for Windows environments."
          >
            <Select
              value={defaultShell || '__default__'}
              onValueChange={(nextValue: string): void => {
                setDefaultShell(
                  nextValue === '__default__'
                    ? ''
                    : (nextValue as 'bash' | 'powershell'),
                )
                markDirty('general')
              }}
            >
              <SelectTrigger>
                <SelectValue placeholder="— default (bash) —" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__default__">— default (bash) —</SelectItem>
                <SelectItem value="bash">bash</SelectItem>
                <SelectItem value="powershell">powershell</SelectItem>
              </SelectContent>
            </Select>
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
              onChange={(event: React.ChangeEvent<HTMLInputElement>): void => {
                setCleanupDays(
                  event.target.value === '' ? '' : Number(event.target.value),
                )
                markDirty('general')
              }}
              className="w-32"
            />
          </FieldRow>
        </SectionCard>

        {/* Model & Thinking */}
        <SectionCard
          id="model"
          icon={Settings2}
          accentClass="border-l-primary"
          title="Model & Thinking"
          description="Effort level, extended thinking, and thinking summary display."
          dirty={dirty.model ?? false}
          saving={saving.model ?? false}
          saved={saved.model ?? false}
          saveError={saveErrors.model ?? null}
          onSave={(): Promise<void> =>
            saveSection('model', {
              effortLevel:
                (effortLevel as ClaudeSettings['effortLevel']) || undefined,
              alwaysThinkingEnabled: alwaysThinking,
              showThinkingSummaries,
            })
          }
        >
          <FieldRow
            label="Effort level"
            tooltip="Controls thinking budget. 'high' and 'xhigh' use extended thinking and consume more tokens."
          >
            <Select
              value={effortLevel || '__default__'}
              onValueChange={(nextValue: string): void => {
                setEffortLevel(nextValue === '__default__' ? '' : nextValue)
                markDirty('model')
              }}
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
              onChange={(nextValue: boolean): void => {
                setAlwaysThinking(nextValue)
                markDirty('model')
              }}
              label="Enable extended thinking"
            />
          </FieldRow>

          <FieldRow
            label="Thinking summaries"
            tooltip="Show a brief summary of extended thinking when it runs."
          >
            <ToggleField
              checked={showThinkingSummaries}
              onChange={(nextValue: boolean): void => {
                setShowThinkingSummaries(nextValue)
                markDirty('model')
              }}
              label="Show extended thinking summaries"
            />
          </FieldRow>
        </SectionCard>

        {/* UI & Display */}
        <SectionCard
          id="ux"
          icon={Sliders}
          accentClass="border-l-status-cyan"
          title="UI & Display"
          description="Terminal layout, theme, input mode, notifications, and display toggles."
          dirty={dirty.ux ?? false}
          saving={saving.ux ?? false}
          saved={saved.ux ?? false}
          saveError={saveErrors.ux ?? null}
          onSave={(): Promise<void> =>
            saveSection('ux', {
              theme: (theme as ClaudeSettings['theme']) || undefined,
              tui: (tui as ClaudeSettings['tui']) || undefined,
              editorMode,
              viewMode,
              preferredNotifChannel: notifChannel || undefined,
              autoScrollEnabled: autoScroll,
              awaySummaryEnabled: awaySummary,
              showTurnDuration: showDuration,
              terminalProgressBarEnabled: terminalProgressBar,
              syntaxHighlightingDisabled:
                syntaxHighlightingDisabled || undefined,
              prefersReducedMotion: prefersReducedMotion || undefined,
              spinnerTipsEnabled,
            })
          }
        >
          <FieldRow
            label="Theme"
            tooltip="Color theme for the Claude Code terminal UI."
          >
            <Select
              value={theme || '__default__'}
              onValueChange={(nextValue: string): void => {
                setTheme(
                  nextValue === '__default__'
                    ? ''
                    : (nextValue as 'dark' | 'light' | 'system'),
                )
                markDirty('ux')
              }}
            >
              <SelectTrigger>
                <SelectValue placeholder="— default —" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__default__">— default —</SelectItem>
                <SelectItem value="dark">dark</SelectItem>
                <SelectItem value="light">light</SelectItem>
                <SelectItem value="system">system</SelectItem>
              </SelectContent>
            </Select>
          </FieldRow>

          <FieldRow
            label="UI mode"
            tooltip="'fullscreen' uses the full terminal with rich rendering. 'default' uses a simpler inline layout."
          >
            <Select
              value={tui || '__default__'}
              onValueChange={(nextValue: string): void => {
                setTui(
                  nextValue === '__default__'
                    ? ''
                    : (nextValue as 'fullscreen' | 'default'),
                )
                markDirty('ux')
              }}
            >
              <SelectTrigger>
                <SelectValue placeholder="— default —" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__default__">— default —</SelectItem>
                <SelectItem value="fullscreen">fullscreen</SelectItem>
                <SelectItem value="default">default</SelectItem>
              </SelectContent>
            </Select>
          </FieldRow>

          <FieldRow
            label="Editor mode"
            tooltip="Key bindings for the input field. 'vim' enables vi-style editing."
          >
            <Select
              value={editorMode}
              onValueChange={(nextValue: string): void => {
                setEditorMode(nextValue as 'normal' | 'vim')
                markDirty('ux')
              }}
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
              onValueChange={(nextValue: string): void => {
                setViewMode(nextValue as 'default' | 'verbose' | 'focus')
                markDirty('ux')
              }}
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
            <Select
              value={notifChannel}
              onValueChange={(nextValue: string): void => {
                setNotifChannel(nextValue)
                markDirty('ux')
              }}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="auto">auto</SelectItem>
                <SelectItem value="terminal_bell">terminal_bell</SelectItem>
                <SelectItem value="iterm2">iterm2</SelectItem>
                <SelectItem value="iterm2_with_bell">
                  iterm2_with_bell
                </SelectItem>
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
              onChange={(nextValue: boolean): void => {
                setAutoScroll(nextValue)
                markDirty('ux')
              }}
              label="Scroll to latest output"
            />
          </FieldRow>

          <FieldRow
            label="Away summary"
            tooltip="Show a session recap when you return after a long pause."
          >
            <ToggleField
              checked={awaySummary}
              onChange={(nextValue: boolean): void => {
                setAwaySummary(nextValue)
                markDirty('ux')
              }}
              label="Show recap on return"
            />
          </FieldRow>

          <FieldRow
            label="Show turn duration"
            tooltip="Display how long each turn took at the end of every response."
          >
            <ToggleField
              checked={showDuration}
              onChange={(nextValue: boolean): void => {
                setShowDuration(nextValue)
                markDirty('ux')
              }}
              label="Show timing after each turn"
            />
          </FieldRow>

          <FieldRow
            label="Terminal progress bar"
            tooltip="Show a progress bar in terminals that support it (ConEmu, Ghostty, iTerm2)."
          >
            <ToggleField
              checked={terminalProgressBar}
              onChange={(nextValue: boolean): void => {
                setTerminalProgressBar(nextValue)
                markDirty('ux')
              }}
              label="Show terminal progress bar"
            />
          </FieldRow>

          <FieldRow
            label="Spinner tips"
            tooltip="Show helpful tips in the spinner while Claude is working."
          >
            <ToggleField
              checked={spinnerTipsEnabled}
              onChange={(nextValue: boolean): void => {
                setSpinnerTipsEnabled(nextValue)
                markDirty('ux')
              }}
              label="Show spinner tips"
            />
          </FieldRow>

          <FieldRow
            label="Syntax highlighting"
            tooltip="Disable to turn off code syntax highlighting in responses."
          >
            <ToggleField
              checked={!syntaxHighlightingDisabled}
              onChange={(nextValue: boolean): void => {
                setSyntaxHighlightingDisabled(!nextValue)
                markDirty('ux')
              }}
              label="Highlight code syntax"
            />
          </FieldRow>

          <FieldRow
            label="Reduced motion"
            tooltip="Reduce or disable UI animations for accessibility."
          >
            <ToggleField
              checked={prefersReducedMotion}
              onChange={(nextValue: boolean): void => {
                setPrefersReducedMotion(nextValue)
                markDirty('ux')
              }}
              label="Prefer reduced motion"
            />
          </FieldRow>
        </SectionCard>

        {/* Memory & Files */}
        <SectionCard
          id="memory"
          icon={Database}
          accentClass="border-l-status-green"
          title="Memory & Files"
          description="Auto memory, plans storage, and gitignore behaviour."
          dirty={dirty.memory ?? false}
          saving={saving.memory ?? false}
          saved={saved.memory ?? false}
          saveError={saveErrors.memory ?? null}
          onSave={(): Promise<void> =>
            saveSection('memory', {
              respectGitignore: respectGitignore || undefined,
              autoMemoryEnabled: autoMemoryEnabled || undefined,
              autoMemoryDirectory: autoMemoryDirectory || undefined,
              plansDirectory: plansDirectory || undefined,
            })
          }
        >
          <FieldRow
            label="Auto memory"
            tooltip="Automatically build and maintain memory files from conversations."
          >
            <ToggleField
              checked={autoMemoryEnabled}
              onChange={(nextValue: boolean): void => {
                setAutoMemoryEnabled(nextValue)
                markDirty('memory')
              }}
              label="Enable auto memory"
            />
          </FieldRow>

          <FieldRow
            label="Memory directory"
            tooltip="Custom directory for auto memory files. Defaults to ~/.claude/memory/."
            helpText="Absolute path or ~/relative. Leave blank to use the default."
          >
            <Input
              value={autoMemoryDirectory}
              onChange={(event: React.ChangeEvent<HTMLInputElement>): void => {
                setAutoMemoryDirectory(event.target.value)
                markDirty('memory')
              }}
              placeholder="~/.claude/memory"
              className="font-mono"
            />
          </FieldRow>

          <FieldRow
            label="Plans directory"
            tooltip="Where plan files are stored. Defaults to ~/.claude/plans."
            helpText="Absolute path or ~/relative."
          >
            <Input
              value={plansDirectory}
              onChange={(event: React.ChangeEvent<HTMLInputElement>): void => {
                setPlansDirectory(event.target.value)
                markDirty('memory')
              }}
              placeholder="~/.claude/plans"
              className="font-mono"
            />
          </FieldRow>

          <FieldRow
            label="Respect .gitignore"
            tooltip="Whether the @ file picker respects .gitignore patterns (default: enabled)."
          >
            <ToggleField
              checked={respectGitignore}
              onChange={(nextValue: boolean): void => {
                setRespectGitignore(nextValue)
                markDirty('memory')
              }}
              label="Respect .gitignore in file picker"
            />
          </FieldRow>
        </SectionCard>

        {/* Environment Variables */}
        <SectionCard
          id="env"
          icon={Terminal}
          accentClass="border-l-status-amber"
          title="Environment Variables"
          description="Key-value pairs injected into every Claude Code session subprocess (tools and shell commands)."
          dirty={dirty.env ?? false}
          saving={saving.env ?? false}
          saved={saved.env ?? false}
          saveError={saveErrors.env ?? null}
          onSave={(): Promise<void> =>
            saveSection('env', {
              env: Object.keys(envVars).length > 0 ? envVars : undefined,
              apiKeyHelper: apiKeyHelper || undefined,
            })
          }
        >
          <FieldRow
            label="Variables"
            tooltip="Set in the environment of every tool Claude runs. Useful for OTEL, proxies, or custom flags."
            helpText="Sensitive values like API keys are better set in your shell profile."
          >
            <KeyValueEditor
              value={envVars}
              onChange={(nextValue: Record<string, string>): void => {
                setEnvVars(nextValue)
                markDirty('env')
              }}
              keyPlaceholder="VARIABLE_NAME"
              valuePlaceholder="value"
            />
          </FieldRow>

          <FieldRow
            label="API key helper"
            tooltip="Shell script path that outputs an auth value. Run with /bin/sh before each request. Output replaces the API key."
            helpText="e.g. a script that fetches a temporary credential from a secrets manager."
          >
            <Input
              value={apiKeyHelper}
              onChange={(event: React.ChangeEvent<HTMLInputElement>): void => {
                setApiKeyHelper(event.target.value)
                markDirty('env')
              }}
              placeholder="/usr/local/bin/get-api-key.sh"
              className="font-mono"
            />
          </FieldRow>
        </SectionCard>

        {/* Permissions */}
        <SectionCard
          id="permissions"
          icon={ShieldCheck}
          accentClass="border-l-status-green"
          title="Permissions"
          description="Control which tools Claude can use without asking."
          dirty={dirty.permissions ?? false}
          saving={saving.permissions ?? false}
          saved={saved.permissions ?? false}
          saveError={saveErrors.permissions ?? null}
          onSave={(): Promise<void> =>
            saveSection('permissions', {
              permissions: {
                ...(defaultMode ? { defaultMode } : {}),
                allow: allowList.length > 0 ? allowList : undefined,
                deny: denyList.length > 0 ? denyList : undefined,
                ask: askList.length > 0 ? askList : undefined,
                additionalDirectories:
                  additionalDirs.length > 0 ? additionalDirs : undefined,
                disableBypassPermissionsMode: disableBypassMode
                  ? 'disable'
                  : undefined,
                skipDangerousModePermissionPrompt:
                  skipDangerousPrompt || undefined,
              },
            })
          }
        >
          <div className="mb-2 rounded-lg border border-border bg-muted/40 px-4 py-3">
            <p className="mb-1.5 font-medium text-foreground text-xs">
              Permission rule format
            </p>
            <div className="flex flex-wrap gap-x-6 gap-y-1 font-mono text-muted-foreground text-xs">
              <span>
                <code className="text-foreground">Bash(npm run *)</code> — glob
                on args
              </span>
              <span>
                <code className="text-foreground">Read(~/.zshrc)</code> —
                specific file
              </span>
              <span>
                <code className="text-foreground">Edit(./src/**)</code> —
                directory subtree
              </span>
              <span>
                <code className="text-foreground">
                  WebFetch(domain:example.com)
                </code>{' '}
                — domain lock
              </span>
              <span>
                <code className="text-foreground">Bash</code> — entire tool
              </span>
            </div>
          </div>

          <FieldRow
            label="Default mode"
            tooltip="The permission mode applied at the start of each session."
          >
            <Select
              value={defaultMode || '__default__'}
              onValueChange={(nextValue: string): void => {
                setDefaultMode(nextValue === '__default__' ? '' : nextValue)
                markDirty('permissions')
              }}
            >
              <SelectTrigger>
                <SelectValue placeholder="— default —" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__default__">— default —</SelectItem>
                <SelectItem value="default">
                  default — ask before risky actions
                </SelectItem>
                <SelectItem value="acceptEdits">
                  acceptEdits — auto-approve file edits
                </SelectItem>
                <SelectItem value="plan">
                  plan — read-only planning mode
                </SelectItem>
                <SelectItem value="auto">
                  auto — no confirmation prompts
                </SelectItem>
                <SelectItem value="dontAsk">
                  dontAsk — no confirmation prompts (alias)
                </SelectItem>
                <SelectItem value="bypassPermissions">
                  bypassPermissions — skip all checks
                </SelectItem>
              </SelectContent>
            </Select>
          </FieldRow>

          <FieldRow
            label="Allow list"
            tooltip="Tools Claude may use without prompting, even in default mode."
            helpText='Examples: "Bash(npm run *)", "Read(~/.zshrc)", "WebFetch(domain:example.com)"'
          >
            <StringListEditor
              value={allowList}
              onChange={(nextValue: string[]): void => {
                setAllowList(nextValue)
                markDirty('permissions')
              }}
              placeholder="Bash(npm run *)"
            />
          </FieldRow>

          <FieldRow
            label="Deny list"
            tooltip="Tools Claude is never allowed to use. Hard block — overrides allow."
            helpText='Examples: "Bash(curl *)", "Read(./.env)", "Bash(rm -rf *)"'
          >
            <StringListEditor
              value={denyList}
              onChange={(nextValue: string[]): void => {
                setDenyList(nextValue)
                markDirty('permissions')
              }}
              placeholder="Bash(curl *)"
            />
          </FieldRow>

          <FieldRow
            label="Ask list"
            tooltip="Tools that always require your confirmation, even in auto mode."
            helpText='Examples: "Bash(git push *)", "WebFetch"'
          >
            <StringListEditor
              value={askList}
              onChange={(nextValue: string[]): void => {
                setAskList(nextValue)
                markDirty('permissions')
              }}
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
              onChange={(nextValue: string[]): void => {
                setAdditionalDirs(nextValue)
                markDirty('permissions')
              }}
              placeholder="~/projects/shared"
            />
          </FieldRow>

          <FieldRow
            label="Disable bypass mode"
            tooltip="Prevent bypassPermissions mode from being used, even if requested. Set to enforce strict permission checking across all sessions."
          >
            <ToggleField
              checked={disableBypassMode}
              onChange={(nextValue: boolean): void => {
                setDisableBypassMode(nextValue)
                markDirty('permissions')
              }}
              label="Disable bypass permissions mode"
            />
          </FieldRow>

          <FieldRow
            label="Skip dangerous prompt"
            tooltip="Skip the confirmation prompt before entering bypassPermissions mode. Only relevant if bypass mode is not disabled."
          >
            <ToggleField
              checked={skipDangerousPrompt}
              onChange={(nextValue: boolean): void => {
                setSkipDangerousPrompt(nextValue)
                markDirty('permissions')
              }}
              label="Skip confirmation before bypass mode"
            />
          </FieldRow>
        </SectionCard>

        {/* Hooks */}
        <SectionCard
          id="hooks"
          icon={Zap}
          accentClass="border-l-status-orange"
          title="Hooks"
          description="Shell commands run at lifecycle events. Each rule specifies a matcher (tool name or glob) and a shell command."
          dirty={dirty.hooks ?? false}
          saving={saving.hooks ?? false}
          saved={saved.hooks ?? false}
          saveError={saveErrors.hooks ?? null}
          onSave={(): void => {
            const hooks: ClaudeSettings['hooks'] = {}
            for (const type of HOOK_TYPES) {
              const rules = hookRules[type].filter(
                (rule) => rule.matcher && rule.hooks[0]?.command,
              )
              if (rules.length > 0) hooks[type] = rules
            }
            saveSection('hooks', {
              hooks: Object.keys(hooks).length > 0 ? hooks : undefined,
            }).catch((_e) => {})
          }}
        >
          <div className="-mx-1">
            {HOOK_TYPES.map((type) => (
              <HookSubSection
                key={type}
                type={type}
                rules={hookRules[type]}
                onChange={(rules: ClaudeSettingsHookRule[]): void => {
                  setHookRules((prev) => ({ ...prev, [type]: rules }))
                  markDirty('hooks')
                }}
              />
            ))}
          </div>
          <p className="mt-3 text-muted-foreground text-xs">
            Matcher examples:{' '}
            <code className="rounded bg-muted px-1 font-mono">Bash</code>,{' '}
            <code className="rounded bg-muted px-1 font-mono">*</code>,{' '}
            <code className="rounded bg-muted px-1 font-mono">Edit</code>.
            Command runs in your default shell.
          </p>
        </SectionCard>

        {/* MCP Servers */}
        <SectionCard
          id="mcp"
          icon={Server}
          accentClass="border-l-status-cyan"
          title="MCP Servers"
          description="Model Context Protocol servers that extend Claude with additional tools and resources."
          dirty={dirty.mcp ?? false}
          saving={saving.mcp ?? false}
          saved={saved.mcp ?? false}
          saveError={saveErrors.mcp ?? null}
          onSave={(): Promise<void> =>
            saveSection('mcp', {
              mcpServers:
                Object.keys(mcpServers).length > 0 ? mcpServers : undefined,
              enableAllProjectMcpServers: enableAllProjectMcp || undefined,
              enabledMcpjsonServers:
                enabledMcpjsonServers.length > 0
                  ? enabledMcpjsonServers
                  : undefined,
              disabledMcpjsonServers:
                disabledMcpjsonServers.length > 0
                  ? disabledMcpjsonServers
                  : undefined,
            })
          }
        >
          <FieldRow
            label="Servers"
            tooltip="MCP servers defined here are available globally across all projects."
          >
            <McpServersEditor
              value={mcpServers}
              onChange={(
                nextValue: Record<string, ClaudeSettingsMcpServer>,
              ): void => {
                setMcpServers(nextValue)
                markDirty('mcp')
              }}
            />
          </FieldRow>

          <FieldRow
            label="Auto-approve project servers"
            tooltip="Automatically approve all servers listed in .mcp.json files in your projects without prompting."
          >
            <ToggleField
              checked={enableAllProjectMcp}
              onChange={(nextValue: boolean): void => {
                setEnableAllProjectMcp(nextValue)
                markDirty('mcp')
              }}
              label="Enable all project .mcp.json servers"
            />
          </FieldRow>

          <FieldRow
            label="Enabled .mcp.json servers"
            tooltip="Specific server names from project .mcp.json files to auto-approve. Leave empty to use the toggle above instead."
            helpText="Server names as they appear in the .mcp.json file."
          >
            <StringListEditor
              value={enabledMcpjsonServers}
              onChange={(nextValue: string[]): void => {
                setEnabledMcpjsonServers(nextValue)
                markDirty('mcp')
              }}
              placeholder="my-local-server"
            />
          </FieldRow>

          <FieldRow
            label="Disabled .mcp.json servers"
            tooltip="Specific server names from project .mcp.json files to always reject."
          >
            <StringListEditor
              value={disabledMcpjsonServers}
              onChange={(nextValue: string[]): void => {
                setDisabledMcpjsonServers(nextValue)
                markDirty('mcp')
              }}
              placeholder="untrusted-server"
            />
          </FieldRow>

          <p className="mt-3 text-muted-foreground text-xs">
            <code className="rounded bg-muted px-1 font-mono">stdio</code>{' '}
            servers launch a subprocess.{' '}
            <code className="rounded bg-muted px-1 font-mono">sse</code> servers
            connect to an HTTP stream endpoint.
          </p>
        </SectionCard>

        {/* Attribution */}
        <SectionCard
          id="attribution"
          icon={GitCommit}
          accentClass="border-l-primary"
          title="Attribution & Git"
          description="Text appended to git commits and pull requests, and git workflow options."
          dirty={dirty.attribution ?? false}
          saving={saving.attribution ?? false}
          saved={saved.attribution ?? false}
          saveError={saveErrors.attribution ?? null}
          onSave={(): Promise<void> =>
            saveSection('attribution', {
              attribution: {
                commit: commitAttrib || undefined,
                pr: prAttrib || undefined,
              },
              includeGitInstructions: includeGitInstructions || undefined,
              prUrlTemplate: prUrlTemplate || undefined,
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
              onChange={(
                event: React.ChangeEvent<HTMLTextAreaElement>,
              ): void => {
                setCommitAttrib(event.target.value)
                markDirty('attribution')
              }}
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
              onChange={(event: React.ChangeEvent<HTMLInputElement>): void => {
                setPrAttrib(event.target.value)
                markDirty('attribution')
              }}
              placeholder="Generated with Claude Code"
            />
          </FieldRow>

          <FieldRow
            label="Include git instructions"
            tooltip="Include built-in git workflow instructions (commit format, PR creation) in Claude's system prompt."
          >
            <ToggleField
              checked={includeGitInstructions}
              onChange={(nextValue: boolean): void => {
                setIncludeGitInstructions(nextValue)
                markDirty('attribution')
              }}
              label="Include git workflow instructions"
            />
          </FieldRow>

          <FieldRow
            label="PR URL template"
            tooltip="Custom URL template for pull requests. Supports {host}, {owner}, {repo}, {number}, {url} placeholders."
            helpText='e.g. "https://gitlab.example.com/{owner}/{repo}/-/merge_requests/{number}"'
          >
            <Input
              value={prUrlTemplate}
              onChange={(event: React.ChangeEvent<HTMLInputElement>): void => {
                setPrUrlTemplate(event.target.value)
                markDirty('attribution')
              }}
              placeholder="https://github.com/{owner}/{repo}/pull/{number}"
              className="font-mono"
            />
          </FieldRow>
        </SectionCard>

        {/* Agent Teams */}
        <SectionCard
          id="teams"
          icon={Users}
          accentClass="border-l-status-amber"
          title="Agent Teams"
          description="Configure how Claude Code spawns and manages background agent teammates."
          dirty={dirty.teams ?? false}
          saving={saving.teams ?? false}
          saved={saved.teams ?? false}
          saveError={saveErrors.teams ?? null}
          onSave={(): Promise<void> =>
            saveSection('teams', {
              teammateMode: teammateMode || undefined,
            })
          }
        >
          <FieldRow
            label="Teammate mode"
            tooltip="How background subagents are spawned. 'in-process' runs them in the same process; 'tmux' creates a new tmux pane; 'auto' picks based on environment."
          >
            <Select
              value={teammateMode || '__default__'}
              onValueChange={(nextValue: string): void => {
                setTeammateMode(
                  nextValue === '__default__'
                    ? ''
                    : (nextValue as 'auto' | 'in-process' | 'tmux'),
                )
                markDirty('teams')
              }}
            >
              <SelectTrigger>
                <SelectValue placeholder="— default (auto) —" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__default__">— default (auto) —</SelectItem>
                <SelectItem value="auto">auto — environment-based</SelectItem>
                <SelectItem value="in-process">
                  in-process — same process
                </SelectItem>
                <SelectItem value="tmux">tmux — new tmux pane</SelectItem>
              </SelectContent>
            </Select>
          </FieldRow>
        </SectionCard>

        {/* Voice */}
        <SectionCard
          id="voice"
          icon={Mic}
          accentClass="border-l-status-cyan"
          title="Voice"
          description="Voice input configuration for Claude Code sessions."
          dirty={dirty.voice ?? false}
          saving={saving.voice ?? false}
          saved={saved.voice ?? false}
          saveError={saveErrors.voice ?? null}
          onSave={(): Promise<void> =>
            saveSection('voice', {
              voice: {
                enabled: voiceEnabled || undefined,
                mode: voiceMode,
                autoSubmit: voiceAutoSubmit || undefined,
              },
            })
          }
        >
          <FieldRow
            label="Enable voice"
            tooltip="Enable voice input for speaking prompts instead of typing."
          >
            <ToggleField
              checked={voiceEnabled}
              onChange={(nextValue: boolean): void => {
                setVoiceEnabled(nextValue)
                markDirty('voice')
              }}
              label="Enable voice input"
            />
          </FieldRow>

          <FieldRow
            label="Activation mode"
            tooltip="'hold' activates while the key is held; 'tap' toggles recording on/off with a single press."
          >
            <Select
              value={voiceMode}
              onValueChange={(nextValue: string): void => {
                setVoiceMode(nextValue as 'hold' | 'tap')
                markDirty('voice')
              }}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="hold">
                  hold — press and hold to record
                </SelectItem>
                <SelectItem value="tap">
                  tap — tap to start/stop recording
                </SelectItem>
              </SelectContent>
            </Select>
          </FieldRow>

          <FieldRow
            label="Auto-submit"
            tooltip="Automatically submit the transcribed text without requiring a confirmation key press."
          >
            <ToggleField
              checked={voiceAutoSubmit}
              onChange={(nextValue: boolean): void => {
                setVoiceAutoSubmit(nextValue)
                markDirty('voice')
              }}
              label="Auto-submit transcription"
            />
          </FieldRow>
        </SectionCard>

        {/* Worktrees */}
        <SectionCard
          id="worktrees"
          icon={GitBranch}
          accentClass="border-l-primary"
          title="Worktrees"
          description="Configure git worktree behaviour when Claude Code creates isolated branches."
          dirty={dirty.worktrees ?? false}
          saving={saving.worktrees ?? false}
          saved={saved.worktrees ?? false}
          saveError={saveErrors.worktrees ?? null}
          onSave={(): Promise<void> =>
            saveSection('worktrees', {
              worktree: {
                baseRef: worktreeBaseRef,
                symlinkDirectories:
                  worktreeSymlinkDirs.length > 0
                    ? worktreeSymlinkDirs
                    : undefined,
                sparsePaths:
                  worktreeSparsePaths.length > 0
                    ? worktreeSparsePaths
                    : undefined,
              },
            })
          }
        >
          <FieldRow
            label="Base ref"
            tooltip="'fresh' creates worktrees from the current HEAD (default). 'head' tracks the latest commit at creation time."
          >
            <Select
              value={worktreeBaseRef}
              onValueChange={(nextValue: string): void => {
                setWorktreeBaseRef(nextValue as 'fresh' | 'head')
                markDirty('worktrees')
              }}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="fresh">
                  fresh — from current HEAD (default)
                </SelectItem>
                <SelectItem value="head">
                  head — latest commit at creation
                </SelectItem>
              </SelectContent>
            </Select>
          </FieldRow>

          <FieldRow
            label="Symlink directories"
            tooltip="Directories to symlink into worktrees instead of copying. Useful for large node_modules or build caches."
            helpText='e.g. "node_modules", ".venv". Relative to project root.'
          >
            <StringListEditor
              value={worktreeSymlinkDirs}
              onChange={(nextValue: string[]): void => {
                setWorktreeSymlinkDirs(nextValue)
                markDirty('worktrees')
              }}
              placeholder="node_modules"
            />
          </FieldRow>

          <FieldRow
            label="Sparse checkout paths"
            tooltip="Directories to include when using git sparse-checkout in worktrees. Leave empty for full checkout."
          >
            <StringListEditor
              value={worktreeSparsePaths}
              onChange={(nextValue: string[]): void => {
                setWorktreeSparsePaths(nextValue)
                markDirty('worktrees')
              }}
              placeholder="src/"
            />
          </FieldRow>
        </SectionCard>

        {/* Sandbox */}
        <SectionCard
          id="sandbox"
          icon={Box}
          accentClass="border-l-status-red"
          title="Sandbox"
          description="Restrict bash command execution to a sandboxed environment. Supported on macOS, Linux, and WSL2."
          dirty={dirty.sandbox ?? false}
          saving={saving.sandbox ?? false}
          saved={saved.sandbox ?? false}
          saveError={saveErrors.sandbox ?? null}
          onSave={(): Promise<void> =>
            saveSection('sandbox', {
              sandbox: {
                enabled: sandboxEnabled || undefined,
                failIfUnavailable: sandboxFailIfUnavailable || undefined,
                autoAllowBashIfSandboxed: sandboxAutoAllow || undefined,
                allowUnsandboxedCommands: sandboxAllowUnsandboxed || undefined,
                excludedCommands:
                  sandboxExcludedCommands.length > 0
                    ? sandboxExcludedCommands
                    : undefined,
                filesystem: {
                  allowWrite:
                    sandboxFsAllowWrite.length > 0
                      ? sandboxFsAllowWrite
                      : undefined,
                  denyWrite:
                    sandboxFsDenyWrite.length > 0
                      ? sandboxFsDenyWrite
                      : undefined,
                  denyRead:
                    sandboxFsDenyRead.length > 0
                      ? sandboxFsDenyRead
                      : undefined,
                  allowRead:
                    sandboxFsAllowRead.length > 0
                      ? sandboxFsAllowRead
                      : undefined,
                },
                network: {
                  allowedDomains:
                    sandboxNetAllowedDomains.length > 0
                      ? sandboxNetAllowedDomains
                      : undefined,
                  deniedDomains:
                    sandboxNetDeniedDomains.length > 0
                      ? sandboxNetDeniedDomains
                      : undefined,
                },
              },
            })
          }
        >
          <FieldRow
            label="Enable sandbox"
            tooltip="Run bash commands in an isolated sandbox environment (default: disabled)."
          >
            <ToggleField
              checked={sandboxEnabled}
              onChange={(nextValue: boolean): void => {
                setSandboxEnabled(nextValue)
                markDirty('sandbox')
              }}
              label="Enable bash sandboxing"
            />
          </FieldRow>

          <FieldRow
            label="Fail if unavailable"
            tooltip="Exit Claude Code if the sandbox is unavailable instead of falling back to unsandboxed execution."
          >
            <ToggleField
              checked={sandboxFailIfUnavailable}
              onChange={(nextValue: boolean): void => {
                setSandboxFailIfUnavailable(nextValue)
                markDirty('sandbox')
              }}
              label="Require sandbox availability"
            />
          </FieldRow>

          <FieldRow
            label="Auto-allow bash"
            tooltip="Automatically approve bash commands when running sandboxed, since the sandbox provides its own isolation."
          >
            <ToggleField
              checked={sandboxAutoAllow}
              onChange={(nextValue: boolean): void => {
                setSandboxAutoAllow(nextValue)
                markDirty('sandbox')
              }}
              label="Auto-approve bash in sandbox"
            />
          </FieldRow>

          <FieldRow
            label="Allow unsandboxed"
            tooltip="Allow the dangerouslyDisableSandbox escape hatch for specific commands that can't run sandboxed."
          >
            <ToggleField
              checked={sandboxAllowUnsandboxed}
              onChange={(nextValue: boolean): void => {
                setSandboxAllowUnsandboxed(nextValue)
                markDirty('sandbox')
              }}
              label="Allow unsandboxed command escape"
            />
          </FieldRow>

          <FieldRow
            label="Excluded commands"
            tooltip="Commands that always run outside the sandbox. Useful for tools that require network access or host filesystem access."
          >
            <StringListEditor
              value={sandboxExcludedCommands}
              onChange={(nextValue: string[]): void => {
                setSandboxExcludedCommands(nextValue)
                markDirty('sandbox')
              }}
              placeholder="git push"
            />
          </FieldRow>

          <FieldRow
            label="Allow write paths"
            tooltip="Additional filesystem paths the sandbox can write to. Merged across all config scopes."
            helpText="Absolute /path, ~/relative, or ./project-relative."
          >
            <StringListEditor
              value={sandboxFsAllowWrite}
              onChange={(nextValue: string[]): void => {
                setSandboxFsAllowWrite(nextValue)
                markDirty('sandbox')
              }}
              placeholder="/tmp/my-build"
            />
          </FieldRow>

          <FieldRow
            label="Deny write paths"
            tooltip="Filesystem paths the sandbox cannot write to."
          >
            <StringListEditor
              value={sandboxFsDenyWrite}
              onChange={(nextValue: string[]): void => {
                setSandboxFsDenyWrite(nextValue)
                markDirty('sandbox')
              }}
              placeholder="~/.ssh"
            />
          </FieldRow>

          <FieldRow
            label="Deny read paths"
            tooltip="Filesystem paths the sandbox cannot read."
          >
            <StringListEditor
              value={sandboxFsDenyRead}
              onChange={(nextValue: string[]): void => {
                setSandboxFsDenyRead(nextValue)
                markDirty('sandbox')
              }}
              placeholder="~/.aws/credentials"
            />
          </FieldRow>

          <FieldRow
            label="Allow read paths"
            tooltip="Re-allow reads within a denyRead path. Takes precedence over deny read rules."
          >
            <StringListEditor
              value={sandboxFsAllowRead}
              onChange={(nextValue: string[]): void => {
                setSandboxFsAllowRead(nextValue)
                markDirty('sandbox')
              }}
              placeholder="~/.aws/config"
            />
          </FieldRow>

          <FieldRow
            label="Allowed domains"
            tooltip="Domains the sandbox can make outbound network requests to. Supports wildcards."
          >
            <StringListEditor
              value={sandboxNetAllowedDomains}
              onChange={(nextValue: string[]): void => {
                setSandboxNetAllowedDomains(nextValue)
                markDirty('sandbox')
              }}
              placeholder="*.npmjs.com"
            />
          </FieldRow>

          <FieldRow
            label="Denied domains"
            tooltip="Domains blocked from outbound requests. Takes precedence over allowed domains."
          >
            <StringListEditor
              value={sandboxNetDeniedDomains}
              onChange={(nextValue: string[]): void => {
                setSandboxNetDeniedDomains(nextValue)
                markDirty('sandbox')
              }}
              placeholder="*.example-blocked.com"
            />
          </FieldRow>
        </SectionCard>

        {/* SSH */}
        <SectionCard
          id="ssh"
          icon={Monitor}
          accentClass="border-l-status-cyan"
          title="SSH Connections"
          description="Remote SSH hosts that appear in the Claude Code connection picker."
          dirty={dirty.ssh ?? false}
          saving={saving.ssh ?? false}
          saved={saved.ssh ?? false}
          saveError={saveErrors.ssh ?? null}
          onSave={(): Promise<void> =>
            saveSection('ssh', {
              sshConfigs: sshConfigs.length > 0 ? sshConfigs : undefined,
            })
          }
        >
          {sshConfigs.length > 0 ? (
            <div className="mb-3">
              {sshConfigs.map((config, index) => (
                <SshConfigEntry
                  key={config.id}
                  config={config}
                  onChange={(updated: ClaudeSettingsSshConfig): void => {
                    setSshConfigs(
                      sshConfigs.map((existing, configIndex) =>
                        configIndex === index ? updated : existing,
                      ),
                    )
                    markDirty('ssh')
                  }}
                  onRemove={(): void => {
                    setSshConfigs(sshConfigs.filter((_, i) => i !== index))
                    markDirty('ssh')
                  }}
                />
              ))}
            </div>
          ) : (
            <p className="mb-3 text-muted-foreground text-sm">
              No SSH connections configured.
            </p>
          )}
          <button
            type="button"
            onClick={(): void => {
              setSshConfigs([
                ...sshConfigs,
                { id: String(Date.now()), name: '', sshHost: '' },
              ])
              markDirty('ssh')
            }}
            className="flex items-center gap-1.5 px-1 py-1 text-muted-foreground text-xs transition-colors hover:text-foreground"
          >
            <Plus size={13} />
            Add connection
          </button>
        </SectionCard>

        {/* Plugins */}
        <SectionCard
          id="plugins"
          icon={Puzzle}
          title="Plugins"
          description="Installed plugin enable/disable state and extra plugin marketplaces."
          accentClass="border-l-status-cyan"
          dirty={dirty.plugins ?? false}
          saving={saving.plugins ?? false}
          saved={saved.plugins ?? false}
          saveError={saveErrors.plugins ?? null}
          onSave={(): void => {
            const extraKnownMarketplaces = Object.fromEntries(
              marketplaces
                .filter((marketplace) => marketplace.name.trim() !== '')
                .map((marketplace) => [
                  marketplace.name,
                  {
                    source: {
                      source: marketplace.sourceType,
                      repo: marketplace.repo,
                      path: marketplace.path,
                    },
                  },
                ]),
            )
            saveSection('plugins', {
              enabledPlugins:
                Object.keys(enabledPlugins).length > 0
                  ? enabledPlugins
                  : undefined,
              extraKnownMarketplaces:
                Object.keys(extraKnownMarketplaces).length > 0
                  ? extraKnownMarketplaces
                  : undefined,
            }).catch((_e) => {})
          }}
        >
          <div className="space-y-6">
            <div>
              <p className="mb-3 font-medium text-foreground text-sm">
                Installed plugins
              </p>
              {Object.keys(enabledPlugins).length === 0 ? (
                <p className="text-muted-foreground text-sm">
                  No plugins installed. Use{' '}
                  <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">
                    /plugin install
                  </code>{' '}
                  in Claude Code to add plugins.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {Object.entries(enabledPlugins).map(
                    ([pluginName, isEnabled]) => (
                      <div
                        key={pluginName}
                        className="flex items-center justify-between rounded-lg border border-border px-4 py-2.5"
                      >
                        <span className="font-mono text-foreground text-sm">
                          {pluginName}
                        </span>
                        <ToggleField
                          checked={isEnabled}
                          onChange={(value: boolean): void => {
                            setEnabledPlugins((prev) => ({
                              ...prev,
                              [pluginName]: value,
                            }))
                            markDirty('plugins')
                          }}
                        />
                      </div>
                    ),
                  )}
                </div>
              )}
            </div>

            <div>
              <p className="mb-1 font-medium text-foreground text-sm">
                Extra marketplaces
              </p>
              <p className="mb-3 text-muted-foreground text-xs">
                Additional plugin sources beyond the official Anthropic
                marketplace.
              </p>
              {marketplaces.length > 0 && (
                <div>
                  {marketplaces.map((marketplace, index) => (
                    <MarketplaceEntry
                      key={marketplace.name || String(index)}
                      marketplace={marketplace}
                      onChange={(updated: MarketplaceConfig): void => {
                        setMarketplaces(
                          marketplaces.map((existing, marketplaceIndex) =>
                            marketplaceIndex === index ? updated : existing,
                          ),
                        )
                        markDirty('plugins')
                      }}
                      onRemove={(): void => {
                        setMarketplaces(
                          marketplaces.filter((_, i) => i !== index),
                        )
                        markDirty('plugins')
                      }}
                    />
                  ))}
                </div>
              )}
              {marketplaces.length === 0 && (
                <p className="mb-3 text-muted-foreground text-sm">
                  No extra marketplaces configured.
                </p>
              )}
              <button
                type="button"
                onClick={(): void => {
                  setMarketplaces([
                    ...marketplaces,
                    { name: '', sourceType: 'github' },
                  ])
                  markDirty('plugins')
                }}
                className="flex items-center gap-1.5 px-1 py-1 text-muted-foreground text-xs transition-colors hover:text-foreground"
              >
                <Plus size={13} />
                Add marketplace
              </button>
            </div>
          </div>
        </SectionCard>

        {/* Backups */}
        <div id="backups">
          <BackupsCard onRestored={reloadFromServer} />
        </div>
      </div>
    </div>
  )
}
