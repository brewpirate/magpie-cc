import { describe, expect, test } from 'bun:test'
import type { z } from 'zod'
import {
  DecisionSchema,
  InboxMessageSchema,
  LiveSessionSchema,
  ScheduleSchema,
  SessionSchema,
  SkillSchema,
  SubagentSchema,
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
  total_tokens: number
  effective_tokens: number
  cost_usd: number | null
  error_count: number
  stop_reason: string | null
  title: string | null
}

type ExpectedLiveSession = {
  session_id: string
  source: string | null
  cwd: string | null
  git_branch: string | null
  model: string | null
  started_at: string | null
  ended_at: string | null
  total_tokens: number
  effective_tokens: number
  cost_usd: number | null
  error_count: number
  stop_reason: string | null
  title: string | null
  state: string | null
  current_tool: string | null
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
  ts: string
  duration_ms: number | null
  error: string | null
}

type ExpectedSkill = {
  name: string
  environment: string
  description: string | null
  path: string
  autonomy_level: 'auto' | 'review' | 'manual'
  user_invocable: number
  script_count: number
  last_modified: string | null
}

type ExpectedTask = {
  task_id: string
  title: string | null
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
  requires_approval: number
  risk_level: 'low' | 'medium' | 'high'
  dry_run: number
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
  enabled: number
  next_fire_at: string | null
  last_fire_at: string | null
  created_at: string
}

type ExpectedDecision = {
  decision_id: string
  // Current contract: domain DecisionSchema permits null session_id even
  // though OpsDecisionRowSchema requires it (PR #104 I1). Preserved here —
  // tightening to non-null is a downstream change for callers, out of scope
  // for this pure-refactor PR.
  session_id: string | null
  prompt: string
  status: 'pending' | 'answered' | 'dismissed'
  answer: string | null
  created_at: string
  answered_at: string | null
  session_title: string | null
}

type ExpectedInboxMessage = {
  message_id: string
  // Current contract — see ExpectedDecision note.
  session_id: string | null
  body: string
  read: number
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

// Runtime sentinel so the test file is picked up by `bun test`. The real
// guard is the type-level Expect<...> assertions above; if they break,
// typecheck fails before the test ever runs.
describe('domain schema shapes', () => {
  test('compile-time equality assertions hold (sentinel)', () => {
    expect(true).toBe(true)
  })
})
