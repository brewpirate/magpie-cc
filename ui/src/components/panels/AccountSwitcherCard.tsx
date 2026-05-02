import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Card, CardHeader, CardTitle } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Skeleton, EmptyState } from "@/components/ui/Skeleton";
import { useAccounts, useSummary } from "@/hooks/useQueries";
import { api } from "@/lib/api";
import type { ClaudeAccount } from "@/lib/api";

function relTime(ts: string | null) {
  if (!ts) return null;
  const d = Date.now() - new Date(ts).getTime();
  if (d < 60_000) return "just now";
  if (d < 3_600_000) return `${Math.floor(d / 60_000)}m ago`;
  if (d < 86_400_000) return `${Math.floor(d / 3_600_000)}h ago`;
  return `${Math.floor(d / 86_400_000)}d ago`;
}

function AccountRow({ account, onSwitch, switching }: {
  account: ClaudeAccount;
  onSwitch: (id: string) => void;
  switching: string | null;
}) {
  return (
    <div className="flex items-center justify-between px-3 py-2.5 rounded-lg bg-surface-2 hover:bg-border transition-colors">
      <div className="min-w-0 flex-1">
        <p className="text-sm text-text truncate">{account.username || account.identifier}</p>
        {account.description && (
          <p className="text-xs text-text-dim truncate">{account.description}</p>
        )}
        {account.lastUsed && (
          <p className="text-xs text-text-subtle">{relTime(account.lastUsed)}</p>
        )}
      </div>
      <button
        onClick={() => onSwitch(account.id)}
        disabled={!!switching}
        className="ml-3 shrink-0 px-3 py-1.5 rounded-lg border border-accent/40 bg-accent/10 text-xs text-accent hover:bg-accent/20 transition-colors disabled:opacity-50"
      >
        {switching === account.id ? "Switching…" : "Switch"}
      </button>
    </div>
  );
}

export function AccountSwitcherCard() {
  const { data, isLoading } = useAccounts();
  const { data: summary } = useSummary();
  const queryClient = useQueryClient();
  const [switching, setSwitching] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [switched, setSwitched] = useState(false);

  const accounts = data?.accounts ?? [];
  const active = accounts.find(a => a.isActive);
  const others = accounts.filter(a => !a.isActive);

  async function handleSwitch(id: string) {
    const account = accounts.find(a => a.id === id);
    const label = account?.username || account?.identifier || id;
    if (!window.confirm(`Switch to account "${label}"? This will overwrite ~/.claude/.credentials.json.`)) return;
    setSwitching(id);
    setError(null);
    setSwitched(false);
    try {
      await api.switchAccount(id);
      await queryClient.invalidateQueries({ queryKey: ["accounts"] });
      setSwitched(true);
      setTimeout(() => setSwitched(false), 8_000);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSwitching(null);
    }
  }

  if (!isLoading && data && !data.available) {
    return (
      <Card>
        <CardHeader><CardTitle>Account</CardTitle></CardHeader>
        <EmptyState
          message="claude-switch not configured"
          detail="Install from github.com/brewpirate/claude-switch to manage multiple accounts."
        />
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader><CardTitle>Account</CardTitle></CardHeader>
      {isLoading ? (
        <Skeleton className="h-24 mx-6 mb-6" />
      ) : (
        <div className="space-y-4 pb-2">
          {active && (
            <div className="mx-6 p-3 rounded-lg bg-accent/10 border border-accent/20">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-text truncate">
                    {active.username || active.identifier}
                  </p>
                  {active.description && (
                    <p className="text-xs text-text-dim mt-0.5 truncate">{active.description}</p>
                  )}
                </div>
                <Badge color="green">active</Badge>
              </div>
              {summary && (
                <div className="mt-2 pt-2 border-t border-accent/10 flex items-center gap-4 text-xs">
                  <span className="text-text-subtle">Today</span>
                  <span className="font-mono text-text">{summary.today_tokens.toLocaleString()} tokens</span>
                  <span className="font-mono text-text-dim">{summary.today_sessions} sessions</span>
                </div>
              )}
            </div>
          )}

          {others.length > 0 && (
            <div className="mx-6 space-y-2">
              <p className="kicker">Switch to</p>
              {others.map(account => (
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
            <p className="mx-6 text-xs text-status-red font-mono">{error}</p>
          )}

          {switched && (
            <div className="mx-6 p-2.5 rounded-lg bg-status-amber/10 border border-status-amber/20 text-xs text-status-amber">
              Switched. Restart your Claude session to load the new credentials.
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
