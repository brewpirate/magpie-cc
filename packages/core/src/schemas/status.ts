import { z } from 'zod'

/**
 * One component row of the upstream Claude status page (proxied via
 * `/api/status/claude`). Mirrors the statuspage.io component shape; `status` is
 * a free-form string (e.g. `'operational'`, `'degraded_performance'`) passed
 * through verbatim rather than narrowed, so a new upstream status never breaks
 * the parse.
 */
export const ClaudeStatusComponentSchema = z.object({
  id: z.string(),
  name: z.string(),
  status: z.string(),
  group: z.boolean(),
  showcase: z.boolean(),
})
export type ClaudeStatusComponent = z.infer<typeof ClaudeStatusComponentSchema>

/** Response of `/api/status/claude` — overall indicator plus per-component status. */
export const ClaudeStatusSchema = z.object({
  status: z.object({
    indicator: z.string(),
    description: z.string(),
  }),
  components: z.array(ClaudeStatusComponentSchema),
})
export type ClaudeStatus = z.infer<typeof ClaudeStatusSchema>
