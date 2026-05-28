import type React from 'react'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/Select'
import { useAccounts } from '@/hooks/useQueries'

/**
 * URL search-param sentinel for "no account filter". TanStack Router doesn't
 * serialise `undefined` cleanly through `validateSearch`, so the route reads
 * `account` as `string | undefined` and the Select renders that as this
 * "all" value internally. Callers never see the sentinel — `onChange` emits
 * `undefined` for the all-accounts option.
 */
const ALL_ACCOUNTS_VALUE = '__all__'

/**
 * Props for {@link AccountFilterSelect}. `value` is the currently-selected
 * account id, or `undefined` when no account filter is active.
 * `onChange` receives the new selection (`undefined` for the all-accounts
 * option) so the parent can fold it into its URL search params without
 * having to know about the sentinel above.
 */
export interface AccountFilterSelectProps {
  value: string | undefined
  onChange: (next: string | undefined) => void
}

/**
 * Shared facet selector for the cross-page account filter (issue #306,
 * Phase 4). Used by `/sessions`, `/tokens`, and `/activity` so the control
 * looks the same everywhere and stays in sync with the account catalog.
 * Hides itself when claude-switch isn't available (zero accounts) since
 * the filter would be a no-op.
 */
export function AccountFilterSelect({
  value,
  onChange,
}: AccountFilterSelectProps): React.ReactElement | null {
  const { data } = useAccounts()
  const accounts = data?.accounts ?? []
  if (accounts.length === 0) return null
  const currentValue = value ?? ALL_ACCOUNTS_VALUE
  return (
    <Select
      value={currentValue}
      onValueChange={(nextValue: string): void => {
        onChange(nextValue === ALL_ACCOUNTS_VALUE ? undefined : nextValue)
      }}
    >
      <SelectTrigger className="h-8 w-[180px] font-mono text-xs">
        <SelectValue placeholder="All accounts" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL_ACCOUNTS_VALUE}>All accounts</SelectItem>
        {accounts.map((account) => (
          <SelectItem key={account.id} value={account.id}>
            @{account.identifier || account.username || account.id}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
