import {
  type UseMutationResult,
  type UseQueryResult,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import {
  api,
  type SignalLabelJudgment,
  type TokensQuery,
  type TokensSort,
} from '@/lib/api'
import type { Session } from '@magpie/core'
import type {
  ImportAccountBody,
  PageDefaults,
  PageManifestEntry,
} from '@/lib/schemas'
import { SessionDetailResponseSchema } from '@/lib/schemas'
import { useRefreshIntervals } from './refresh-intervals-context'
import { hookFor } from './use-query-factory'

export const useClaudeStatus = hookFor({
  queryKey: 'claudeStatus',
  queryFn: api.claudeStatus,
  staleTime: 60_000,
})
export const useSystemHealth = hookFor({
  queryKey: 'systemHealth',
  queryFn: api.systemHealth,
  refetchInterval: 'dashboards',
})
export const useSummary = hookFor({
  queryKey: 'summary',
  queryFn: api.summary,
  refetchInterval: 'dashboards',
})
export const useAttention = hookFor({
  queryKey: 'attention',
  queryFn: api.attention,
  refetchInterval: 'lists',
})
export const useLiveSessions = hookFor({
  queryKey: 'liveSessions',
  queryFn: api.liveSessions,
  refetchInterval: 'live',
})
export const useSessionDetails = hookFor({
  queryKey: 'session',
  queryFn: api.sessionDetails,
})

/**
 * Live session row for the terminal page's stats strip. Polls
 * `/api/sessions/:id` every 5s and gates the query with `enabled` so it
 * doesn't fire until a claude session UUID is associated with the terminal.
 * `retry: false` keeps the 404 quiet during the gap between launch and the
 * first JSONL sync that creates the row.
 *
 * Hand-written rather than via `hookFor` because the factory does not
 * support `enabled` or `retry`.
 */
export const useTerminalSessionStats = (
  sessionId: string | null,
): UseQueryResult<Awaited<ReturnType<typeof api.sessionDetails>>, Error> => {
  const intervals = useRefreshIntervals()
  return useQuery({
    queryKey: ['terminalSessionStats', sessionId],
    queryFn: () => api.sessionDetails(sessionId ?? ''),
    enabled: sessionId !== null && sessionId.length > 0,
    refetchInterval: intervals.live,
    retry: false,
  })
}

export const useTokenUsage = hookFor({
  queryKey: 'tokenUsage',
  queryFn: api.tokenUsage,
  staleTime: 60_000,
})
export const useCacheEfficiency = hookFor({
  queryKey: 'cacheEfficiency',
  queryFn: api.cacheEfficiency,
  staleTime: 60_000,
})
export const useSessionOutcomes = hookFor({
  queryKey: 'sessionOutcomes',
  queryFn: api.sessionOutcomes,
  staleTime: 60_000,
})
export const useToolLatency = hookFor({
  queryKey: 'toolLatency',
  queryFn: api.toolLatency,
  staleTime: 60_000,
})
export const useHookActivity = hookFor({
  queryKey: 'hookActivity',
  queryFn: api.hookActivity,
  staleTime: 60_000,
})
export const useSessionsByProject = hookFor({
  queryKey: 'sessionsByProject',
  queryFn: api.sessionsByProject,
  staleTime: 60_000,
})
export const useAgentFanout = hookFor({
  queryKey: 'agentFanout',
  queryFn: api.agentFanout,
  staleTime: 60_000,
})
export const useEditDecisions = hookFor({
  queryKey: 'editDecisions',
  queryFn: api.editDecisions,
  staleTime: 60_000,
})
export const useProductivity = hookFor({
  queryKey: 'productivity',
  queryFn: api.productivity,
  staleTime: 60_000,
})
export const usePressure = hookFor({
  queryKey: 'pressure',
  queryFn: api.pressure,
  staleTime: 60_000,
})
export const useToolSequences = hookFor({
  queryKey: 'toolSequences',
  queryFn: api.toolSequences,
  staleTime: 60_000,
})
export const useCacheRegression = hookFor({
  queryKey: 'cacheRegression',
  queryFn: api.cacheRegression,
  staleTime: 60_000,
})
export const useCostByOutcome = hookFor({
  queryKey: 'costByOutcome',
  queryFn: api.costByOutcome,
  staleTime: 60_000,
})
export const useDecisionLatency = hookFor({
  queryKey: 'decisionLatency',
  queryFn: api.decisionLatency,
  staleTime: 60_000,
})
export const useCompactionCliff = hookFor({
  queryKey: 'compactionCliff',
  queryFn: api.compactionCliff,
  staleTime: 60_000,
})
export const useEditMisses = hookFor({
  queryKey: 'editMisses',
  queryFn: api.editMisses,
  staleTime: 60_000,
})

export const useTokensTimeline = hookFor({
  queryKey: 'tokensTimeline',
  queryFn: api.tokensTimeline,
  staleTime: 60_000,
})
export const useTokensSummary = hookFor({
  queryKey: 'tokensSummary',
  queryFn: api.tokensSummary,
  staleTime: 60_000,
})

/**
 * Wraps the factory so callers can omit `opts` while preserving the legacy
 * queryKey shape `['tokensSessions', q, opts]` when `opts` is undefined.
 */
const tokensSessionsQuery = hookFor<
  [
    TokensQuery,
    { limit?: number; offset?: number; sort?: TokensSort } | undefined,
  ],
  Awaited<ReturnType<typeof api.tokensSessions>>
>({
  queryKey: 'tokensSessions',
  queryFn: (
    query: TokensQuery,
    opts: { limit?: number; offset?: number; sort?: TokensSort } | undefined,
  ) => api.tokensSessions(query, opts),
  staleTime: 60_000,
})
/**
 * Paginated session list filtered to a token-usage range + sort/limit/offset.
 * Thin wrapper around the cached `tokensSessionsQuery` factory so callers
 * can omit the `opts` bag while keeping the cache key stable.
 */
export const useTokensSessions = (
  query: TokensQuery,
  opts?: { limit?: number; offset?: number; sort?: TokensSort },
): ReturnType<typeof tokensSessionsQuery> => tokensSessionsQuery(query, opts)

export const useTokensCacheLeverage = hookFor({
  queryKey: 'tokensCacheLeverage',
  queryFn: api.tokensCacheLeverage,
  staleTime: 60_000,
})
export const useTokensByModel = hookFor({
  queryKey: 'tokensByModel',
  queryFn: api.tokensByModel,
  staleTime: 60_000,
})
export const useTokensByTool = hookFor({
  queryKey: 'tokensByTool',
  queryFn: api.tokensByTool,
  staleTime: 60_000,
})
export const useTokensByProject = hookFor({
  queryKey: 'tokensByProject',
  queryFn: api.tokensByProject,
  staleTime: 60_000,
})
export const useTokensPromptDistribution = hookFor({
  queryKey: 'tokensPromptDistribution',
  queryFn: api.tokensPromptDistribution,
  staleTime: 60_000,
})

/**
 * Factory-built backing hook for {@link useSessions}; held in an internal const
 * because the exported wrapper makes the params argument optional. Carries the
 * shared `'sessions'` query key and 30s stale window.
 */
const sessionsQuery = hookFor<
  [Record<string, string> | undefined],
  Awaited<ReturnType<typeof api.sessions>>
>({
  queryKey: 'sessions',
  queryFn: (params: Record<string, string> | undefined) => api.sessions(params),
  staleTime: 30_000,
})
/** Paginated session list for `/sessions` index page. Params are forwarded to the server as a query string. */
export const useSessions = (
  params?: Record<string, string>,
): ReturnType<typeof sessionsQuery> => sessionsQuery(params)

/**
 * Factory-built backing hook for {@link useMcp}; held in an internal const so
 * the exported wrapper can default the range to `'7d'`. Carries the `'mcp'`
 * query key and 60s stale window.
 */
const mcpQuery = hookFor<[string], Awaited<ReturnType<typeof api.mcp>>>({
  queryKey: 'mcp',
  queryFn: (range: string) => api.mcp(range),
  staleTime: 60_000,
})
/** MCP-server aggregate stats for the given range (defaults to `'7d'`). Drives the MCP panel's server list. */
export const useMcp = (range = '7d'): ReturnType<typeof mcpQuery> =>
  mcpQuery(range)

/**
 * Hand-written: passes `enabled` to useQuery, which the hookFor factory does
 * not support. Inlining keeps the gate behavior obvious at the call site.
 */
export const useMcpTools = (opts: {
  server: string
  range?: string
  enabled?: boolean
}): UseQueryResult<Awaited<ReturnType<typeof api.mcpTools>>, Error> => {
  const { server, range = '7d', enabled = true } = opts
  return useQuery({
    queryKey: ['mcpTools', server, range],
    queryFn: () => api.mcpTools(server, range),
    enabled,
    staleTime: 60_000,
  })
}

/**
 * Factory-built backing hook for {@link useSkills}; held in an internal const
 * because the exported wrapper makes the params argument optional. Carries the
 * `'skills'` query key and 60s stale window.
 */
const skillsQuery = hookFor<
  [Record<string, string> | undefined],
  Awaited<ReturnType<typeof api.skills>>
>({
  queryKey: 'skills',
  queryFn: (params: Record<string, string> | undefined) => api.skills(params),
  staleTime: 60_000,
})
/** Claude Code skills list — filtered server-side by `environment`/`user_invocable` when present in `params`. */
export const useSkills = (
  params?: Record<string, string>,
): ReturnType<typeof skillsQuery> => skillsQuery(params)

/**
 * Factory-built backing hook for {@link useTriageSessions}; held in an internal
 * const because the exported wrapper makes the params argument optional. Carries
 * the `'triageSessions'` query key and a deliberately short 30s stale window
 * (each fetch cold-reads JSONLs server-side, so it revalidates sparingly).
 */
const triageQuery = hookFor<
  [Record<string, string> | undefined],
  Awaited<ReturnType<typeof api.triageSessions>>
>({
  queryKey: 'triageSessions',
  queryFn: (params: Record<string, string> | undefined) =>
    api.triageSessions(params),
  // Each call cold-reads up to {limit} JSONLs server-side; revalidate sparingly.
  staleTime: 30_000,
})
/** Sessions ordered for the triage page. Cold-reads JSONLs server-side per session — stale time intentionally short so user actions reflect quickly. */
export const useTriageSessions = (
  params?: Record<string, string>,
): ReturnType<typeof triageQuery> => triageQuery(params)

/**
 * Per-session list of signal fires with attached labels. Drives the
 * `SignalEvidence` panel on `/sessions/$id`. Refetches on label mutations
 * so the judgment buttons reflect the saved state without manual reloads.
 */
export const useSessionSignals = (
  sessionId: string,
): UseQueryResult<Awaited<ReturnType<typeof api.sessionSignals>>, Error> =>
  useQuery({
    queryKey: ['sessionSignals', sessionId],
    queryFn: () => api.sessionSignals(sessionId),
    enabled: sessionId.length > 0,
    staleTime: 10_000,
  })

/**
 * Set or replace the ground-truth judgment for a single signal fire.
 * Keyed by `(session_id, signal_kind, anchor_uuid)` — the same composite
 * key the server uses. Invalidates the session's signal list so the
 * judgment button reflects the new state immediately.
 */
type JudgeSignalVars = {
  sessionId: string
  signal_kind: string
  anchor_uuid: string
  judgment: SignalLabelJudgment
}
/**
 * Mutation that sets/replaces the ground-truth judgment for a single
 * signal fire (composite key: `(session_id, signal_kind, anchor_uuid)`).
 * On success invalidates the session's signal-list cache so the
 * judgment button reflects the new state without a manual refetch.
 */
export const useJudgeSignalFire = (): UseMutationResult<
  Awaited<ReturnType<typeof api.judgeSignalFire>>,
  Error,
  JudgeSignalVars
> => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (opts: JudgeSignalVars) =>
      api.judgeSignalFire(opts.sessionId, {
        signal_kind: opts.signal_kind,
        anchor_uuid: opts.anchor_uuid,
        judgment: opts.judgment,
      }),
    onSuccess: (
      _data: Awaited<ReturnType<typeof api.judgeSignalFire>>,
      variables: JudgeSignalVars,
    ) => {
      qc.invalidateQueries({
        queryKey: ['sessionSignals', variables.sessionId],
      })
    },
  })
}

