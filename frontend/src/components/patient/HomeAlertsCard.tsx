import { useState } from "react"
import { BellRing, CheckCheck } from "lucide-react"
import { AgentChip } from "@/components/shared/AgentChip"
import { Button } from "@/components/shared/Button"
import { Card, CardHeader, CardSection } from "@/components/shared/Card"
import { EmptyState } from "@/components/shared/EmptyState"
import { ErrorState } from "@/components/shared/ErrorState"
import { Skeleton } from "@/components/shared/Skeleton"
import { useToast } from "@/hooks/useToast"
import { api, getErrorMessage } from "@/lib/api"
import { byNewest } from "@/lib/normalize"
import { AlertList } from "./AlertList"
import { usePatientShell } from "./PatientShellContext"

/** New alerts from the shared (polled) feed, with "mark as read". Falls back to the latest few when all are read. */
export function HomeAlertsCard() {
  const toast = useToast()
  const { alerts, alertsLoading, alertsError, refetchAlerts, setAlerts } = usePatientShell()
  const [marking, setMarking] = useState(false)
  const sorted = [...alerts].sort(byNewest)
  const unseen = sorted.filter((a) => !a.seen)
  const shown = (unseen.length ? unseen : sorted).slice(0, 4)

  const markAll = async () => {
    const ids = unseen.map((a) => a.alert_id).filter(Boolean)
    if (!ids.length) return
    setMarking(true)
    const previous = alerts
    setAlerts((list) => (list ?? []).map((a) => (ids.includes(a.alert_id) ? { ...a, seen: true } : a)))
    try {
      await api.markAlertsSeen(ids)
      toast.success("Alerts marked as read")
      void refetchAlerts()
    } catch (err) {
      setAlerts(previous)
      toast.error("Couldn't update alerts", getErrorMessage(err))
    } finally {
      setMarking(false)
    }
  }

  return (
    <Card padding="none" as="section" aria-labelledby="home-alerts-title" data-tour={alertsLoading && !alerts.length && !alertsError ? undefined : "home-alerts"}>
      <CardHeader
        eyebrow="Alerts"
        title={<span id="home-alerts-title">{unseen.length ? `${unseen.length} new alert${unseen.length === 1 ? "" : "s"}` : "You're all caught up"}</span>}
        description={unseen.length ? "Things your care team flagged from your recent meals and readings." : "Your most recent alerts are below."}
        action={
          unseen.length > 0 ? (
            <Button size="sm" variant="secondary" leftIcon={<CheckCheck />} onClick={markAll} loading={marking} loadingText="Saving…">
              Mark all read
            </Button>
          ) : undefined
        }
      />
      <CardSection>
        {alertsLoading && !alerts.length && !alertsError ? (
          <div className="space-y-4">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex gap-3">
                <Skeleton circle className="h-9 w-9" />
                <Skeleton lines={2} className="flex-1" />
              </div>
            ))}
          </div>
        ) : alertsError && !alerts.length ? (
          <ErrorState variant="inline" message={alertsError} onRetry={() => void refetchAlerts()} retrying={alertsLoading} />
        ) : shown.length === 0 ? (
          <EmptyState size="compact" icon={<BellRing />} title="No alerts yet" description="If a meal or reading goes over your targets, you'll see it here." />
        ) : (
          <AlertList alerts={shown} />
        )}
        <AgentChip agent="alert" className="mt-4" />
      </CardSection>
    </Card>
  )
}
