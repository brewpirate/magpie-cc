import {
  CREATE_PAGE_TEMPLATES_DDL,
  PAGE_TEMPLATES_INDEX_DDL,
} from '@helios/core'
import type { Migration } from 'zqlite'

/**
 * Fixed seed timestamp for the built-in presets. Built-ins aren't "created" at
 * a meaningful moment, so a deterministic literal (not `now`) keeps the seed
 * idempotent and the migration testable.
 */
const SEED_TS = '2026-06-01T00:00:00.000Z'

/**
 * Built-in preset layouts seeded on first run. Each `manifest` references real
 * registry `cardKey`s (the grid looks each up in `CARD_REGISTRY`); spans mirror
 * the cards' natural footprints. These are a starting point the user is
 * expected to revise — they're ordinary rows, editable/removable like any
 * template once a management UI exists. Seeded via idempotent
 * `INSERT OR IGNORE` on the fixed `builtin-*` ids.
 */
const BUILTIN_PRESETS: readonly {
  id: string
  name: string
  description: string
  manifest: string
}[] = [
  {
    id: 'builtin-token-dashboard',
    name: 'Token Dashboard',
    description:
      'Token burn, cache efficiency, productivity, and cost by outcome.',
    manifest:
      '[{"id":"tokens-timeline","colSpan":12,"rowSpan":2,"minColSpan":6},{"id":"cache-efficiency","colSpan":3,"minColSpan":3},{"id":"productivity","colSpan":3,"minColSpan":3},{"id":"cost-by-outcome","colSpan":6,"minColSpan":4}]',
  },
  {
    id: 'builtin-live-ops',
    name: 'Live Ops',
    description:
      'Claude status, live sessions, system pressure, and session outcomes.',
    manifest:
      '[{"id":"claude-status","colSpan":6,"rowSpan":2,"minColSpan":4},{"id":"live-sessions","colSpan":3,"rowSpan":2,"minColSpan":3},{"id":"system-pressure","colSpan":12,"rowSpan":2,"minColSpan":6},{"id":"session-outcomes","colSpan":6,"minColSpan":4}]',
  },
]

/**
 * Escapes a value for inlining inside a single-quoted SQL string literal by
 * doubling embedded single quotes (SQL's standard escape). Migration SQL runs
 * as raw strings — there's no prepared-statement seam here — so any
 * interpolated free text (a preset named "User's Dashboard") must be escaped or
 * it produces invalid SQL.
 */
function sqlQuote(value: string): string {
  return value.replace(/'/g, "''")
}

/**
 * Builds the idempotent seed INSERT for one preset. `is_builtin = 1`,
 * `page_defaults` fixed to the 7d window every page defaults to. Every
 * interpolated value is passed through {@link sqlQuote} so a preset whose name
 * or description contains an apostrophe can't break the statement.
 */
function seedInsertSql(preset: (typeof BUILTIN_PRESETS)[number]): string {
  return `INSERT OR IGNORE INTO page_templates (template_id, name, description, is_builtin, manifest, page_defaults, created_at, updated_at) VALUES ('${sqlQuote(preset.id)}', '${sqlQuote(preset.name)}', '${sqlQuote(preset.description)}', 1, '${sqlQuote(preset.manifest)}', '{"range":"7d"}', '${SEED_TS}', '${SEED_TS}')`
}

/**
 * Creates the `page_templates` table and seeds the built-in presets (#338
 * Slice 5). Append-only; the seed INSERTs are idempotent (`INSERT OR IGNORE`
 * on the fixed `builtin-*` ids).
 */
export const pageTemplates: Migration = {
  version: 15,
  up: [
    CREATE_PAGE_TEMPLATES_DDL,
    ...PAGE_TEMPLATES_INDEX_DDL,
    ...BUILTIN_PRESETS.map(seedInsertSql),
  ],
}
