import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import { useHookActivity } from '@/hooks/useQueries'

type Range = 'today' | '24h' | '7d' | '30d'

/**
 * Shows total hook fires and a per-hook-name breakdown for the selected range.
 */
export function HookActivityCard({ range }: { range: Range }) {
  const { data, isLoading } = useHookActivity(range)
  if (isLoading) return <SkeletonCard />
  const d = data as
    | {
        totalFires: number
        daily: Array<{ hook_name: string; date: string; fires: number }>
      }
    | undefined
  if (!d || d.totalFires === 0)
    return (
      <Card className="h-full">
        <CardHeader>
          <CardTitle>Hook Activity</CardTitle>
        </CardHeader>
        <EmptyState
          message="No hook data"
          detail="Enable OTEL to see hook execution data."
        />
      </Card>
    )
  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle>Hook Activity</CardTitle>
      </CardHeader>
      <p className="mb-3 font-bold font-mono text-2xl text-foreground">
        {d.totalFires}{' '}
        <span className="text-sm text-muted-foreground">fires</span>
      </p>
      <div className="space-y-1 text-xs">
        {Object.entries(
          d.daily.reduce((acc: Record<string, number>, r) => {
            acc[r.hook_name] = (acc[r.hook_name] ?? 0) + r.fires
            return acc
          }, {}),
        ).map(([name, fires]) => (
          <div
            key={name}
            className="flex justify-between text-muted-foreground"
          >
            <span className="truncate font-mono">{name}</span>
            <span className="ml-4 font-mono text-foreground">{fires}</span>
          </div>
        ))}
      </div>
    </Card>
  )
}
