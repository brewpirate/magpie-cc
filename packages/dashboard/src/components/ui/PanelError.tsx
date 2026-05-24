import { AlertCircle } from 'lucide-react'
import type React from 'react'

export function PanelError({
  error,
  label,
}: {
  error: unknown
  label?: string
}): React.ReactElement {
  let msg = 'Request failed'
  if (error instanceof Error) msg = error.message
  else if (typeof error === 'string') msg = error
  return (
    <div className="flex items-start gap-2 rounded-lg border border-status-red/30 bg-status-red/10 p-3 text-status-red text-xs">
      <AlertCircle size={14} className="mt-0.5 shrink-0" />
      <div className="break-all font-mono">
        {label ? `${label}: ` : ''}
        {msg}
      </div>
    </div>
  )
}
