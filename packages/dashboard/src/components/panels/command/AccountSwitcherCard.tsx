import { useDebouncedCallback } from '@tanstack/react-pacer'
import { useQueryClient } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'
import type React from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { Badge } from '@/components/ui/Badge'
import { Modal } from '@/components/ui/Modal'
import { EmptyState, Skeleton } from '@/components/ui/Skeleton'
import { mergeClassNames } from '@/components/ui/utils'
import {
  useAccounts,
  useAccountsVersion,
  useCurrentIdentity,
  useSummary,
  useSwitchAccount,
  useUsageLimits,
} from '@/hooks/useQueries'
import type { ClaudeAccount } from '@/lib/api'
import { fmtTokens } from '@/lib/format'

/**
 * Debounce window for the account-switch-triggered usage refresh. Long enough
 * to coalesce a rapid burst of swaps into a single refetch, short enough that a
 * single deliberate switch still feels responsive.
 */
const ACCOUNT_SWITCH_DEBOUNCE_MS = 750

/**
 * Formats a past timestamp as a coarse "time ago" string ('just now', '5m
 * ago', '3h ago', '2d ago') for the account's last-used line — recency is what
 * matters here, not exact times.
 */
function relTime(timestamp: string | null): string | null {
  if (!timestamp) return null
  const elapsed = Date.now() - new Date(timestamp).getTime()
  if (elapsed < 60_000) return 'just now'
  if (elapsed < 3_600_000) return `${Math.floor(elapsed / 60_000)}m ago`
  if (elapsed < 86_400_000) return `${Math.floor(elapsed / 3_600_000)}h ago`
  return `${Math.floor(elapsed / 86_400_000)}d ago`
}

/**
 * Formats the time remaining until a usage window resets as a forward-looking
 * duration ('2d 3h', '45m', or 'soon' once elapsed), so an operator near a
 * limit knows how long until quota frees up.
 */
function resetsIn(isoString: string | null): string | null {
  if (!isoString) return null
  const msRemaining = new Date(isoString).getTime() - Date.now()
  if (msRemaining <= 0) return 'soon'
  const hours = Math.floor(msRemaining / 3_600_000)
  const minutes = Math.floor((msRemaining % 3_600_000) / 60_000)
  if (hours >= 24) return `${Math.floor(hours / 24)}d ${hours % 24}h`
  if (hours > 0) return `${hours}h ${minutes}m`
  return `${minutes}m`
}

/**
 * Picks the usage-bar tone from a usage percentage: red near the limit, amber
 * approaching it, primary otherwise — so an account close to exhausting its
 * quota is visible without reading the number.
 */
function usageBarColor(pct: number): 'primary' | 'amber' | 'red' {
  if (pct >= 90) return 'red'
  if (pct >= 70) return 'amber'
  return 'primary'
}

/**
 * Thin horizontal progress bar for an account's usage percentage. Width is
 * clamped at 100% so an over-quota account doesn't overflow the track; colour
 * is chosen by the caller via {@link usageBarColor}.
 */
function UsageBar({
  pct,
  color = 'primary',
}: {
  pct: number
  color?: 'primary' | 'amber' | 'red'
}): React.ReactElement {
  let barClass = 'bg-primary'
  if (color === 'red') barClass = 'bg-status-red'
  else if (color === 'amber') barClass = 'bg-status-amber'
  return (
    <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
      <div
        className={`h-full rounded-full transition-all ${barClass}`}
        style={{ width: `${Math.min(pct, 100)}%` }}
      />
    </div>
  )
}

/**
 * One account entry in the switcher modal: shows identity, optional
 * description, and last-used time, with a Switch button that disables while any
 * switch is in flight so the operator can't fire overlapping switches.
 */
