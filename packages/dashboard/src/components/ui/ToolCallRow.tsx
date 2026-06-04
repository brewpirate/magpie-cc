import type React from 'react'
import { Badge } from '@/components/ui/Badge'

/**
 * The fields {@link ToolCallRow} renders from one tool invocation. Both the
 * task-board detail sheet and the top-sessions detail sheet hand back tool
 * records carrying exactly these fields (under different id keys, supplied as
 * the React `key` by the caller, so it is not part of this shape).
 */
export interface ToolCallRowProps {
  /** Tool name, e.g. `Bash` or `Read`; rendered red when {@link ToolCallRowProps.error} is set. */
  toolName: string
  /** ISO timestamp of the invocation; rendered as a local time-of-day. */
  timestamp: string
  /** Wall-clock duration in milliseconds, or null when not recorded. */
  durationMs: number | null
  /** Error message if the call failed, or null on success. */
  error: string | null
  /**
   * When true, append a small `err` {@link Badge} to failed rows. The
   * top-sessions sheet wants the badge; the task-board sheet conveys the
   * failure with the red tool name alone. Defaults to false.
   */
  showErrorBadge?: boolean
}

/**
 * One recent-tool-call row: a muted local timestamp, the tool name (red on
 * error, primary otherwise), and a right-aligned duration. Shared by the
 * task-board detail sheet and the top-sessions detail sheet, which inlined a
 * byte-for-byte copy of this row. The row layout is shared knowledge — a
 * change to how a tool call reads (the columns, the error colour) must land in
 * both sheets at once. The only legitimate divergence, an extra `err` badge on
 * one of the two surfaces, is gated by {@link ToolCallRowProps.showErrorBadge}.
 */
export function ToolCallRow({
  toolName,
  timestamp,
  durationMs,
  error,
  showErrorBadge = false,
}: ToolCallRowProps): React.ReactElement {
  return (
    <div className="flex items-center gap-2 border-border/40 border-b py-1 text-xs">
      <span className="shrink-0 font-mono text-muted-foreground">
        {new Date(timestamp).toLocaleTimeString()}
      </span>
      <span
        className={`font-mono ${error ? 'text-status-red' : 'text-primary'}`}
      >
        {toolName}
      </span>
      {durationMs !== null && (
        <span className="ml-auto text-muted-foreground">{durationMs}ms</span>
      )}
      {showErrorBadge && error && (
        <Badge color="red" className="ml-auto">
          err
        </Badge>
      )}
    </div>
  )
}