/**
 * Clear the ground-truth judgment for a single signal fire. Idempotent
 * server-side (DELETE on an absent key is a no-op). Mirrors
 * {@link useJudgeSignalFire}.
 */
type UnjudgeSignalVars = {
  sessionId: string
  signal_kind: string
  anchor_uuid: string
}
/**
 * Mirror of {@link useJudgeSignalFire} for the clear path — removes the
 * ground-truth judgment for a single signal fire. Idempotent server-side
 * (DELETE on an absent key is a no-op).
 */
export const useUnjudgeSignalFire = (): UseMutationResult<
  Awaited<ReturnType<typeof api.unjudgeSignalFire>>,
  Error,
  UnjudgeSignalVars
> => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (opts: UnjudgeSignalVars) =>
      api.unjudgeSignalFire(opts.sessionId, {
        signal_kind: opts.signal_kind,
        anchor_uuid: opts.anchor_uuid,
      }),
    onSuccess: (
      _data: Awaited<ReturnType<typeof api.unjudgeSignalFire>>,
      variables: UnjudgeSignalVars,
    ) => {
      qc.invalidateQueries({
        queryKey: ['sessionSignals', variables.sessionId],
      })
    },
  })
}

/**
 * Factory-built backing hook for {@link useTasks}; held in an internal const
 * because the exported wrapper makes the params argument optional. Carries the
 * `'tasks'` query key and a 5s refetch interval so the Tasks page reflects
 * spawn / completion without manual refresh.
 */
