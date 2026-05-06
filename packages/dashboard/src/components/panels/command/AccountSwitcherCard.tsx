import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Badge } from '@/components/ui/Badge'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { EmptyState, Skeleton } from '@/components/ui/Skeleton'
import { useAccounts, useSummary } from '@/hooks/useQueries'
import type { ClaudeAccount } from '@/lib/api'
import { api } from '@/lib/api'

function relTime(ts: string | null) {
  if (!ts) return null
  const d = Date.now() - new Date(ts).getTime()
  if (d < 60_000) return 'just now'
  if (d < 3_600_000) return `${Math.floor(d / 60_000)}m ago`
  if (d < 86_400_000) return `${Math.floor(d / 3_600_000)}h ago`
  return `${Math.floor(d / 86_400_000)}d ago`
}

function AccountRow({
  account,
  onSwitch,
  switching,
}: {
  account: ClaudeAccount
  onSwitch: (id: string) => void
  switching: string | null
}) {
  return (
    <div className="flex items-center justify-between rounded-lg bg-muted px-3 py-2.5 transition-colors hover:bg-border">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm text-foreground">
          {account.username || account.identifier}
        </p>
        {account.description && (
          <p className="truncate text-muted-foreground text-xs">
            {account.description}
          </p>
        )}
        {account.lastUsed && (
          <p className="text-muted-foreground text-xs">
            {relTime(account.lastUsed)}
          </p>
        )}
      </div>
      <button
        type="button"
        onClick={() => onSwitch(account.id)}
        disabled={!!switching}
        className="ml-3 shrink-0 rounded-lg border border-primary/40 bg-primary/10 px-3 py-1.5 text-primary text-xs transition-colors hover:bg-primary/20 disabled:opacity-50"
      >
        {switching === account.id ? 'Switching…' : 'Switch'}
      </button>
    </div>
  )
}

export function AccountSwitcherCard() {
  const { data, isLoading } = useAccounts()
  const { data: summary } = useSummary()
  const queryClient = useQueryClient()
  const [switching, setSwitching] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [switched, setSwitched] = useState(false)

  const accounts = data?.accounts ?? []
  const active = accounts.find((a) => a.isActive)
  const others = accounts.filter((a) => !a.isActive)

  async function handleSwitch(id: string) {
    const account = accounts.find((a) => a.id === id)
    const label = account?.username || account?.identifier || id
    if (
      !window.confirm(
        `Switch to account "${label}"? This will overwrite ~/.claude/.credentials.json.`,
      )
    )
      return
    setSwitching(id)
    setError(null)
    setSwitched(false)
    try {
      await api.switchAccount(id)
      await queryClient.invalidateQueries({ queryKey: ['accounts'] })
      setSwitched(true)
      setTimeout(() => setSwitched(false), 8_000)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setSwitching(null)
    }
  }

  if (!isLoading && data && !data.available) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Account</CardTitle>
        </CardHeader>
        <EmptyState
          message="claude-switch not configured"
          detail="Install from github.com/brewpirate/claude-switch to manage multiple accounts."
        />
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Account</CardTitle>
      </CardHeader>
      {isLoading ? (
        <Skeleton className="mx-6 mb-6 h-24" />
      ) : (
        <div className="space-y-4 pb-2">
          {active && (
            <div className="mx-6 rounded-lg border border-primary/20 bg-primary/10 p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate font-medium text-sm text-foreground">
                    {active.username || active.identifier}
                  </p>
                  {active.description && (
                    <p className="mt-0.5 truncate text-muted-foreground text-xs">
                      {active.description}
                    </p>
                  )}
                </div>
                <Badge color="green">active</Badge>
              </div>
              {summary && (
                <div className="mt-2 flex items-center gap-4 border-primary/10 border-t pt-2 text-xs">
                  <span className="text-muted-foreground">Today</span>
                  <span className="font-mono text-foreground">
                    {summary.today_tokens.toLocaleString()} tokens
                  </span>
                  <span className="font-mono text-muted-foreground">
                    {summary.today_sessions} sessions
                  </span>
                </div>
              )}
            </div>
          )}

          {others.length > 0 && (
            <div className="mx-6 space-y-2">
              <p className="kicker">Switch to</p>
              {others.map((account) => (
                <AccountRow
                  key={account.id}
                  account={account}
                  onSwitch={handleSwitch}
                  switching={switching}
                />
              ))}
            </div>
          )}

          {!active && others.length === 0 && (
            <EmptyState
              message="No accounts found"
              detail="Add accounts via claude-switch to see them here."
            />
          )}

          {error && (
            <p className="mx-6 font-mono text-status-red text-xs">{error}</p>
          )}

          {switched && (
            <div className="mx-6 rounded-lg border border-status-amber/20 bg-status-amber/10 p-2.5 text-status-amber text-xs">
              Switched. Restart your Claude session to load the new credentials.
            </div>
          )}
        </div>
      )}
    </Card>
  )
}
