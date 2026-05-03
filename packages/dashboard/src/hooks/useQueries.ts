import { useQuery } from '@tanstack/react-query'
import { api, type TokensQuery, type TokensSort } from '@/lib/api'

export const useHealth = () =>
  useQuery({
    queryKey: ['health'],
    queryFn: api.health,
    refetchInterval: 30_000,
  })
export const useSystemHealth = () =>
  useQuery({
    queryKey: ['systemHealth'],
    queryFn: api.systemHealth,
    refetchInterval: 30_000,
  })
export const useSummary = () =>
  useQuery({
    queryKey: ['summary'],
    queryFn: api.summary,
    refetchInterval: 30_000,
  })
export const useAttention = () =>
  useQuery({
    queryKey: ['attention'],
    queryFn: api.attention,
    refetchInterval: 10_000,
  })
export const useLiveSessions = () =>
  useQuery({
    queryKey: ['liveSessions'],
    queryFn: api.liveSessions,
    refetchInterval: 5_000,
  })
export const useSessionDetails = (id: string) =>
  useQuery({ queryKey: ['session', id], queryFn: () => api.sessionDetails(id) })

export const useTokenUsage = (range: string) =>
  useQuery({
    queryKey: ['tokenUsage', range],
    queryFn: () => api.tokenUsage(range),
    staleTime: 60_000,
  })
export const useCacheEfficiency = (range: string) =>
  useQuery({
    queryKey: ['cacheEfficiency', range],
    queryFn: () => api.cacheEfficiency(range),
    staleTime: 60_000,
  })
export const useSessionOutcomes = (range: string) =>
  useQuery({
    queryKey: ['sessionOutcomes', range],
    queryFn: () => api.sessionOutcomes(range),
    staleTime: 60_000,
  })
export const useToolLatency = (range: string) =>
  useQuery({
    queryKey: ['toolLatency', range],
    queryFn: () => api.toolLatency(range),
    staleTime: 60_000,
  })
export const useHookActivity = (range: string) =>
  useQuery({
    queryKey: ['hookActivity', range],
    queryFn: () => api.hookActivity(range),
    staleTime: 60_000,
  })
export const useSessionsByProject = (range: string) =>
  useQuery({
    queryKey: ['sessionsByProject', range],
    queryFn: () => api.sessionsByProject(range),
    staleTime: 60_000,
  })
export const useAgentFanout = (range: string) =>
  useQuery({
    queryKey: ['agentFanout', range],
    queryFn: () => api.agentFanout(range),
    staleTime: 60_000,
  })
export const useEditDecisions = (range: string) =>
  useQuery({
    queryKey: ['editDecisions', range],
    queryFn: () => api.editDecisions(range),
    staleTime: 60_000,
  })
export const useProductivity = (range: string) =>
  useQuery({
    queryKey: ['productivity', range],
    queryFn: () => api.productivity(range),
    staleTime: 60_000,
  })
export const usePressure = () =>
  useQuery({ queryKey: ['pressure'], queryFn: api.pressure, staleTime: 60_000 })
export const useToolSequences = (range: string) =>
  useQuery({
    queryKey: ['toolSequences', range],
    queryFn: () => api.toolSequences(range),
    staleTime: 60_000,
  })
export const useCacheRegression = () =>
  useQuery({
    queryKey: ['cacheRegression'],
    queryFn: api.cacheRegression,
    staleTime: 60_000,
  })
export const useCostByOutcome = (range: string) =>
  useQuery({
    queryKey: ['costByOutcome', range],
    queryFn: () => api.costByOutcome(range),
    staleTime: 60_000,
  })
export const useDecisionLatency = (range: string) =>
  useQuery({
    queryKey: ['decisionLatency', range],
    queryFn: () => api.decisionLatency(range),
    staleTime: 60_000,
  })
export const useCompactionCliff = (range: string) =>
  useQuery({
    queryKey: ['compactionCliff', range],
    queryFn: () => api.compactionCliff(range),
    staleTime: 60_000,
  })