const tasksQuery = hookFor<
  [Record<string, string> | undefined],
  Awaited<ReturnType<typeof api.tasks>>
>({
  queryKey: 'tasks',
  queryFn: (params: Record<string, string> | undefined) => api.tasks(params),
  refetchInterval: 'live',
})
/** Mission-control task list with optional query-string filters. Polls every 5s so the Tasks page reflects spawn / completion without manual refresh. */
export const useTasks = (
  params?: Record<string, string>,
): ReturnType<typeof tasksQuery> => tasksQuery(params)

/**
 * Hand-written: gates the query with `enabled: !!id` so it does not fire
 * during route transitions before an id is bound.
 */
export const useTask = (
  id: string,
): UseQueryResult<Awaited<ReturnType<typeof api.task>>, Error> => {
  const intervals = useRefreshIntervals()
  return useQuery({
    queryKey: ['task', id],
    queryFn: () => api.task(id),
    refetchInterval: intervals.live,
    enabled: Boolean(id),
  })
}
export const useSchedules = hookFor({
  queryKey: 'schedules',
  queryFn: api.schedules,
  staleTime: 30_000,
})
/**
 * Internal `hookFor` instance backing {@link useDecisions}. Parameterised on
 * an optional `status` filter, so it can't use the bare `hookFor({...})`
 * export shape — the exported wrapper below adapts it to `(status?) => …`.
 */