function AccountRow({
  account,
  onSwitch,
  switching,
}: {
  account: ClaudeAccount
  onSwitch: (id: string) => void
  switching: string | null
}): React.ReactElement {
  return (
    <div className="flex items-center justify-between rounded-lg bg-muted px-3 py-2.5 transition-colors hover:bg-border">
      <div className="min-w-0 flex-1">
        <p className="truncate text-foreground text-sm">
          {account.username || account.identifier}
        </p>
        {account.username && (
          <p className="truncate font-mono text-muted-foreground text-xs">
            {account.identifier}
          </p>
        )}
        {account.description && (
          <p className="truncate text-muted-foreground text-xs">
            {account.description}
          </p>
        )}
        {account.lastUsed && (
          <p className="font-mono text-muted-foreground text-xs">
            {relTime(account.lastUsed)}
          </p>
        )}
      </div>
      <button
        type="button"
        onClick={(): void => onSwitch(account.id)}
        disabled={Boolean(switching)}
        className="ml-3 shrink-0 rounded-lg border border-primary/40 bg-primary/10 px-3 py-1.5 text-primary text-xs transition-colors hover:bg-primary/20 disabled:opacity-50"
      >
        {switching === account.id ? 'Switching…' : 'Switch'}
      </button>
    </div>
  )
}

/**
 * Props for {@link AccountSwitcherModal}. Carries the account list plus the
 * transient switch state (in-flight id, success flag, error) the card owns and
 * passes down, keeping the modal a presentational child.
 */
interface AccountSwitcherModalProps {
  accounts: ClaudeAccount[]
  active: ClaudeAccount | undefined
  switching: string | null
  switched: boolean
  error: string | null
  onSwitch: (id: string) => void
  onClose: () => void
}

/**
 * Modal listing the operator's other Claude accounts with a Switch action per
 * row plus inline switching / switched / error feedback. The active account is
 * filtered out of the list since switching to the current one is a no-op.
 */
