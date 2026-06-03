import { describe, expect, test } from 'bun:test'
import type { z } from 'zod'
import {
  CreateTagBody,
  DecisionSchema,
  InboxMessageSchema,
  LiveSessionSchema,
  PatchTagBody,
  RenameSessionBody,
  ScheduleSchema,
  SessionSchema,
  SkillSchema,
  SubagentSchema,
  TagSchema,
  TaskSchema,
  ToolCallSchema,
} from '../src/index'

/**
 * Compile-time exact-type equality. Returns `true` only when X and Y are
 * structurally identical — covers `string | null` vs `string | undefined`,
 * optional vs required, etc. Used below to freeze the inferred type of each
 * domain schema; a subsequent derivation refactor that drifts the inferred
 * type fails to compile here, surfacing the regression at typecheck time
 * rather than as a silent OpenAPI / response shape change.
 */
type Equal<X, Y> =
  (<T>() => T extends X ? 1 : 2) extends <T>() => T extends Y ? 1 : 2
    ? true
    : false

type Expect<T extends true> = T

// --- Frozen domain shapes (the contract callers consume) -------------------

type ExpectedTag = {
  tag_id: string
  name: string
  slug: string
  color: string | null
  created_at: string
}

type ExpectedSession = {
  session_id: string
  // Domain SessionSchema declares source as nullable for legacy JSONL files
  // that don't emit it. Production data (469/469 rows) is always 'ide', but
  // the contract is preserved here — derivation must NOT tighten it.
  source: string | null
  cwd: string | null
  git_branch: string | null
  model: string | null
  started_at: string | null
  ended_at: string | null
  // MAX of event timestamps observed. Separated from `ended_at` in issue
  // #154 so live interactive sessions no longer look ended.
  last_event_ts: string | null
  total_tokens: number
  effective_tokens: number
  cost_usd: number | null
  error_count: number
  stop_reason: string | null
  title: string | null
  // User-supplied overlay; null = no rename. Resolved title for display is
  // `user_title ?? title ?? fallback`. Issue #113.
  user_title: string | null
  // N:N tags attached to this session. Empty array when no tags. Issue #113.
  tags: ExpectedTag[]
  // Fork provenance. Both nullable; both set together when the row was forked
  // from another session (`/branch`, `/rewind`, or `--fork-session`). Issue
  // #175.
  forked_from_session_id: string | null
  forked_from_message_uuid: string | null
  // Derived flag — true iff some other session points at this one via
  // forked_from_session_id. Computed at query time, defaulted in schema so
  // routes that don't compute it still satisfy the contract. Issue #175.
  has_branches: boolean
  // Lifecycle counters: how many times this session has been resumed /
  // compacted / cleared via Claude Code's `/resume`, `/compact`,
  // `/clear`. Derived from SessionStart hook subtypes. Issue #176.
  resume_count: number
  compact_count: number
  clear_count: number
  // Claude account active at `started_at`, resolved at query time via
  // `accountAtTime` against `account_switches`. Null pre-Phase-2 or when
  // the route skipped the lookup. Defaults to null. Issue #306, Phase 4.
  account_id: string | null
}

// The live session shape is the session shape plus two live-only fields.
// This mirrors the production derivation exactly — `LiveSessionSchema` is
// `SessionSchema.extend({ state, current_tool })` — so the expected type is
// derived the same way rather than re-listing every session field by hand.
// Re-listing them was the grandfathered structural clone (#380 Phase 5): the
// two field lists drift silently if a session field changes and only one copy
// is updated. Deriving keeps them coupled, matching the schema's `.extend()`.
//
// The outer mapped type `{ [Field in keyof ...]: ... }` flattens the
// intersection into a single object type. Without it the intersection
// `ExpectedSession & {...}` is NOT structurally identical to the flat object
// that `z.infer<typeof LiveSessionSchema>` produces, so the `Equal<>` check
// below would resolve to `false` and stop catching drift. The flatten keeps
// the assertion exactly as strict as the hand-written version it replaces.
type ExpectedLiveSession = {
  [Field in keyof (ExpectedSession & {
    state: string | null
    current_tool: string | null
  })]: (ExpectedSession & {
    state: string | null
    current_tool: string | null
  })[Field]
}