const decisionsQuery = hookFor<
  [string | undefined],
  Awaited<ReturnType<typeof api.decisions>>
>({
  queryKey: 'decisions',
  queryFn: (status: string | undefined) => api.decisions(status),
  refetchInterval: 'lists',
})
/** Human-in-the-loop decisions list, optionally filtered by status. Polls every 10s so newly-raised decisions appear without manual refresh. */
export const useDecisions = (
  status?: string,
): ReturnType<typeof decisionsQuery> => decisionsQuery(status)

/**
 * Internal `hookFor` instance backing {@link useInbox}. Split out from the
 * exported hook because this query takes a parameter (`unreadOnly`) and the
 * generic args make `hookFor` produce a callable that forwards it — the
 * exported wrapper below gives callers the plain `(unreadOnly?) => …` shape.
 */
const inboxQuery = hookFor<
  [boolean | undefined],
  Awaited<ReturnType<typeof api.inbox>>
>({
  queryKey: 'inbox',
  queryFn: (unreadOnly: boolean | undefined) => api.inbox(unreadOnly),
  refetchInterval: 'lists',
})
/** Inbox-messages list, optionally filtered to unread. Polls every 10s. */
export const useInbox = (unreadOnly?: boolean): ReturnType<typeof inboxQuery> =>
  inboxQuery(unreadOnly)

export const useEmergencyStatus = hookFor({
  queryKey: 'emergencyStatus',
  queryFn: api.emergencyStopStatus,
  refetchInterval: 'live',
})

export const useCcSettings = hookFor({
  queryKey: 'ccSettings',
  queryFn: api.ccSettings,
  staleTime: 0,
})
export const useAccounts = hookFor({
  queryKey: 'accounts',
  queryFn: api.accounts,
  refetchInterval: 'dashboards',
  staleTime: 0,
})

export const useAccountsVersion = hookFor({
  queryKey: 'accountsVersion',
  queryFn: api.accountsVersion,
  refetchInterval: 'realtime',
})

export const useTerminalConfig = hookFor({
  queryKey: 'terminalConfig',
  queryFn: api.terminalConfig,
  staleTime: 60_000,
})
export const useTerminalAuthMode = hookFor({
  queryKey: 'terminalAuthMode',
  queryFn: api.terminalAuthMode,
  staleTime: 60_000,
})
export const useTerminalProjectsList = hookFor({
  queryKey: 'terminalProjectsList',
  queryFn: api.terminalProjectsList,
  staleTime: 60_000,
})
export const useLoggingConfig = hookFor({
  queryKey: 'loggingConfig',
  queryFn: api.loggingConfig,
  staleTime: 60_000,
})

/**
 * Operational config (issue #339) — refresh-interval buckets, server task
 * cadences, and the Anthropic rate cap. Hand-written as a plain `useQuery`
 * rather than via `hookFor` for two reasons: (1) `hookFor` now reads the
 * refresh-interval context that THIS query feeds (via
 * {@link RefreshIntervalsProvider}), so routing it through the factory would be
 * circular; (2) it doesn't poll — changes land through the `['opsConfig']`
 * invalidation a config save triggers, not a refetch interval.
 */
export const useOpsConfig = (): UseQueryResult<
  Awaited<ReturnType<typeof api.opsConfig>>,
  Error
> =>
  useQuery({
    queryKey: ['opsConfig'],
    queryFn: api.opsConfig,
    staleTime: 60_000,
  })
export const useCurrentIdentity = hookFor({
  queryKey: 'currentIdentity',
  queryFn: api.currentIdentity,
  staleTime: 60_000,
})
export const useUsageLimits = hookFor({
  queryKey: 'usageLimits',
  queryFn: api.usageLimits,
  staleTime: 300_000,
  refetchInterval: 'usage',
})

/**
 * Per-account usage time series for the UsageHistoryCard (issue #306,
 * Phase 4). The chart only re-fetches every 5 minutes because the underlying
 * snapshots accrue at that cadence from the server capture loop.
 */
export const useUsageHistory = hookFor({
  queryKey: 'usageHistory',
  queryFn: api.usageHistory,
  staleTime: 60_000,
  refetchInterval: 'usage',
})

/**
 * Account-switch timeline for a `[from, to]` window. Used by the session-
 * detail credential-timeline strip; staleTime is generous because switches
 * happen rarely once a session is in flight.
 */
export const useAccountTimeline = hookFor({
  queryKey: 'accountTimeline',
  queryFn: api.accountTimeline,
  staleTime: 60_000,
})

