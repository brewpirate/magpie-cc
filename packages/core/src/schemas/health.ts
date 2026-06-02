import { z } from 'zod'

/** Liveness probe response from `/api/health` — `timestamp` is the server's ISO clock. */
export const HealthResponseSchema = z.object({
  ok: z.boolean(),
  timestamp: z.iso.datetime(),
})
export type HealthResponse = z.infer<typeof HealthResponseSchema>

/**
 * Deeper health snapshot from `/api/system/health`. `otel_drops_total` is the
 * drop count of the most-recent OTLP batch (not a process-lifetime counter), so
 * the dashboard's warning strip reflects current ingest health. Timestamp
 * fields are null when the respective subsystem has never reported.
 */
export const SystemHealthSchema = z.object({
  ok: z.boolean(),
  uptime_ms: z.number(),
  memory_rss_mb: z.number(),
  otel_last_event_at: z.iso.datetime().nullable(),
  sync_last_at: z.iso.datetime().nullable(),
  otel_drops_total: z.number(),
  tzname: z.string(),
})
export type SystemHealth = z.infer<typeof SystemHealthSchema>