function AccountSwitcherModal({
  accounts,
  active,
  switching,
  switched,
  error,
  onSwitch,
  onClose,
}: AccountSwitcherModalProps): React.ReactElement {
  const others = accounts.filter((account) => !account.isActive)

  return (
    <Modal open title="Switch Account" onClose={onClose} className="max-w-sm">
      <div className="space-y-5">
        {active && (
          <div className="rounded-lg border border-primary/20 bg-primary/10 p-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate font-medium text-foreground text-sm">
                  {active.username || active.identifier}
                </p>
                {active.username && (
                  <p className="mt-0.5 truncate font-mono text-muted-foreground text-xs">
                    {active.identifier}
                  </p>
                )}
                {active.description && (
                  <p className="mt-0.5 truncate text-muted-foreground text-xs">
                    {active.description}
                  </p>
                )}
              </div>
              <Badge color="green">active</Badge>
            </div>
          </div>
        )}

        {others.length > 0 && (
          <div className="space-y-2">
            <p className="kicker">Switch to</p>
            {others.map((account) => (
              <AccountRow
                key={account.id}
                account={account}
                onSwitch={onSwitch}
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

        {error && <p className="font-mono text-status-red text-xs">{error}</p>}

        {switched && (
          <div className="rounded-lg border border-status-amber/20 bg-status-amber/10 p-2.5 text-status-amber text-xs">
            Switched. Restart your Claude session to load the new credentials.
          </div>
        )}
      </div>
    </Modal>
  )
}

/**
 * Sidebar card listing all OAuth-credentialed Claude Code accounts and
 * letting the operator switch between them. Backed by the accounts
 * route; switching updates the on-disk credential store.
 */
export function AccountSwitcherCard(
  props: { id: string } & MagpieCardGridForwardedProps,
): React.ReactElement {
  // Destructure in the body (per options-objects.md). `id` is the
  // manifest key; the grid bag forwards onto the internal MagpieCard.
  const { id, ...gridProps } = props
  const { data, isLoading } = useAccounts()
  const { data: summary } = useSummary()
  const { data: identity } = useCurrentIdentity()
  const { data: usage } = useUsageLimits()
  const { data: versionData } = useAccountsVersion()
  const queryClient = useQueryClient()
  const switchAccount = useSwitchAccount()
  const [switched, setSwitched] = useState(false)
  const [modalOpen, setModalOpen] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const seenVersion = useRef<number | null>(null)

  const handleRefresh = useCallback(async () => {
    setRefreshing(true)
    // Refresh both the account list and the usage limits the card renders.
    // invalidateQueries resolves once the active refetch settles, so awaiting
    // the usageLimits query keeps the spinner up for the full Anthropic usage
    // round-trip rather than ending when the fast cached accounts query
    // settles. Run in parallel — the two queries are independent.
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['accounts'] }),
      queryClient.invalidateQueries({ queryKey: ['usageLimits'] }),
    ])
    setRefreshing(false)
  }, [queryClient])

  // Account switches arrive as version bumps; a rapid burst of swaps would
  // otherwise fire one usage refetch each, and each refetch is an Anthropic
  // call that contributes to rate limiting. Debounce the auto-refresh so a
  // burst collapses into a single refresh once the swaps settle. The manual
  // refresh button below stays un-debounced — user-initiated refresh is
  // immediate.
  const debouncedAutoRefresh = useDebouncedCallback(
    () => {
      handleRefresh().catch((_e) => {})
    },
    { wait: ACCOUNT_SWITCH_DEBOUNCE_MS },
  )

  useEffect(() => {
    const version = versionData?.version
    if (version === undefined) return
    if (seenVersion.current === null) {
      seenVersion.current = version
      return
    }
    if (version !== seenVersion.current) {
      seenVersion.current = version
      debouncedAutoRefresh()
    }
  }, [versionData?.version, debouncedAutoRefresh])

  const accounts = data?.accounts ?? []
  const active = accounts.find((account) => account.isActive)
  const hasOtherAccounts = accounts.some((account) => !account.isActive)

  async function handleSwitch(id: string): Promise<void> {
    const account = accounts.find((candidate) => candidate.id === id)
    const label = account?.username ?? account?.identifier ?? id
    if (
      !window.confirm(
        `Switch to account "${label}"? This will overwrite ~/.claude/.credentials.json.`,
      )
    )
      return
    try {
      await switchAccount.mutateAsync(id)
      setSwitched(true)
      setTimeout(() => setSwitched(false), 8000)
    } catch {
      // switchAccount.error carries the error; no local state needed
    }
  }

  // Refresh-button used in both the "not configured" path and the
  // active card path. Extracted so we don't duplicate the same JSX
  // (and the same `refreshing` opacity-disable wiring) twice.
  const refreshActions = (
    <button
      type="button"
      onClick={handleRefresh}
      disabled={refreshing}
      className="shrink-0 rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
      aria-label="Refresh account data"
    >
      <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} />
    </button>
  )

  if (!isLoading && data && !data.available) {
    return (
      <MagpieCard
        id={id}
        title="Account"
        actions={refreshActions}
        defaultRowSpan={3}
        {...gridProps}
      >
        <EmptyState
          message="claude-switch not configured"
          detail="Install from github.com/brewpirate/claude-switch to manage multiple accounts."
        />
      </MagpieCard>
    )
  }

  const displayName =
    active?.username || active?.identifier || identity?.name || '—'
  const displayEmail =
    active?.username && active.username !== active.identifier
      ? active.identifier
      : (identity?.email ?? null)

  return (
    <>
      <MagpieCard
        id={id}
        title="Account"
        actions={refreshActions}
        defaultRowSpan={3}
        {...gridProps}
      >
        {isLoading ? (
          <Skeleton className="mx-6 mb-6 h-24" />
        ) : (
          <div className="space-y-4 pb-4">
            <div className="mx-6 rounded-lg border border-primary/20 bg-primary/10 p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate font-medium text-foreground text-sm">
                    {displayName}
                  </p>
                  {displayEmail && (
                    <p className="mt-0.5 truncate font-mono text-muted-foreground text-xs">
                      {displayEmail}
                    </p>
                  )}
                  {active?.description && (
                    <p className="mt-0.5 truncate text-muted-foreground text-xs">
                      {active.description}
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <Badge color="green">active</Badge>
                  {(identity?.plan ?? identity?.subscriptionType) && (
                    <span className="font-mono text-[10px] text-muted-foreground">
                      {[identity?.plan, identity?.subscriptionType]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  )}
                  {identity?.verified && (
                    <span className="font-mono text-[10px] text-status-green">
                      ✓ verified
                    </span>
                  )}
                </div>
              </div>
            </div>

            {summary && (
              <div className="mx-6 space-y-3">
                <div className="space-y-1">
                  <p className="kicker">Today</p>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-xs">
                    <span className="text-foreground">
                      {fmtTokens(summary.today_tokens)} tok
                    </span>
                    <span className="text-muted-foreground">
                      {summary.today_sessions} sessions
                    </span>
                    <span className="text-muted-foreground">
                      {summary.today_tools} tools
                    </span>
                    {summary.today_errors > 0 && (
                      <span className="text-status-red">
                        {summary.today_errors} err
                      </span>
                    )}
                  </div>
                </div>
                <div className="space-y-1">
                  <p className="kicker">This week</p>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-xs">
                    <span className="text-foreground">
                      {fmtTokens(summary.week_tokens)} tok
                    </span>
                    <span className="text-muted-foreground">
                      {summary.week_sessions} sessions
                    </span>
                  </div>
                </div>
              </div>
            )}

            {usage !== undefined && !usage.available && (
              <div className="mx-6 space-y-1.5">
                {/* status 'rate_limited' / 'error' carry a notice; 'not_configured' does not. */}
                {usage.notice && (
                  <p className="font-mono text-[10px] text-status-amber">
                    {usage.notice}
                  </p>
                )}
                <a
                  href="https://claude.ai/settings/limits"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-mono text-[11px] text-muted-foreground/60 underline-offset-2 hover:text-muted-foreground hover:underline"
                >
                  View plan limits on claude.ai ↗
                </a>
              </div>
            )}

            {usage?.available && (
              // Dim the numbers when they are stale (served through a
              // rate-limit/error window) and surface the notice above them.
              <div
                className={mergeClassNames(
                  'mx-6 space-y-3',
                  usage.stale && 'opacity-60',
                )}
              >
                {usage.notice && (
                  <p className="font-mono text-[10px] text-status-amber">
                    {usage.notice}
                  </p>
                )}
                {usage.session && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <p className="kicker">5-hour window</p>
                      <span className="font-mono text-[10px] text-muted-foreground">
                        {usage.session.used_pct}% used
                        {usage.session.resets_at &&
                          ` · resets in ${resetsIn(usage.session.resets_at)}`}
                      </span>
                    </div>
                    <UsageBar
                      pct={usage.session.used_pct}
                      color={usageBarColor(usage.session.used_pct)}
                    />
                  </div>
                )}
                {usage.weekly.length > 0 && (
                  <div className="space-y-2">
                    <p className="kicker">7-day window</p>
                    {usage.weekly.map((week) => (
                      <div key={week.name} className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-[11px] text-muted-foreground">
                            {week.used_pct}%
                          </span>
                          <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                            {week.reset_at &&
                              `resets in ${resetsIn(week.reset_at)}`}
                          </span>
                        </div>
                        <UsageBar
                          pct={week.used_pct}
                          color={usageBarColor(week.used_pct)}
                        />
                      </div>
                    ))}
                  </div>
                )}
                {usage.extra_usage && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <p className="kicker">Extra usage</p>
                      <span className="font-mono text-[10px] text-muted-foreground">
                        ${usage.extra_usage.spent_usd.toFixed(2)} spent
                        {usage.extra_usage.limit_usd != null &&
                          ` / $${usage.extra_usage.limit_usd} limit`}
                      </span>
                    </div>
                    {usage.extra_usage.balance_usd != null && (
                      <p className="font-mono text-[10px] text-muted-foreground">
                        ${usage.extra_usage.balance_usd.toFixed(2)} balance
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {!active && accounts.length === 0 && (
              <div className="mx-6">
                <EmptyState
                  message="No accounts found"
                  detail="Add accounts via claude-switch to see them here."
                />
              </div>
            )}

            {switched && (
              <div className="mx-6 rounded-lg border border-status-amber/20 bg-status-amber/10 p-2.5 text-status-amber text-xs">
                Switched. Restart your Claude session to load the new
                credentials.
              </div>
            )}

            {switchAccount.error && (
              <p className="mx-6 font-mono text-status-red text-xs">
                {switchAccount.error.message}
              </p>
            )}

            {hasOtherAccounts && (
              <div className="mx-6">
                <button
                  type="button"
                  onClick={(): void => setModalOpen(true)}
                  className="w-full rounded-lg border border-border px-3 py-1.5 text-muted-foreground text-xs transition-colors hover:bg-muted hover:text-foreground"
                >
                  Switch Account
                </button>
              </div>
            )}
          </div>
        )}
      </MagpieCard>

      {modalOpen && (
        <AccountSwitcherModal
          accounts={accounts}
          active={active}
          switching={
            switchAccount.isPending ? (switchAccount.variables ?? null) : null
          }
          switched={switched}
          error={switchAccount.error?.message ?? null}
          onSwitch={handleSwitch}
          onClose={(): void => setModalOpen(false)}
        />
      )}
    </>
  )
}