export const useProjects = hookFor({
  queryKey: 'projects',
  queryFn: api.projects,
  staleTime: 30_000,
})
export const useProjectDetail = hookFor({
  queryKey: 'projectDetail',
  queryFn: api.projectDetail,
  staleTime: 30_000,
})
export const useProjectTimeline = hookFor({
  queryKey: 'projectTimeline',
  queryFn: api.projectTimeline,
  staleTime: 60_000,
})
export const useProjectTools = hookFor({
  queryKey: 'projectTools',
  queryFn: api.projectTools,
  staleTime: 60_000,
})
export const useProjectModels = hookFor({
  queryKey: 'projectModels',
  queryFn: api.projectModels,
  staleTime: 60_000,
})
export const useProjectCache = hookFor({
  queryKey: 'projectCache',
  queryFn: api.projectCache,
  staleTime: 60_000,
})
export const useProjectSessions = hookFor({
  queryKey: 'projectSessions',
  queryFn: api.projectSessions,
  staleTime: 30_000,
})
export const useProjectTokenTrend = hookFor({
  queryKey: 'projectTokenTrend',
  queryFn: api.projectTokenTrend,
  staleTime: 60_000,
})
export const useProjectToolErrors = hookFor({
  queryKey: 'projectToolErrors',
  queryFn: api.projectToolErrors,
  staleTime: 60_000,
})
export const useProjectSubagents = hookFor({
  queryKey: 'projectSubagents',
  queryFn: api.projectSubagents,
  staleTime: 60_000,
})
export const useProjectMemory = hookFor({
  queryKey: 'projectMemory',
  queryFn: api.projectMemoryList,
  staleTime: 30_000,
})
export const useProjectMemoryAudit = hookFor({
  queryKey: 'projectMemoryAudit',
  queryFn: api.projectMemoryAudit,
  staleTime: 30_000,
})

/**
 * ── Sessions: rename + tags (issue #113 Phase 2) ─────────────────────────
 *
 * The mutations all invalidate the relevant query keys so list rows, the
 * detail page, and the sidebar's tag list refresh together. Tag-attachment
 * mutations also invalidate `sessions` because the per-row `tags` array is
 * derived server-side.
 */

export const useTags = hookFor({
  queryKey: 'tags',
  queryFn: api.tags,
  staleTime: 30_000,
})

/** Argument shape for the rename mutation. `userTitle` is nullable so passing `null` clears the override and falls back to the derived session title. */
type RenameSessionVars = { sessionId: string; userTitle: string | null }

/**
 * Renames a session via `PATCH /sessions/:id/title`. Invalidates the
 * per-session `session` key so the detail page picks up the new
 * `user_title`, plus the `sessions` and `liveSessions` list keys because the
 * resolved title (`user_title ?? title`) is rendered in every list row.
 */
export function useRenameSession(): UseMutationResult<
  Awaited<ReturnType<typeof api.renameSession>>,
  Error,
  RenameSessionVars
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (args: RenameSessionVars) =>
      api.renameSession(args.sessionId, args.userTitle),
    onSuccess: (
      _data: Awaited<ReturnType<typeof api.renameSession>>,
      { sessionId }: RenameSessionVars,
    ) => {
      qc.invalidateQueries({ queryKey: ['session', sessionId] })
      qc.invalidateQueries({ queryKey: ['sessions'] })
      qc.invalidateQueries({ queryKey: ['liveSessions'] })
    },
  })
}

/** Argument shape for the attach/detach-tag mutations — the session and the tag to associate. Named so both mutations share one contract. */
type SessionTagVars = { sessionId: string; tagId: string }

/**
 * Attaches a tag to a session. Invalidates the per-session `session` key and
 * both list keys (`sessions`, `liveSessions`) because each row carries its own
 * server-derived `tags` array — a list refetch is the only way the new chip
 * appears without a full reload.
 */
export function useAttachTag(): UseMutationResult<
  Awaited<ReturnType<typeof api.attachTag>>,
  Error,
  SessionTagVars
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (args: SessionTagVars) =>
      api.attachTag(args.sessionId, args.tagId),
    onSuccess: (
      _data: Awaited<ReturnType<typeof api.attachTag>>,
      { sessionId }: SessionTagVars,
    ) => {
      qc.invalidateQueries({ queryKey: ['session', sessionId] })
      qc.invalidateQueries({ queryKey: ['sessions'] })
      qc.invalidateQueries({ queryKey: ['liveSessions'] })
    },
  })
}

/**
 * Detaches a tag from a session. Mirror of {@link useAttachTag} — invalidates
 * the per-session key and both list keys so the removed chip disappears from
 * the detail page and every list row's `tags` array.
 */
export function useDetachTag(): UseMutationResult<
  Awaited<ReturnType<typeof api.detachTag>>,
  Error,
  SessionTagVars
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (args: SessionTagVars) =>
      api.detachTag(args.sessionId, args.tagId),
    onSuccess: (
      _data: Awaited<ReturnType<typeof api.detachTag>>,
      { sessionId }: SessionTagVars,
    ) => {
      qc.invalidateQueries({ queryKey: ['session', sessionId] })
      qc.invalidateQueries({ queryKey: ['sessions'] })
      qc.invalidateQueries({ queryKey: ['liveSessions'] })
    },
  })
}

/**
 * Creates a tag via `POST /tags` (idempotent — a duplicate slug returns the
 * existing tag). Only invalidates `tags`: a brand-new tag is attached to no
 * sessions, so the session list keys cannot have changed.
 */
export function useCreateTag(): UseMutationResult<
  Awaited<ReturnType<typeof api.createTag>>,
  Error,
  string
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (name: string) => api.createTag(name),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tags'] })
    },
  })
}

