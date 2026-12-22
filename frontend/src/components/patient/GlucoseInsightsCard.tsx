import { Lightbulb } from "lucide-react"
import { AgentChip } from "@/components/shared/AgentChip"
import { Card, CardHeader, CardSection } from "@/components/shared/Card"
import { EmptyState } from "@/components/shared/EmptyState"
import { ErrorState } from "@/components/shared/ErrorState"
import { Skeleton } from "@/components/shared/Skeleton"
import { GlucoseInsightCard } from "./GlucoseInsightCard"
import type { GlucoseInsight } from "@/lib/types"

export interface GlucoseInsightsCardProps {
  insights: GlucoseInsight[]
  loading: boolean
  error: string | null
  onRetry: () => void
  title?: string
  eyebrow?: string
  /** Only show these kinds (e.g. ["trigger_food"] on Trends). */
  kinds?: string[]
}

/** Glucose agent insights (trends, trigger foods) with all async states. */
export function GlucoseInsightsCard({ insights, loading, error, onRetry, title = "What your readings say", eyebrow = "Glucose insights", kinds }: GlucoseInsightsCardProps) {
  const list = kinds ? insights.filter((i) => kinds.includes(i.kind ?? "")) : insights
  return (
    <Card padding="none" as="section">
      <CardHeader eyebrow={eyebrow} title={title} />
      <CardSection>
        {loading && !insights.length && !error ? (
          <div className="space-y-3">
            <Skeleton className="h-24" />
            <Skeleton className="h-24" />
          </div>
        ) : error && !insights.length ? (
          <ErrorState variant="inline" message={error} onRetry={onRetry} retrying={loading} />
        ) : list.length === 0 ? (
          <EmptyState
            size="compact"
            icon={<Lightbulb />}
            title="No patterns yet"
            description="Log a reading about 2 hours after your meals. After a few days we can spot which foods raise your glucose."
          />
        ) : (
          <div className="space-y-3">
            {list.map((ins, i) => <GlucoseInsightCard key={`${ins.kind}-${i}`} insight={ins} />)}
          </div>
        )}
        <AgentChip agent="glucose" className="mt-4" />
      </CardSection>
    </Card>
  )
}
