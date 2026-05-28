import { useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import type React from 'react'
import { useState } from 'react'
import { Badge } from '@/components/ui/Badge'
import { Sheet } from '@/components/ui/Sheet'
import { useAccounts, useCurrentIdentity } from '@/hooks/useQueries'
import { api } from '@/lib/api'

/**
 * Renders a small circular avatar derived from an account's first initial,
 * used in the settings drawer's account rows. Initial-based rather than an
 * image because Claude accounts have no avatar source to fetch.
 */
function AccountAvatar({ label }: { label: string }): React.ReactElement {
  const initial = label.charAt(0).toUpperCase()
  return (
    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/20 font-semibold text-primary text-sm">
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
}): React.ReactElement {
  const queryClient = useQueryClient()
  const { data: identity, isLoading: identityLoading } = useCurrentIdentity()
  const { data: accountsData, isLoading: accountsLoading } = useAccounts()
  const [switching, setSwitching] = useState<string | null>(null)
  const [switchError, setSwitchError] = useState<string | null>(null)

  const accounts = accountsData?.accounts ?? []
  const activeAccount = accounts.find((account) => account.isActive)
  const otherAccounts = accounts.filter((account) => !account.isActive)

  const displayName =
    identity?.name ??
    activeAccount?.username ??
    activeAccount?.identifier ??
    null
  const displayEmail = identity?.email ?? activeAccount?.identifier ?? null

  async function handleSwitch(id: string): Promise<void> {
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
          <h3 className="mb-3 font-semibold text-muted-foreground text-xs uppercase tracking-widest">
            Logged in as
          </h3>
          {isLoading && (
            <div className="h-14 animate-pulse rounded-lg bg-muted" />
          )}
          {!(isLoading || displayEmail) && (
            <p className="text-muted-foreground text-xs">
              No active account. Import a session via{' '}
              <Link
                to="/config"
                onClick={onClose}
                className="text-primary hover:underline"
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
                  <p className="truncate text-foreground text-sm">
                    {displayName}
                  </p>
                )}
                <p className="truncate font-mono text-muted-foreground text-xs">
                  {displayEmail}
                </p>
              </div>
              {identity?.verified ? (
                <Badge color="green">verified</Badge>
              ) : (
                <span className="shrink-0 font-mono text-muted-foreground text-xs">
                  ○ unverified
                </span>
              )}
            </div>
          )}
        </section>

        {/* Quick account switch */}
        {otherAccounts.length > 0 && (
          <section>
            <h3 className="mb-3 font-semibold text-muted-foreground text-xs uppercase tracking-widest">
              Switch to
            </h3>
            <div className="space-y-2">
              {otherAccounts.map((account) => {
                const label = account.username || account.identifier
                return (
                  <div
                    key={account.id}
                    className="flex items-center justify-between rounded-lg bg-muted px-3 py-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <AccountAvatar label={label} />
                      <div className="min-w-0">
                        <p className="truncate text-foreground text-sm">
                          {label}
                        </p>
                        {account.description && (
                          <p className="truncate text-muted-foreground text-xs">
                            {account.description}
                          </p>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(): Promise<void> => handleSwitch(account.id)}
                      disabled={switching !== null}
                      className="ml-3 shrink-0 rounded-lg border border-primary/40 bg-primary/10 px-3 py-1.5 text-primary text-xs transition-colors hover:bg-primary/20 disabled:opacity-50"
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
          className="block text-primary text-xs transition-colors hover:underline"
        >
          Manage accounts →
        </Link>
      </div>
    </Sheet>
  )
}