/**
 * Renames a tag via `PATCH /tags/:id`. Invalidates `tags` for the tag list and
 * sidebar, plus `sessions` and `liveSessions` because the renamed tag's `name`
 * is denormalised into every session row's `tags` array.
 */
export function usePatchTag(): UseMutationResult<
  Awaited<ReturnType<typeof api.patchTag>>,
  Error,
  { id: string; name: string }
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (args: { id: string; name: string }) =>
      api.patchTag(args.id, args.name),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tags'] })
      qc.invalidateQueries({ queryKey: ['sessions'] })
      qc.invalidateQueries({ queryKey: ['liveSessions'] })
    },
  })
}

/**
 * Deletes a tag via `DELETE /tags/:id`. The server cascades the delete to
 * every `ops_session_tags` bridge row, so this invalidates `sessions` and
 * `liveSessions` alongside `tags` to drop the now-removed chip from every row.
 */
export function useDeleteTag(): UseMutationResult<
  Awaited<ReturnType<typeof api.deleteTag>>,
  Error,
  string
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api.deleteTag(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tags'] })
      qc.invalidateQueries({ queryKey: ['sessions'] })
      qc.invalidateQueries({ queryKey: ['liveSessions'] })
    },
  })
}

// ── Accounts mutations ─────────────────────────────────────────────────────

/**
 * Shared cache-invalidation for the account mutations below. Every account
 * write (switch / patch / add / remove) affects the same two query keys, so
 * the invalidation set lives in one place rather than being re-listed in each
 * mutation's `onSuccess` — change the set here and all the mutations follow.
 */
function invalidateAccounts(qc: ReturnType<typeof useQueryClient>): void {
  qc.invalidateQueries({ queryKey: ['accounts'] })
  qc.invalidateQueries({ queryKey: ['currentIdentity'] })
}

/** Switches the active Claude account. Invalidates the accounts list. */
export function useSwitchAccount(): UseMutationResult<
  Awaited<ReturnType<typeof api.switchAccount>>,
  Error,
  string
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api.switchAccount(id),
    onSuccess: () => invalidateAccounts(qc),
  })
}

/** Saves account metadata changes. Invalidates the accounts list. */
export function usePatchAccount(): UseMutationResult<
  Awaited<ReturnType<typeof api.patchAccount>>,
  Error,
  { id: string; identifier: string; username: string; description: string }
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (args: {
      id: string
      identifier: string
      username: string
      description: string
    }) => {
      const { id, ...fields } = args
      return api.patchAccount(id, fields)
    },
    onSuccess: () => invalidateAccounts(qc),
  })
}

/** Deletes an account. Invalidates the accounts list. */
export function useDeleteAccount(): UseMutationResult<
  Awaited<ReturnType<typeof api.deleteAccount>>,
  Error,
  string
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api.deleteAccount(id),
    onSuccess: () => invalidateAccounts(qc),
  })
}

/** Imports a new account from raw credentials JSON. Invalidates the accounts list. */
export function useImportAccount(): UseMutationResult<
  Awaited<ReturnType<typeof api.importAccount>>,
  Error,
  ImportAccountBody
> {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: ImportAccountBody) => api.importAccount(body),
    onSuccess: () => invalidateAccounts(qc),
  })
}

// ── Session detail hooks ────────────────────────────────────────────────
//
// Centralised here per `react-patterns.md` "Data Fetching" rule and
// enforced by `.biome-plugins/use-query-centralization.grit`. Each
// hook owns its queryKey shape + staleTime + refetch cadence so the
// dashboard's cache-key namespace is consistent and refetch policy is
// auditable from one file.

/**
 * Default event-window size for {@link useSessionConversation} and
 * {@link useSubagentConversation}. The limit is part of the queryKey
 * (`sessionConversationQueryKey`), so any drift between callers would
 * produce a different cache entry — silently breaking the shared-cache
 * property that lets the events route's SSE handler hydrate the overview
 * page on navigation. Imported by both `/sessions/$id` and
 * `/sessions/$id_/events` so the constant is structural, not duplicated.
 */
export const SESSION_CONVERSATION_LIMIT = 5000

/**
 * Stable queryKey for {@link useSessionConversation}. Exported so the
 * events route can address the same cache entry from its EventSource
 * stream handler (`queryClient.setQueryData(sessionConversationQueryKey(id, limit), …)`)
 * without re-declaring the key shape and risking drift.
 */
export const sessionConversationQueryKey = (
  id: string,
  limit: number,
): ReadonlyArray<string | number> => ['session-conversation', id, limit]

/**
 * Fetches the full event stream for a single session. The `limit`
 * argument is part of the queryKey, so two callers passing different
 * limits get two distinct cache entries — pass
 * {@link SESSION_CONVERSATION_LIMIT} unless you have a reason to diverge.
 * Companion key-builder: {@link sessionConversationQueryKey}.
 */
export const useSessionConversation = (
  id: string,
  limit: number,
): UseQueryResult<Awaited<ReturnType<typeof api.sessionConversation>>, Error> =>
  useQuery({
    queryKey: sessionConversationQueryKey(id, limit),
    queryFn: () => api.sessionConversation(id, { limit }),
    staleTime: 30_000,
  })