export const useEditMisses = (range: string) =>
  useQuery({
    queryKey: ['editMisses', range],
    queryFn: () => api.editMisses(range),
    staleTime: 60_000,
  })

export const useTokensTimeline = (q: TokensQuery) =>
  useQuery({
    queryKey: ['tokensTimeline', q],
    queryFn: () => api.tokensTimeline(q),
    staleTime: 60_000,
  })
export const useTokensSummary = (q: TokensQuery) =>
  useQuery({
    queryKey: ['tokensSummary', q],
    queryFn: () => api.tokensSummary(q),
    staleTime: 60_000,
  })
export const useTokensSessions = (
  q: TokensQuery,
  opts?: { limit?: number; offset?: number; sort?: TokensSort },
) =>
  useQuery({
    queryKey: ['tokensSessions', q, opts],
    queryFn: () => api.tokensSessions(q, opts),
    staleTime: 60_000,
  })
export const useTokensCacheLeverage = (q: TokensQuery) =>
  useQuery({
    queryKey: ['tokensCacheLeverage', q],
    queryFn: () => api.tokensCacheLeverage(q),
    staleTime: 60_000,
  })
export const useTokensByModel = (q: TokensQuery) =>
  useQuery({
    queryKey: ['tokensByModel', q],
    queryFn: () => api.tokensByModel(q),
    staleTime: 60_000,
  })
export const useTokensByProject = (q: TokensQuery) =>
  useQuery({
    queryKey: ['tokensByProject', q],
    queryFn: () => api.tokensByProject(q),
    staleTime: 60_000,
  })
export const useTokensPromptDistribution = (q: TokensQuery) =>
  useQuery({
    queryKey: ['tokensPromptDistribution', q],
    queryFn: () => api.tokensPromptDistribution(q),
    staleTime: 60_000,
  })

export const useSessions = (params?: Record<string, string>) =>
  useQuery({
    queryKey: ['sessions', params],
    queryFn: () => api.sessions(params),
    staleTime: 30_000,
  })

export const useMcp = (range = '7d') =>
  useQuery({
    queryKey: ['mcp', range],
    queryFn: () => api.mcp(range),
    staleTime: 60_000,
  })
export const useMcpTools = (server: string, range = '7d', enabled = true) =>
  useQuery({
    queryKey: ['mcpTools', server, range],
    queryFn: () => api.mcpTools(server, range),
    enabled,
    staleTime: 60_000,
  })

export const useSkills = (params?: Record<string, string>) =>
  useQuery({
    queryKey: ['skills', params],
    queryFn: () => api.skills(params),
    staleTime: 60_000,
  })

// Phase 2
export const useTasks = (params?: Record<string, string>) =>
  useQuery({
    queryKey: ['tasks', params],
    queryFn: () => api.tasks(params),
    refetchInterval: 5_000,
  })
export const useTask = (id: string) =>
  useQuery({
    queryKey: ['task', id],
    queryFn: () => api.task(id),
    refetchInterval: 5_000,
    enabled: !!id,
  })
export const useSchedules = () =>
  useQuery({
    queryKey: ['schedules'],
    queryFn: api.schedules,
    staleTime: 30_000,
  })
export const useDecisions = (status?: string) =>
  useQuery({
    queryKey: ['decisions', status],
    queryFn: () => api.decisions(status),
    refetchInterval: 10_000,
  })
export const useInbox = (unreadOnly?: boolean) =>
  useQuery({
    queryKey: ['inbox', unreadOnly],
    queryFn: () => api.inbox(unreadOnly),
    refetchInterval: 10_000,
  })
export const useEmergencyStatus = () =>
  useQuery({
    queryKey: ['emergencyStatus'],
    queryFn: api.emergencyStopStatus,
    refetchInterval: 5_000,
  })

export const useCcSettings = () =>
  useQuery({ queryKey: ['ccSettings'], queryFn: api.ccSettings, staleTime: 0 })
export const useAccounts = () =>
  useQuery({
    queryKey: ['accounts'],
    queryFn: api.accounts,
    refetchInterval: 30_000,
  })
