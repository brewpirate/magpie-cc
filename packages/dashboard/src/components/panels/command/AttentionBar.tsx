import { AlertTriangle } from 'lucide-react'
import type React from 'react'
import { useAttention } from '@/hooks/useQueries'

/**
 * Top-of-page banner that surfaces "needs attention" items (pending
 * decisions, errored tasks). Returns `null` when nothing needs
 * attention so the page header stays compact during quiet periods.
 */
export function AttentionBar(): React.ReactElement | null {
  const { data } = useAttention()
  if (!data || data.all_clear) return null
  return (
    <div className="mb-6 flex animate-fade-in items-start gap-3 rounded-xl border border-status-red/30 bg-status-red/10 px-4 py-3 text-status-red">
      <AlertTriangle size={16} className="mt-0.5 shrink-0" />
      <div className="flex flex-col gap-1">
        {data.issues.map((issue) => (
          <span key={issue.message} className="text-sm">
            {issue.message}
          </span>
        ))}
      </div>
    </div>
  )
}