/**
 * What {@link useSessionCardData} hands back: the conversation query (whose
 * lifecycle the card's {@link MagpieQueryCard} drives) plus the parsed session
 * metadata (or `undefined` while the detail envelope is loading or fails to
 * parse). Each card then reads the one session field it needs (model id, git
 * branch, timestamps, cost) off `session`.
 */
export interface SessionCardData {
  conversationQuery: ReturnType<typeof useSessionConversation>
  session: Session | undefined
}

/**
 * Composes the two queries every session-detail card was wiring up by hand:
 * the conversation event stream (at {@link SESSION_CONVERSATION_LIMIT}) and the
 * session detail envelope, the latter validated through
 * {@link SessionDetailResponseSchema} so the returned `session` is the typed
 * {@link Session} (or `undefined` when the envelope is absent or invalid).
 *
 * ContextWindowCard, GitStatsCard, SessionVerticalTimeline, and
 * TokenBreakdownCard each inlined a byte-for-byte copy of this fetch-and-parse
 * preamble — same limit, same `safeParse`, differing only in which session
 * field they then plucked. That preamble is shared knowledge: if the limit, the
 * schema, or the parse handling changes, it must change for every session card
 * at once, so it lives here in one hook.
 *
 * @param sessionId - The session whose conversation + detail to fetch
 * @returns The conversation query and the parsed session metadata
 */
export const useSessionCardData = (sessionId: string): SessionCardData => {
  const conversationQuery = useSessionConversation(
    sessionId,
    SESSION_CONVERSATION_LIMIT,
  )
  const { data: detailEnvelope } = useSessionDetails(sessionId)
  const detailParsed = SessionDetailResponseSchema.safeParse(detailEnvelope)
  const session = detailParsed.success ? detailParsed.data.session : undefined
  return { conversationQuery, session }
}

export const useSessionSubagents = hookFor({
  queryKey: 'session-subagents',
  queryFn: api.sessionSubagents,
  staleTime: 60_000,
})

/**
 * Options bag for {@link useSubagentConversation}. Three fields → options
 * object per `options-objects.md` (3+ params). `limit` is part of the
 * queryKey, so all three fields participate in cache identity.
 */
export interface UseSubagentConversationOpts {
  parentSessionId: string
  agentId: string
  limit: number
}

/**
 * Fetches a sub-agent's conversation under a parent session. The `limit`
 * argument is part of the queryKey — pass
 * {@link SESSION_CONVERSATION_LIMIT} to share the cache with peers
 * unless you intentionally want a separate slice.
 */
export const useSubagentConversation = (
  opts: UseSubagentConversationOpts,
): UseQueryResult<
  Awaited<ReturnType<typeof api.subagentConversation>>,
  Error
> => {
  const { parentSessionId, agentId, limit } = opts
  return useQuery({
    queryKey: ['subagent-conversation', parentSessionId, agentId, limit],
    queryFn: () =>
      api.subagentConversation(parentSessionId, agentId, { limit }),
    staleTime: 30_000,
  })
}

/**
 * Session-timeline query for read-only sites (vertical-timeline card,
 * skills card, diagnostics card). 60s staleTime; no refetch interval.
 * The actively-monitored chart uses {@link useSessionTimelineLive}
 * instead, which polls every 30s.
 */
export const useSessionTimeline = hookFor({
  queryKey: 'session-timeline',
  queryFn: api.sessionTimeline,
  staleTime: 60_000,
})

/**
 * Session-timeline query for the active SessionTimelineChart. 30s
 * staleTime + 30s refetchInterval so the chart picks up new tool calls
 * as the session runs. Read-only sites that don't need the polling
 * cadence use {@link useSessionTimeline}.
 *
 * Uses a `'live'` discriminator in the queryKey so the cache entry is
 * separate from {@link useSessionTimeline}'s. Sharing the key would let
 * the more aggressive refetch policy win whenever both hooks are
 * mounted (the staleTime split becomes a dead letter under shared keys
 * — TanStack Query treats them as one entry). Keeping the keys
 * distinct preserves each hook's intended cadence at the cost of one
 * extra network fetch when both are mounted on the same page; that
 * tradeoff is correct because the live chart should poll regardless of
 * what a read-only card last fetched.
 */
export const useSessionTimelineLive = (
  sessionId: string,
): UseQueryResult<Awaited<ReturnType<typeof api.sessionTimeline>>, Error> => {
  const intervals = useRefreshIntervals()
  return useQuery({
    queryKey: ['session-timeline', sessionId, 'live'],
    queryFn: () => api.sessionTimeline(sessionId),
    staleTime: 30_000,
    refetchInterval: intervals.dashboards,
  })
}

// ── Field Notes hooks ───────────────────────────────────────────────────

export const useFieldNotesEntries = hookFor({
  queryKey: 'field-notes-entries',
  queryFn: api.fieldNotesEntries,
  staleTime: 30_000,
})

/**
 * Field-notes-entry fetch gated by a non-null date param — the field-notes
 * route auto-selects the most recent entry on mount, so `effectiveDate` is
 * `null` until that selection resolves. `enabled` keeps the query
 * idle in that gap rather than firing with an empty id.
 */
