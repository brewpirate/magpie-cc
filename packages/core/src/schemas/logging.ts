import { z } from 'zod'

/**
 * Response of `GET /api/config/logging` — the server's debug-logging state.
 * `filePath` is null when file logging is off (stdout only). The dashboard's
 * `LoggingConfig` type is this shape.
 */
export const LoggingConfigSchema = z.object({
  debugEnabled: z.boolean(),
  filePath: z.string().nullable(),
})
export type LoggingConfig = z.infer<typeof LoggingConfigSchema>

/** Request body for `PUT /api/config/logging` — partial update of either field. */
export const LoggingConfigBodySchema = z.object({
  debugEnabled: z.boolean().optional(),
  filePath: z.string().nullable().optional(),
})
export type LoggingConfigBody = z.infer<typeof LoggingConfigBodySchema>