type ExpectedSubagent = {
  agent_id: string
  parent_tool_use_id: string | null
  agent_type: string | null
  description: string | null
  cwd: string | null
  started_at: string | null
  ended_at: string | null
  duration_ms: number | null
  event_count: number
  input_tokens: number
  output_tokens: number
  cache_read_tokens: number
  cache_create_tokens: number
  total_tokens: number
  effective_tokens: number
}

type ExpectedToolCall = {
  tool_use_id: string
  tool_name: string
  timestamp: string
  duration_ms: number | null
  error: string | null
}

type ExpectedSkill = {
  name: string
  environment: string
  description: string | null
  path: string
  autonomy_level: 'auto' | 'review' | 'manual'
  user_invocable: 0 | 1
  script_count: number
  last_modified: string | null
}

type ExpectedTask = {
  task_id: string
  title: string
  prompt: string
  cwd: string | null
  model: string | null
  schedule_id: string | null
  status:
    | 'pending'
    | 'awaiting_approval'
    | 'running'
    | 'completed'
    | 'failed'
    | 'cancelled'
  session_id: string | null
  consecutive_failures: number
  created_at: string
  started_at: string | null
  ended_at: string | null
  priority: 'low' | 'medium' | 'high'
  quadrant: string | null
  requires_approval: 0 | 1
  risk_level: 'low' | 'medium' | 'high'
  dry_run: 0 | 1
  execution_mode: 'stream' | 'classic'
  assigned_skill: string | null
  approved_at: string | null
  duration_ms: number | null
  output_summary: string | null
}

type ExpectedSchedule = {
  schedule_id: string
  title: string
  cron: string
  prompt: string
  cwd: string | null
  model: string | null
  enabled: 0 | 1
  next_fire_at: string | null
  last_fire_at: string | null
  created_at: string
}

type ExpectedDecision = {
  decision_id: string
  session_id: string
  prompt: string
  status: 'pending' | 'answered' | 'dismissed'
  answer: string | null
  created_at: string
  answered_at: string | null
  session_title: string | null
}

type ExpectedInboxMessage = {
  message_id: string
  session_id: string
  body: string
  read: 0 | 1
  created_at: string
  session_title: string | null
}

// --- Compile-time assertions ----------------------------------------------
//
// Each `_check*` line evaluates Equal<inferred, expected>. If the schema's
// inferred type drifts from the captured shape the file fails to compile,
// blocking the refactor.

type _checkSession = Expect<Equal<z.infer<typeof SessionSchema>, ExpectedSession>>
type _checkLiveSession = Expect<
  Equal<z.infer<typeof LiveSessionSchema>, ExpectedLiveSession>
>
type _checkSubagent = Expect<
  Equal<z.infer<typeof SubagentSchema>, ExpectedSubagent>
>
type _checkToolCall = Expect<
  Equal<z.infer<typeof ToolCallSchema>, ExpectedToolCall>
>
type _checkSkill = Expect<Equal<z.infer<typeof SkillSchema>, ExpectedSkill>>
type _checkTask = Expect<Equal<z.infer<typeof TaskSchema>, ExpectedTask>>
type _checkSchedule = Expect<
  Equal<z.infer<typeof ScheduleSchema>, ExpectedSchedule>
>
type _checkDecision = Expect<
  Equal<z.infer<typeof DecisionSchema>, ExpectedDecision>
>
type _checkInboxMessage = Expect<
  Equal<z.infer<typeof InboxMessageSchema>, ExpectedInboxMessage>
>
type _checkTag = Expect<Equal<z.infer<typeof TagSchema>, ExpectedTag>>