export const useFieldNotesEntry = (
  date: string | null,
): UseQueryResult<Awaited<ReturnType<typeof api.fieldNotesEntry>>, Error> =>
  useQuery({
    queryKey: ['field-notes-entry', date],
    queryFn: () => api.fieldNotesEntry(date as string),
    staleTime: 30_000,
    enabled: date !== null,
  })

// --- User-created dashboard pages (#338 Slice 3+4) ---

/** Page metadata for the sidebar "Pages" nav section and the pages index. */
export const useDashboardPages = hookFor({
  queryKey: 'dashboardPages',
  queryFn: api.dashboardPages,
})

/**
 * One page with its parsed manifest, keyed `['dashboardPage', pageId]`. The
 * dynamic `/pages/$pageId` route seeds a LOCAL working copy from this once (see
 * the route) — it does not bind the grid straight to this query, so a refetch
 * can't clobber an in-flight edit.
 */
export const useDashboardPage = hookFor({
  queryKey: 'dashboardPage',
  queryFn: api.dashboardPage,
})

/**
 * Create a blank page. Invalidates the page list so the new page appears in the
 * nav/index; the caller navigates to the returned page's id.
 */
export const useCreateDashboardPage = (): UseMutationResult<
  Awaited<ReturnType<typeof api.createDashboardPage>>,
  Error,
  { name?: string; templateId?: string }
> => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (variables: { name?: string; templateId?: string }) =>
      api.createDashboardPage(variables),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['dashboardPages'] })
    },
  })
}

/** Variables for {@link usePatchPageManifest}. */
type PatchPageManifestVars = {
  pageId: string
  manifest: readonly PageManifestEntry[]
}

/**
 * Persist a page's layout. On success it writes the server's canonical page
 * straight into the `['dashboardPage', pageId]` cache via `setQueryData` and
 * deliberately does NOT invalidate that key — an invalidate would refetch and
 * reset the grid mid-edit. The page list is untouched (layout doesn't change
 * name/position).
 */
export const usePatchPageManifest = (): UseMutationResult<
  Awaited<ReturnType<typeof api.updateDashboardPageManifest>>,
  Error,
  PatchPageManifestVars
> => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (variables: PatchPageManifestVars) =>
      api.updateDashboardPageManifest(variables),
    onSuccess: (
      data: Awaited<ReturnType<typeof api.updateDashboardPageManifest>>,
      variables: PatchPageManifestVars,
    ) => {
      qc.setQueryData(['dashboardPage', variables.pageId], data)
    },
  })
}

/** Variables for {@link useUpdateDashboardPage}. */
type UpdateDashboardPageVars = {
  pageId: string
  name?: string
  icon?: string | null
  position?: number
}

/**
 * Update a page's metadata (rename / reposition / icon). Updates the page cache
 * AND invalidates the list, since name/position drive the nav and index order.
 */
export const useUpdateDashboardPage = (): UseMutationResult<
  Awaited<ReturnType<typeof api.updateDashboardPage>>,
  Error,
  UpdateDashboardPageVars
> => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (variables: UpdateDashboardPageVars) =>
      api.updateDashboardPage(variables),
    onSuccess: (
      data: Awaited<ReturnType<typeof api.updateDashboardPage>>,
      variables: UpdateDashboardPageVars,
    ) => {
      qc.setQueryData(['dashboardPage', variables.pageId], data)
      qc.invalidateQueries({ queryKey: ['dashboardPages'] })
    },
  })
}

/** Delete a page; invalidates the list so it leaves the nav/index. */
export const useDeleteDashboardPage = (): UseMutationResult<
  Awaited<ReturnType<typeof api.deleteDashboardPage>>,
  Error,
  string
> => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (pageId: string) => api.deleteDashboardPage(pageId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['dashboardPages'] })
    },
  })
}

// --- Layout templates (#338 Slice 5) ---

/** Built-in presets + user-saved templates, for the new-page-from-template picker. */
export const usePageTemplates = hookFor({
  queryKey: 'pageTemplates',
  queryFn: api.pageTemplates,
})

/** Variables for {@link useCreatePageTemplate} — a page's current layout. */
type CreatePageTemplateVars = {
  name: string
  description?: string | null
  manifest: readonly PageManifestEntry[]
  page_defaults: PageDefaults
}

/** Save a page's layout as a new user template; refreshes the template list. */
export const useCreatePageTemplate = (): UseMutationResult<
  Awaited<ReturnType<typeof api.createPageTemplate>>,
  Error,
  CreatePageTemplateVars
> => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (variables: CreatePageTemplateVars) =>
      api.createPageTemplate(variables),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['pageTemplates'] })
    },
  })
}

/** Delete a user template (built-ins are server-protected); refreshes the list. */
export const useDeletePageTemplate = (): UseMutationResult<
  Awaited<ReturnType<typeof api.deletePageTemplate>>,
  Error,
  string
> => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (templateId: string) => api.deletePageTemplate(templateId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['pageTemplates'] })
    },
  })
}
