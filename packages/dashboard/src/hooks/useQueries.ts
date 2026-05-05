import { useQuery } from '@tanstack/react-query'
import { hookFor } from './use-query-factory'
import { api, type TokensQuery, type TokensSort } from '@/lib/api'

export const useHealth = hookFor({
  queryKey: 'health',
  queryFn: api.health,
  refetchInterval: 30_000,
})
export const useSystemHealth = hookFor({
  queryKey: 'systemHealth',
  queryFn: api.systemHealth,
  refetchInterval: 30_000,
})
export const useSummary = hookFor({
  queryKey: 'summary',
  queryFn: api.summary,
  refetchInterval: 30_000,
})
export const useAttention = hookFor({
  queryKey: 'attention',
  queryFn: api.attention,
  refetchInterval: 10_000,
})
export const useLiveSessions = hookFor({
  queryKey: 'liveSessions',
  queryFn: api.liveSessions,
  refetchInterval: 5_000,
})
export const useSessionDetails = hookFor({
  queryKey: 'session',
  queryFn: api.sessionDetails,
})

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
export const useMcpUsage = hookFor({
  queryKey: 'mcpUsage',
  queryFn: api.mcpUsage,
  staleTime: 60_000,
})
export const useModelStats = hookFor({
  queryKey: 'modelStats',
  queryFn: api.modelStats,
  staleTime: 60_000,
})
export const useApiErrorsByCode = hookFor({
  queryKey: 'apiErrorsByCode',
  queryFn: api.apiErrorsByCode,
  staleTime: 60_000,
})
export const useEventDistribution = hookFor({
  queryKey: 'eventDistribution',
  queryFn: api.eventDistribution,
  staleTime: 60_000,
})
export const useSkillHealth = hookFor({
  queryKey: 'skillHealth',
  queryFn: api.skillHealth,
  staleTime: 60_000,
})
export const useModelMix = hookFor({
  queryKey: 'modelMix',
  queryFn: api.modelMix,
  staleTime: 60_000,
})
export const useDecisionVolume = hookFor({
  queryKey: 'decisionVolume',
  queryFn: api.decisionVolume,
  staleTime: 60_000,
})
export const useToolSizeLatency = hookFor({
  queryKey: 'toolSizeLatency',
  queryFn: api.toolSizeLatency,
  staleTime: 60_000,
})
export const usePromptCost = hookFor({
  queryKey: 'promptCost',
  queryFn: api.promptCost,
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

// Wraps the factory so callers can omit `opts` while preserving the legacy
// queryKey shape `['tokensSessions', q, opts]` when `opts` is undefined.
const tokensSessionsQuery = hookFor<
  [
    TokensQuery,
    { limit?: number; offset?: number; sort?: TokensSort } | undefined,
  ],
  Awaited<ReturnType<typeof api.tokensSessions>>
>({
  queryKey: 'tokensSessions',
  queryFn: (q, opts) => api.tokensSessions(q, opts),
  staleTime: 60_000,
})
export const useTokensSessions = (
  q: TokensQuery,
  opts?: { limit?: number; offset?: number; sort?: TokensSort },
) => tokensSessionsQuery(q, opts)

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
export const useTokensTreemap = hookFor({
  queryKey: 'tokensTreemap',
  queryFn: api.tokensTreemap,
  staleTime: 60_000,
})

const sessionsQuery = hookFor<
  [Record<string, string> | undefined],
  Awaited<ReturnType<typeof api.sessions>>
>({
  queryKey: 'sessions',
  queryFn: (params) => api.sessions(params),
  staleTime: 30_000,
})
export const useSessions = (params?: Record<string, string>) =>
  sessionsQuery(params)

const mcpQuery = hookFor<[string], Awaited<ReturnType<typeof api.mcp>>>({
  queryKey: 'mcp',
  queryFn: (range) => api.mcp(range),
  staleTime: 60_000,
})
export const useMcp = (range = '7d') => mcpQuery(range)

// Hand-written: passes `enabled` to useQuery, which the hookFor factory does
// not support. Inlining keeps the gate behavior obvious at the call site.
export const useMcpTools = (opts: {
  server: string
  range?: string
  enabled?: boolean
}) => {
  const { server, range = '7d', enabled = true } = opts
  return useQuery({
    queryKey: ['mcpTools', server, range],
    queryFn: () => api.mcpTools(server, range),
    enabled,
    staleTime: 60_000,
  })
}

const skillsQuery = hookFor<
  [Record<string, string> | undefined],
  Awaited<ReturnType<typeof api.skills>>
>({
  queryKey: 'skills',
  queryFn: (params) => api.skills(params),
  staleTime: 60_000,
})
export const useSkills = (params?: Record<string, string>) =>
  skillsQuery(params)

const tasksQuery = hookFor<
  [Record<string, string> | undefined],
  Awaited<ReturnType<typeof api.tasks>>
>({
  queryKey: 'tasks',
  queryFn: (params) => api.tasks(params),
  refetchInterval: 5_000,
})
export const useTasks = (params?: Record<string, string>) => tasksQuery(params)

// Hand-written: gates the query with `enabled: !!id` so it does not fire
// during route transitions before an id is bound.
export const useTask = (id: string) =>
  useQuery({
    queryKey: ['task', id],
    queryFn: () => api.task(id),
    refetchInterval: 5_000,
    enabled: !!id,
  })
export const useSchedules = hookFor({
  queryKey: 'schedules',
  queryFn: api.schedules,
  staleTime: 30_000,
})
const decisionsQuery = hookFor<
  [string | undefined],
  Awaited<ReturnType<typeof api.decisions>>
>({
  queryKey: 'decisions',
  queryFn: (status) => api.decisions(status),
  refetchInterval: 10_000,
})
export const useDecisions = (status?: string) => decisionsQuery(status)

const inboxQuery = hookFor<
  [boolean | undefined],
  Awaited<ReturnType<typeof api.inbox>>
>({
  queryKey: 'inbox',
  queryFn: (unreadOnly) => api.inbox(unreadOnly),
  refetchInterval: 10_000,
})
export const useInbox = (unreadOnly?: boolean) => inboxQuery(unreadOnly)

export const useEmergencyStatus = hookFor({
  queryKey: 'emergencyStatus',
  queryFn: api.emergencyStopStatus,
  refetchInterval: 5_000,
})

export const useCcSettings = hookFor({
  queryKey: 'ccSettings',
  queryFn: api.ccSettings,
  staleTime: 0,
})
export const useAccounts = hookFor({
  queryKey: 'accounts',
  queryFn: api.accounts,
  refetchInterval: 30_000,
})

export const useTerminalConfig = hookFor({
  queryKey: 'terminalConfig',
  queryFn: api.terminalConfig,
  staleTime: 60_000,
})
export const useCurrentIdentity = hookFor({
  queryKey: 'currentIdentity',
  queryFn: api.currentIdentity,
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
