import { useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { Badge } from '@/components/ui/Badge'
import { Sheet } from '@/components/ui/Sheet'
import { useAccounts, useCurrentIdentity } from '@/hooks/useQueries'
import { api } from '@/lib/api'

function AccountAvatar({ label }: { label: string }) {
  const initial = label.charAt(0).toUpperCase()
  return (
    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent/20 font-semibold text-accent text-sm">
      {initial}
    </div>
  )
}

/**
 * Slide-in status drawer showing the active Claude account, identity
 * verification status, and quick account switching.
 */
export function SettingsDrawer({
  open,
  onClose,
}: {
  open: boolean
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const { data: identity, isLoading: identityLoading } = useCurrentIdentity()
  const { data: accountsData, isLoading: accountsLoading } = useAccounts()
  const [switching, setSwitching] = useState<string | null>(null)
  const [switchError, setSwitchError] = useState<string | null>(null)

  const accounts = accountsData?.accounts ?? []
  const activeAccount = accounts.find((a) => a.isActive)
  const otherAccounts = accounts.filter((a) => !a.isActive)

  const displayName =
    identity?.name ??
    activeAccount?.username ??
    activeAccount?.identifier ??
    null
  const displayEmail = identity?.email ?? activeAccount?.identifier ?? null

  async function handleSwitch(id: string) {
    setSwitching(id)
    setSwitchError(null)
    try {
      await api.switchAccount(id)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['accounts'] }),
        queryClient.invalidateQueries({ queryKey: ['currentIdentity'] }),
      ])
    } catch (err) {
      setSwitchError(err instanceof Error ? err.message : 'Switch failed')
    } finally {
      setSwitching(null)
    }
  }

  const isLoading = identityLoading || accountsLoading

  return (
    <Sheet open={open} onClose={onClose} title="Status">
      <div className="space-y-6">
        {/* Active account identity */}
        <section>
          <h3 className="mb-3 font-semibold text-text-subtle text-xs uppercase tracking-widest">
            Logged in as
          </h3>
          {isLoading && (
            <div className="h-14 animate-pulse rounded-lg bg-surface-2" />
          )}
          {!(isLoading || displayEmail) && (
            <p className="text-text-dim text-xs">
              No active account. Import a session via{' '}
              <Link
                to="/config"
                onClick={onClose}
                className="text-accent hover:underline"
              >
                Config
              </Link>
              .
            </p>
          )}
          {!isLoading && displayEmail && (
            <div className="flex items-center gap-3">
              <AccountAvatar label={displayName ?? displayEmail} />
              <div className="min-w-0 flex-1">
                {displayName && displayName !== displayEmail && (
                  <p className="truncate text-sm text-text">{displayName}</p>
                )}
                <p className="truncate font-mono text-text-dim text-xs">
                  {displayEmail}
                </p>
              </div>
              {identity?.verified ? (
                <Badge color="green">verified</Badge>
              ) : (
                <span className="shrink-0 font-mono text-text-subtle text-xs">
                  ○ unverified
                </span>
              )}
            </div>
          )}
        </section>

        {/* Quick account switch */}
        {otherAccounts.length > 0 && (
          <section>
            <h3 className="mb-3 font-semibold text-text-subtle text-xs uppercase tracking-widest">
              Switch to
            </h3>
            <div className="space-y-2">
              {otherAccounts.map((account) => {
                const label = account.username || account.identifier
                return (
                  <div
                    key={account.id}
                    className="flex items-center justify-between rounded-lg bg-surface-2 px-3 py-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <AccountAvatar label={label} />
                      <div className="min-w-0">
                        <p className="truncate text-sm text-text">{label}</p>
                        {account.description && (
                          <p className="truncate text-text-dim text-xs">
                            {account.description}
                          </p>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleSwitch(account.id)}
                      disabled={switching !== null}
                      className="ml-3 shrink-0 rounded-lg border border-accent/40 bg-accent/10 px-3 py-1.5 text-accent text-xs transition-colors hover:bg-accent/20 disabled:opacity-50"
                    >
                      {switching === account.id ? '…' : 'Switch'}
                    </button>
                  </div>
                )
              })}
            </div>
            {switchError && (
              <p className="mt-2 font-mono text-status-red text-xs">
                {switchError}
              </p>
            )}
          </section>
        )}

        {/* Footer link */}
        <Link
          to="/config"
          onClick={onClose}
          className="block text-accent text-xs transition-colors hover:underline"
        >
          Manage accounts →
        </Link>
      </div>
    </Sheet>
  )
}
