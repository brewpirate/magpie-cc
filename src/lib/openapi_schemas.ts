import { z } from "@hono/zod-openapi";

// ── Shared primitives ────────────────────────────────────────────────────────
export const ErrorSchema = z.object({ error: z.string() });
export const OkSchema = z.object({ ok: z.literal(true) });
export const RangeQuery = z.object({
  range: z.enum(["today", "7d", "30d"]).optional().default("7d"),
});
export const UuidParam = z.object({ id: z.string().uuid() });

// ── Sessions ─────────────────────────────────────────────────────────────────
export const SessionSchema = z.object({
  session_id: z.string(),
  source: z.string().nullable(),
  cwd: z.string().nullable(),
  git_branch: z.string().nullable(),
  model: z.string().nullable(),
  started_at: z.string().nullable(),
  ended_at: z.string().nullable(),
  total_tokens: z.number(),
  effective_tokens: z.number(),
  cost_usd: z.number().nullable(),
  error_count: z.number(),
  stop_reason: z.string().nullable(),
  title: z.string().nullable(),
});

export const LiveSessionSchema = SessionSchema.extend({
  state: z.string().nullable(),
  current_tool: z.string().nullable(),
});

// ── Tasks ────────────────────────────────────────────────────────────────────
export const TaskSchema = z.object({
  task_id: z.string(),
  title: z.string().nullable(),
  prompt: z.string(),
  cwd: z.string().nullable(),
  model: z.string().nullable(),
  schedule_id: z.string().nullable(),
  status: z.enum(["pending", "running", "done", "failed", "cancelled", "awaiting_approval"]),
  session_id: z.string().nullable(),
  consecutive_failures: z.number(),
  created_at: z.string(),
  started_at: z.string().nullable(),
  ended_at: z.string().nullable(),
  result_summary: z.string().nullable(),
  priority: z.enum(["high", "medium", "low"]),
  quadrant: z.string().nullable(),
  requires_approval: z.number(),
  risk_level: z.enum(["low", "medium", "high"]),
  dry_run: z.number(),
  execution_mode: z.enum(["stream", "classic"]),
  assigned_skill: z.string().nullable(),
  approved_at: z.string().nullable(),
  duration_ms: z.number().nullable(),
  output_summary: z.string().nullable(),
});

export const CreateTaskBody = z.object({
  title: z.string().min(1).optional(),
  prompt: z.string().min(1),
  cwd: z.string().optional(),
  model: z.string().optional(),
  priority: z.enum(["high", "medium", "low"]).optional(),
  quadrant: z.string().optional(),
  requires_approval: z.boolean().optional(),
  risk_level: z.enum(["low", "medium", "high"]).optional(),
  dry_run: z.boolean().optional(),
  execution_mode: z.enum(["stream", "classic"]).optional(),
  assigned_skill: z.string().optional(),
});

// ── Schedules ────────────────────────────────────────────────────────────────
export const ScheduleSchema = z.object({
  schedule_id: z.string(),
  title: z.string(),
  cron: z.string(),
  prompt: z.string(),
  cwd: z.string().nullable(),
  model: z.string().nullable(),
  enabled: z.number(),
  next_fire_at: z.string().nullable(),
  last_fire_at: z.string().nullable(),
  created_at: z.string(),
});

export const CreateScheduleBody = z.object({
  title: z.string().min(1),
  cron: z.string().min(1),
  prompt: z.string().min(1),
  cwd: z.string().optional(),
  model: z.string().optional(),
});

export const PatchScheduleBody = z.object({
  title: z.string().min(1).optional(),
  cron: z.string().min(1).optional(),
  prompt: z.string().min(1).optional(),
  cwd: z.string().nullable().optional(),
  model: z.string().nullable().optional(),
  enabled: z.boolean().optional(),
});

// ── Decisions ────────────────────────────────────────────────────────────────
export const DecisionSchema = z.object({
  decision_id: z.string(),
  session_id: z.string().nullable(),
  prompt: z.string(),
  status: z.enum(["pending", "answered", "dismissed"]),
  answer: z.string().nullable(),
  created_at: z.string(),
  answered_at: z.string().nullable(),
  session_title: z.string().nullable(),
});

export const AnswerBody = z.object({ answer: z.string().min(1) });

// ── Inbox ────────────────────────────────────────────────────────────────────
export const InboxMessageSchema = z.object({
  message_id: z.string(),
  session_id: z.string().nullable(),
  body: z.string(),
  read: z.number(),
  created_at: z.string(),
  session_title: z.string().nullable(),
});

// ── Skills ───────────────────────────────────────────────────────────────────
export const SkillSchema = z.object({
  name: z.string(),
  environment: z.string(),
  description: z.string().nullable(),
  path: z.string(),
  autonomy_level: z.enum(["auto", "review", "manual"]),
  user_invocable: z.number(),
  script_count: z.number(),
  last_modified: z.string().nullable(),
});

// ── MCP ──────────────────────────────────────────────────────────────────────
export const McpServerSchema = z.object({
  server: z.string(),
  totalCalls: z.number(),
  errorCount: z.number(),
  avgLatencyMs: z.number().nullable(),
  p95LatencyMs: z.number().nullable(),
});

export const McpToolSchema = z.object({
  tool: z.string(),
  callCount: z.number(),
  p50Ms: z.number().nullable(),
  p95Ms: z.number().nullable(),
  maxMs: z.number().nullable(),
  errorRate: z.number(),
});
