import { useMemo, useState } from "react"
import Head from "next/head"
import Link from "next/link"
import { BellOff, CheckCheck, MessageCircleQuestion, RefreshCw } from "lucide-react"
import { DietitianShell } from "@/components/dietitian/DietitianShell"
import { AlertList } from "@/components/dietitian/AlertList"
import { HealthClaimCard } from "@/components/dietitian/HealthClaimCard"
import { PageHeader } from "@/components/shared/PageHeader"
import { Card, CardHeader, CardSection } from "@/components/shared/Card"
import { Button } from "@/components/shared/Button"
import { SegmentedControl } from "@/components/shared/SegmentedControl"
import { Skeleton } from "@/components/shared/Skeleton"
import { EmptyState } from "@/components/shared/EmptyState"
import { ErrorState } from "@/components/shared/ErrorState"
import { AgentChip } from "@/components/shared/AgentChip"
import { useDietitianDashboard } from "@/hooks/useDietitianDashboard"
import { useDietitianActions } from "@/hooks/useDietitianActions"

type AlertFilter = "unseen" | "all"
type ClaimFilter = "open" | "all"

function ListSkeleton({ rows, h }: { rows: number; h: string }) {
  return (
    <div className="space-y-3" aria-hidden="true">
      {Array.from({ length: rows }).map((_, i) => <Skeleton key={i} className={h} />)}
    </div>
  )
}

