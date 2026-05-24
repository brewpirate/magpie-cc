import { useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Square } from 'lucide-react'
import type React from 'react'
import { useEmergencyStatus } from '@/hooks/useQueries'
import { api } from '@/lib/api'

/**
 * Banner shown when tasks are actively running, with a button to stop all.
 * Renders nothing when no tasks are running.
 */
export function EmergencyStopBanner(): React.ReactElement | null {
  const { data } = useEmergencyStatus()
  const qc = useQueryClient()
  if (!data || data.running === 0) return null

  async function stopAll(): Promise<void> {
    await api.emergencyStop()
    qc.invalidateQueries({ queryKey: ['tasks'] })
    qc.invalidateQueries({ queryKey: ['emergencyStatus'] })
  }

  return (
    <div className="mb-4 flex animate-fade-in items-center gap-3 rounded-xl border border-status-red/30 bg-status-red/10 px-4 py-3 text-status-red">
      <AlertTriangle size={16} className="shrink-0" />
      <span className="flex-1 font-mono text-sm">
        {data.running} task{data.running !== 1 ? 's' : ''} running
        {data.queued > 0 ? `, ${data.queued} queued` : ''}
      </span>
      <button
        type="button"
        onClick={stopAll}
        className="flex items-center gap-1.5 rounded-lg bg-status-red/20 px-3 py-1 font-mono text-sm transition-colors hover:bg-status-red/30"
      >
        <Square size={12} /> Stop all
      </button>
    </div>
  )
}
