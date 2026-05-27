import { z } from 'zod'

/**
 * Evidence payloads per signal, discriminated by `kind`. The single source of
 * truth for both the detector's output type and the API boundary: the route
 * (`/triage/sessions/:id/signals`) and the dashboard validate against this
 * exact schema, and {@link StruggleEvidence} is inferred from it. Adding a new
 * signal means extending this union here (plus `STRUGGLE_WEIGHTS` in
 * `../struggle`, the detector engine that emits these payloads).
 *
 * `rare-command` arrays are `.readonly()` so the inferred type keeps the
 * `readonly string[]` the detector constructs them as.
 */
export const StruggleEvidenceSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('duplicate-tool'),
    toolName: z.string(),
    inputHash: z.string(),
    calls: z.number(),
  }),
  z.object({
    kind: z.literal('output-collapse'),
    consecutiveTurns: z.number(),
    lastOutputTokens: z.number(),
  }),
  z.object({
    kind: z.literal('stderr-retry'),
    toolName: z.string(),
    retriesWithinWindow: z.number(),
  }),
  z.object({
    kind: z.literal('thinking-spike'),
    // Length of the post-error thinking signature in bytes.
    spikeBytes: z.number(),
    // Session-wide mean thinking signature length, for context.
    baselineBytes: z.number(),
  }),
  z.object({
    kind: z.literal('time-gap'),
    // Tool whose result the agent waited on (or null if unknown).
    toolName: z.string().nullable(),
    gapSeconds: z.number(),
  }),
  z.object({
    kind: z.literal('plan-mode-no-exit'),
    // Net unclosed plan-mode entries (entries minus exits).
    unresolvedEntries: z.number(),
  }),
  z.object({
    kind: z.literal('task-reminder'),
    fires: z.number(),
  }),
  z.object({
    kind: z.literal('rare-command'),
    // Distinct rare-command families that fired (e.g. ['git-recovery']).
    families: z.array(z.string()).readonly(),
    // Total matches across all families.
    matches: z.number(),
    // Up to N example commands as evidence; redacted/shortened.
    examples: z.array(z.string()).readonly(),
  }),
])
export type StruggleEvidence = z.infer<typeof StruggleEvidenceSchema>