/** Caseload-wide inbox: recent alerts and health-claim checks from every assigned patient. */
export default function DietitianInboxPage() {
  const { dashboard, loading, error, refetch, setDashboard } = useDietitianDashboard()
  const actions = useDietitianActions()
  const [alertFilter, setAlertFilter] = useState<AlertFilter>("unseen")
  const [claimFilter, setClaimFilter] = useState<ClaimFilter>("open")

  const alerts = useMemo(() => dashboard?.alerts ?? [], [dashboard])
  const claims = useMemo(() => dashboard?.claims ?? [], [dashboard])
  const unseen = alerts.filter((a) => !a.seen)
  const openClaims = claims.filter((c) => !c.discussed)
  const shownAlerts = alertFilter === "unseen" ? unseen : alerts
  const shownClaims = claimFilter === "open" ? openClaims : claims
  const inboxCount = dashboard ? dashboard.stats.unseen_alerts + dashboard.stats.undiscussed_misinfo : undefined
  // The dashboard lists only the latest alerts; older unseen ones live in each patient's Alerts tab.
  const olderUnseen = dashboard ? Math.max(0, dashboard.stats.unseen_alerts - unseen.length) : 0

  const markSeen = async (ids: string[]) => {
    if (!(await actions.markSeen(ids))) return
    const set = new Set(ids)
    setDashboard((prev) => {
      if (!prev) return prev
      const newlySeen = prev.alerts.filter((a) => set.has(a.alert_id) && !a.seen).length
      return {
        ...prev,
        alerts: prev.alerts.map((a) => (set.has(a.alert_id) ? { ...a, seen: true } : a)),
        stats: { ...prev.stats, unseen_alerts: Math.max(0, prev.stats.unseen_alerts - newlySeen) },
      }
    })
  }

  const markDiscussed = async (patientId: string, queryId: string) => {
    if (!(await actions.markDiscussed(patientId, queryId))) return
    setDashboard((prev) =>
      prev
        ? {
            ...prev,
            claims: prev.claims.map((c) => (c.query_id === queryId ? { ...c, discussed: true, seen: true } : c)),
            stats: { ...prev.stats, undiscussed_misinfo: Math.max(0, prev.stats.undiscussed_misinfo - 1) },
          }
        : prev,
    )
  }

  const markingAll = unseen.length > 0 && unseen.every((a) => actions.pendingAlerts.has(a.alert_id))
  const firstLoad = loading && !dashboard

  return (
    <DietitianShell active="inbox" inboxCount={inboxCount} title="Inbox">
      <Head>
        <title>Inbox · GlucoLens</title>
      </Head>
      <PageHeader
        eyebrow="Across your caseload"
        title="Inbox"
        description="Recent alerts and the health claims your patients checked. Clear what you've reviewed; open a patient for the full record."
        actions={
          <Button variant="secondary" size="sm" leftIcon={<RefreshCw />} onClick={() => void refetch()} loading={loading && !!dashboard} loadingText="Refreshing…">
            Refresh
          </Button>
        }
      />

      {error && !dashboard ? (
        <Card>
          <ErrorState title="Couldn't load your inbox" message={error} onRetry={() => void refetch()} retrying={loading} />
        </Card>
      ) : (
        <div className="grid items-start gap-6 xl:grid-cols-2">
          <Card padding="none" as="section" aria-labelledby="inbox-alerts-title" data-tour={firstLoad ? undefined : "inbox-alerts"}>
            <CardHeader
              title={<span id="inbox-alerts-title">Alerts</span>}
              description={dashboard ? `${dashboard.stats.unseen_alerts} unseen across ${dashboard.stats.patients} patients · latest ${alerts.length} shown` : "Loading…"}
              action={
                unseen.length > 0 ? (
                  <Button size="sm" variant="ink" leftIcon={<CheckCheck />} loading={markingAll} onClick={() => void markSeen(unseen.map((a) => a.alert_id))}>
                    Mark {unseen.length} seen
                  </Button>
                ) : undefined
              }
              className="flex-wrap"
            />
            <CardSection>
              {firstLoad ? (
                <ListSkeleton rows={4} h="h-16" />
              ) : (
                <>
                  <SegmentedControl
                    label="Filter alerts"
                    size="sm"
                    className="mb-2"
                    options={[
                      { value: "unseen", label: `Unseen ${unseen.length}` },
                      { value: "all", label: `Recent ${alerts.length}` },
                    ]}
                    value={alertFilter}
                    onChange={setAlertFilter}
                  />
                  {shownAlerts.length === 0 ? (
                    <EmptyState
                      size="compact"
                      icon={alertFilter === "unseen" ? <CheckCheck /> : <BellOff />}
                      title={alertFilter === "unseen" ? "All caught up" : "No recent alerts"}
                      description={
                        alertFilter === "unseen"
                          ? olderUnseen > 0
                            ? `Every recent alert has been seen. ${olderUnseen} older unseen ${olderUnseen === 1 ? "alert is" : "alerts are"} in your patients' Alerts tabs.`
                            : "Every recent alert has been seen."
                          : "Alerts appear when a patient's meal or reading breaches a target."
                      }
                      action={
                        alertFilter === "unseen" && olderUnseen > 0 ? (
                          <Link href="/dietitian" className="text-sm font-semibold text-gl-ink underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
                            Open caseload
                          </Link>
                        ) : undefined
                      }
                    />
                  ) : (
                    <AlertList alerts={shownAlerts} pendingIds={actions.pendingAlerts} onMarkSeen={(ids) => void markSeen(ids)} showPatient />
                  )}
                </>
              )}
            </CardSection>
            <CardSection divided className="!py-3">
              <AgentChip agent="alert" />
            </CardSection>
          </Card>

          <Card padding="none" as="section" aria-labelledby="inbox-claims-title" data-tour={firstLoad ? undefined : "inbox-claims"} id="claims" className="scroll-mt-24">
            <CardHeader
              title={<span id="inbox-claims-title">Health claims</span>}
              description={dashboard ? `${dashboard.stats.undiscussed_misinfo} waiting to be discussed` : "Loading…"}
              action={
                !firstLoad && claims.length > 0 ? (
                  <SegmentedControl
                    label="Filter health claims"
                    size="sm"
                    options={[
                      { value: "open", label: `To discuss ${openClaims.length}` },
                      { value: "all", label: `All ${claims.length}` },
                    ]}
                    value={claimFilter}
                    onChange={setClaimFilter}
                  />
                ) : undefined
              }
              className="flex-wrap"
            />
            <CardSection>
              {firstLoad ? (
                <ListSkeleton rows={2} h="h-40" />
              ) : shownClaims.length === 0 ? (
                <EmptyState
                  size="compact"
                  icon={<MessageCircleQuestion />}
                  title={claims.length ? "Nothing left to discuss" : "No health claims checked"}
                  description={claims.length ? "Every recent claim has been discussed." : "Claims your patients check with GlucoLens appear here."}
                />
              ) : (
                <div className="space-y-3">
                  {shownClaims.map((c) => (
                    <HealthClaimCard
                      key={`${c.patient_id}-${c.query_id}`}
                      claim={c}
                      showPatient
                      pending={actions.pendingClaims.has(c.query_id)}
                      onMarkDiscussed={() => void markDiscussed(c.patient_id, c.query_id)}
                    />
                  ))}
                </div>
              )}
            </CardSection>
            <CardSection divided className="!py-3">
              <AgentChip agent="misinfo" />
            </CardSection>
          </Card>
        </div>
      )}
    </DietitianShell>
  )
}