// --- Runtime parse fixtures -----------------------------------------------
//
// The Equal<X, Y> type-level checks above only freeze the *output* shape of
// `z.infer<...>`. They don't catch:
//   - `.default()` value or presence drift (a default disappearing changes
//     parse semantics without changing the inferred type)
//   - `.nullable()` ↔ `.nullish()` (collapse to identical TS type but reject
//     `undefined` differently at parse time)
//   - `.transform()` / `.refine()` semantics swapping
//
// One round-trip parse per schema closes those gaps cheaply.

describe('domain schema parse semantics', () => {
  test('SessionSchema accepts a NULL source (legacy JSONL backward-compat)', () => {
    // SessionRowSchema declares source: z.string().default('ide'). The
    // domain SessionSchema overrides to nullable, which removes that default
    // — a missing `source` field would now throw. The override exists so a
    // legacy row with source = NULL parses cleanly; this fixture pins that
    // behaviour against future drift if someone reverts the override.
    const parsed = SessionSchema.parse({
      session_id: 's1',
      source: null,
      cwd: null,
      git_branch: null,
      model: null,
      started_at: null,
      ended_at: null,
      last_event_ts: null,
      total_tokens: 0,
      effective_tokens: 0,
      cost_usd: null,
      error_count: 0,
      stop_reason: null,
      title: null,
      user_title: null,
      tags: [],
      forked_from_session_id: null,
      forked_from_message_uuid: null,
    })
    expect(parsed.source).toBeNull()
    expect(parsed.title).toBeNull()
    expect(parsed.user_title).toBeNull()
    expect(parsed.tags).toEqual([])
    expect(parsed.forked_from_session_id).toBeNull()
    expect(parsed.has_branches).toBe(false)
  })

  test('SkillSchema accepts a row missing autonomy_level (defaults to review)', () => {
    const parsed = SkillSchema.parse({
      name: 'my-skill',
      environment: 'global',
      description: null,
      path: '/x',
      user_invocable: 0,
      script_count: 0,
      last_modified: null,
    })
    expect(parsed.autonomy_level).toBe('review')
  })

  test('SkillSchema rejects an autonomy_level outside the enum', () => {
    expect(() =>
      SkillSchema.parse({
        name: 'x',
        environment: 'global',
        description: null,
        path: '/x',
        autonomy_level: 'banana',
        user_invocable: 0,
        script_count: 0,
        last_modified: null,
      }),
    ).toThrow()
  })

  test('TaskSchema requires a non-null title (matches DDL NOT NULL)', () => {
    // Contract trio tightening: the previous .extend({ title: nullable })
    // override was dropped because the dashboard always supplies a derived
    // title and the DDL is NOT NULL. A row missing title must throw.
    const parsed = TaskSchema.parse({
      task_id: 't1',
      title: 'my task',
      prompt: 'hi',
      cwd: null,
      model: null,
      schedule_id: null,
      session_id: null,
      consecutive_failures: 0,
      created_at: '2026-05-09T00:00:00Z',
      started_at: null,
      ended_at: null,
      quadrant: null,
      requires_approval: 0,
      dry_run: 0,
      assigned_skill: null,
      approved_at: null,
      duration_ms: null,
      output_summary: null,
    })
    expect(parsed.title).toBe('my task')
    expect(parsed.status).toBe('pending')
    expect(parsed.priority).toBe('medium')
    expect(() =>
      TaskSchema.parse({
        task_id: 't2',
        title: null,
        prompt: 'hi',
        cwd: null,
        model: null,
        schedule_id: null,
        session_id: null,
        consecutive_failures: 0,
        created_at: '2026-05-09T00:00:00Z',
        started_at: null,
        ended_at: null,
        quadrant: null,
        requires_approval: 0,
        dry_run: 0,
        assigned_skill: null,
        approved_at: null,
        duration_ms: null,
        output_summary: null,
      }),
    ).toThrow()
  })

  test('DecisionSchema requires a non-null session_id (matches DDL NOT NULL)', () => {
    // Contract trio tightening: every decision is raised by a running
    // session, so session_id is always populated. The previous override
    // was a stale historical contract.
    const parsed = DecisionSchema.parse({
      decision_id: 'd1',
      session_id: 's1',
      prompt: 'q?',
      answer: null,
      created_at: '2026-05-09T00:00:00Z',
      answered_at: null,
      session_title: null,
    })
    expect(parsed.session_id).toBe('s1')
    expect(parsed.status).toBe('pending')
    expect(() =>
      DecisionSchema.parse({
        decision_id: 'd2',
        session_id: null,
        prompt: 'q?',
        answer: null,
        created_at: '2026-05-09T00:00:00Z',
        answered_at: null,
        session_title: null,
      }),
    ).toThrow()
  })

  test('InboxMessageSchema requires a non-null session_id (matches DDL NOT NULL)', () => {
    // Contract trio tightening: ops_inbox messages are always written by a
    // running session, so session_id is always populated. The previous
    // override was a stale historical contract.
    const parsed = InboxMessageSchema.parse({
      message_id: 'm1',
      session_id: 's1',
      body: 'hello',
      read: 0,
      created_at: '2026-05-11T00:00:00Z',
      session_title: null,
    })
    expect(parsed.session_id).toBe('s1')
    expect(parsed.read).toBe(0)
    expect(() =>
      InboxMessageSchema.parse({
        message_id: 'm2',
        session_id: null,
        body: 'hello',
        read: 0,
        created_at: '2026-05-11T00:00:00Z',
        session_title: null,
      }),
    ).toThrow()
  })

  test('Domain shapes that inherit row defaults: ScheduleSchema fills enabled = 1', () => {
    const parsed = ScheduleSchema.parse({
      schedule_id: 'sch1',
      title: 't',
      cron: '* * * * *',
      prompt: 'do thing',
      cwd: null,
      model: null,
      next_fire_at: null,
      last_fire_at: null,
      created_at: '2026-05-09T00:00:00Z',
    })
    expect(parsed.enabled).toBe(1)
  })

  test('TagSchema parses a representative tag row', () => {
    const parsed = TagSchema.parse({
      tag_id: 'tag-1',
      name: 'Bug fix',
      slug: 'bug-fix',
      color: null,
      created_at: '2026-05-13T00:00:00Z',
    })
    expect(parsed.slug).toBe('bug-fix')
    expect(parsed.color).toBeNull()
  })

  test('CreateTagBody rejects null name (matches contract-trio pattern)', () => {
    // Symmetric to TaskSchema/DecisionSchema/InboxMessageSchema null-rejection
    // fixtures — name is required on tag creation. Issue #113.
    expect(() => CreateTagBody.parse({ name: null })).toThrow()
    expect(() => CreateTagBody.parse({ name: '' })).toThrow()
    expect(() => CreateTagBody.parse({})).toThrow()
    expect(CreateTagBody.parse({ name: 'ok' })).toEqual({ name: 'ok' })
  })

  test('PatchTagBody rejects null name (string-or-absent only)', () => {
    // name is `.optional()` not `.nullable()` — undefined is OK (no change),
    // null is rejected (no semantic meaning for "clear the name"; tags
    // without names can't exist).
    expect(() => PatchTagBody.parse({ name: null })).toThrow()
    expect(() => PatchTagBody.parse({ name: '' })).toThrow()
    expect(PatchTagBody.parse({})).toEqual({})
    expect(PatchTagBody.parse({ name: 'renamed' })).toEqual({ name: 'renamed' })
  })

  test('RenameSessionBody accepts null user_title (clears the override) but rejects empty string', () => {
    // user_title is intentionally nullable — `null` is the "clear the
    // rename" path. Empty string is rejected because that's a meaningless
    // title; clients should send null to clear.
    expect(RenameSessionBody.parse({ user_title: null })).toEqual({
      user_title: null,
    })
    expect(RenameSessionBody.parse({ user_title: 'My session' })).toEqual({
      user_title: 'My session',
    })
    expect(() => RenameSessionBody.parse({ user_title: '' })).toThrow()
    expect(() => RenameSessionBody.parse({})).toThrow()
  })
})
