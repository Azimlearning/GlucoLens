import { useMemo, useState } from "react"
import { BellOff, CheckCheck } from "lucide-react"
import { Card, CardHeader, CardSection } from "@/components/shared/Card"
import { Button } from "@/components/shared/Button"
import { SegmentedControl } from "@/components/shared/SegmentedControl"
import { Skeleton } from "@/components/shared/Skeleton"
import { EmptyState } from "@/components/shared/EmptyState"
import { ErrorState } from "@/components/shared/ErrorState"
import { AgentChip } from "@/components/shared/AgentChip"
import type { Alert } from "@/lib/types"
import { AlertList } from "./AlertList"

type Filter = "unseen" | "all" | "critical" | "moderate" | "minor"

export interface AlertHistoryProps {
  alerts: Alert[]
  loading: boolean
  error: string | null
  onRetry: () => void
  pendingIds: Set<string>
  onMarkSeen: (ids: string[]) => void
}

/** A patient's alert history with severity filters and mark-seen (one or all). */
export function AlertHistory({ alerts, loading, error, onRetry, pendingIds, onMarkSeen }: AlertHistoryProps) {
  const unseen = useMemo(() => alerts.filter((a) => !a.seen), [alerts])
  const [filter, setFilter] = useState<Filter>(() => (unseen.length ? "unseen" : "all"))

  const shown = useMemo(
    () =>
      alerts.filter((a) =>
        filter === "all" ? true : filter === "unseen" ? !a.seen : a.severity === filter,
      ),
    [alerts, filter],
  )
  const count = (sev: Filter) => alerts.filter((a) => a.severity === sev).length
  const options: { value: Filter; label: string }[] = [
    { value: "unseen", label: `Unseen ${unseen.length}` },
    { value: "all", label: `All ${alerts.length}` },
    { value: "critical", label: `Critical ${count("critical")}` },
    { value: "moderate", label: `Moderate ${count("moderate")}` },
    { value: "minor", label: `Minor ${count("minor")}` },
  ]
  const markingAll = unseen.length > 0 && unseen.every((a) => pendingIds.has(a.alert_id))

  return (
    <Card padding="none" as="section" aria-labelledby="alert-history-title">
      <CardHeader
        as="h3"
        title={<span id="alert-history-title">Alert history</span>}
        description="Target breaches raised after meals and glucose readings. Checked for new alerts every 30 seconds."
        action={
          unseen.length > 0 ? (
            <Button size="sm" variant="ink" leftIcon={<CheckCheck />} loading={markingAll} onClick={() => onMarkSeen(unseen.map((a) => a.alert_id))}>
              Mark all seen
            </Button>
          ) : undefined
        }
        className="flex-wrap"
      />
      <CardSection>
        {loading && alerts.length === 0 ? (
          <div className="space-y-3">
            {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-16 w-full" />)}
          </div>
        ) : error && alerts.length === 0 ? (
          <ErrorState variant="inline" title="Couldn't load alerts" message={error} onRetry={onRetry} retrying={loading} />
        ) : alerts.length === 0 ? (
          <EmptyState size="compact" icon={<BellOff />} title="No alerts yet" description="Alerts appear when a meal or reading breaches this patient's targets." />
        ) : (
          <>
            <div className="mb-2 overflow-x-auto pb-1">
              <SegmentedControl label="Filter alerts" size="sm" options={options} value={filter} onChange={setFilter} />
            </div>
            {shown.length === 0 ? (
              <EmptyState
                size="compact"
                icon={<CheckCheck />}
                title={filter === "unseen" ? "All caught up" : "No alerts match this filter"}
                description={filter === "unseen" ? "Every alert for this patient has been seen." : undefined}
              />
            ) : (
              <AlertList alerts={shown} pendingIds={pendingIds} onMarkSeen={onMarkSeen} />
            )}
          </>
        )}
      </CardSection>
      <CardSection divided className="!py-3">
        <AgentChip agent="alert" />
      </CardSection>
    </Card>
  )
}
