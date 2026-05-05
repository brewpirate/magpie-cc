import {
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
} from 'recharts'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { SkeletonCard } from '@/components/ui/Skeleton'
import {
  useCacheEfficiency,
  useDecisionLatency,
  useEditDecisions,
  useEditMisses,
  usePressure,
} from '@/hooks/useQueries'

type Range = 'today' | '24h' | '7d' | '30d'

const RETRY_EXHAUSTION_WORST = 20
const COMPACTION_WORST = 10
const DECISION_P95_WORST_MINUTES = 120
const EDIT_FAILURE_WORST = 0.2
const NEUTRAL_SCORE = 0.5

function normalizeInverse(value: number, worst: number): number {
  return Math.max(0, 1 - value / worst)
}

/**
 * Renders a radar chart summarising 6 system health dimensions in one shape.
 * A convex, filled polygon means the system is healthy across all axes;
 * sunken segments identify which subsystem needs attention.
 */
export function SystemHealthRadarCard({ range }: { range: Range }) {
  const { data: cacheData, isLoading: cacheLoading } = useCacheEfficiency(range)
  const { data: editData, isLoading: editLoading } = useEditDecisions(range)
  const { data: editMissData } = useEditMisses(range)
  const { data: pressureData, isLoading: pressureLoading } = usePressure()
  const { data: latencyData } = useDecisionLatency('30d')

  if (cacheLoading || editLoading || pressureLoading) return <SkeletonCard />

  const cacheScore = cacheData?.hit_rate ?? 0
  const acceptanceScore = editData?.accept_rate ?? NEUTRAL_SCORE
  const apiStabilityScore = normalizeInverse(
    pressureData?.retry_exhaustion_count ?? 0,
    RETRY_EXHAUSTION_WORST,
  )
  const contextScore = normalizeInverse(
    pressureData?.compaction_count ?? 0,
    COMPACTION_WORST,
  )
  const decisionScore =
    latencyData && !latencyData.low_sample
      ? normalizeInverse(
          latencyData.p95_min ?? DECISION_P95_WORST_MINUTES,
          DECISION_P95_WORST_MINUTES,
        )
      : NEUTRAL_SCORE
  const editQualityScore =
    editMissData && !editMissData.low_sample
      ? normalizeInverse(editMissData.failure_rate ?? 0, EDIT_FAILURE_WORST)
      : NEUTRAL_SCORE

  const radarData = [
    { axis: 'Cache', score: cacheScore },
    { axis: 'Acceptance', score: acceptanceScore },
    { axis: 'API', score: apiStabilityScore },
    { axis: 'Context', score: contextScore },
    { axis: 'Decisions', score: decisionScore },
    { axis: 'Edit Quality', score: editQualityScore },
  ]

  const overallScore = Math.round(
    (radarData.reduce((sum, d) => sum + d.score, 0) / radarData.length) * 100,
  )

  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle>System Health</CardTitle>
        <span className="font-mono text-text-subtle text-xs">
          {overallScore}% overall
        </span>
      </CardHeader>
      <ResponsiveContainer width="100%" height={220}>
        <RadarChart data={radarData} cx="50%" cy="50%" outerRadius="70%">
          <PolarGrid stroke="var(--color-border)" />
          <PolarAngleAxis
            dataKey="axis"
            tick={{ fill: 'var(--color-text-subtle)', fontSize: 11 }}
          />
          <PolarRadiusAxis domain={[0, 1]} tick={false} axisLine={false} />
          <Radar
            dataKey="score"
            stroke="#4d7cff"
            fill="#4d7cff"
            fillOpacity={0.2}
          />
        </RadarChart>
      </ResponsiveContainer>
    </Card>
  )
}
