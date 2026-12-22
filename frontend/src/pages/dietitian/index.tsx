import Head from "next/head"
import { RefreshCw, Users } from "lucide-react"
import { DietitianShell } from "@/components/dietitian/DietitianShell"
import { CaseloadStats } from "@/components/dietitian/CaseloadStats"
import { CaseloadTable } from "@/components/dietitian/CaseloadTable"
import { PageHeader } from "@/components/shared/PageHeader"
import { Button } from "@/components/shared/Button"
import { Skeleton } from "@/components/shared/Skeleton"
import { EmptyState } from "@/components/shared/EmptyState"
import { ErrorState } from "@/components/shared/ErrorState"
import { useAuth } from "@/contexts/AuthContext"
import { useCaseload } from "@/hooks/useCaseload"
import { useDietitianDashboard } from "@/hooks/useDietitianDashboard"
import { formatDate, greeting } from "@/lib/format"

function TableSkeleton() {
  return (
    <div className="overflow-hidden rounded-lg border border-gl-stone-100 bg-gl-bg-elev" aria-hidden="true">
      <div className="h-11 bg-gl-bg-sunk" />
      {Array.from({ length: 4 }).map((_, i) => (
        <div key={i} className="flex items-center gap-4 border-t border-gl-stone-100 px-6 py-4">
          <Skeleton circle className="h-9 w-9" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3.5 w-40" />
            <Skeleton className="h-3 w-28" />
          </div>
          <Skeleton className="hidden h-6 w-32 rounded-pill sm:block" />
          <Skeleton className="hidden h-4 w-16 md:block" />
        </div>
      ))}
    </div>
  )
}

export default function DietitianCaseloadPage() {
  const { user } = useAuth()
  const { caseload, loading, error, refetch } = useCaseload()
  const dash = useDietitianDashboard()
  const firstName = (user?.name ?? "").replace(/^Dr\.?\s+/i, "").split(/\s+/)[0] ?? ""
  // Caseload numbers come from GET /patients once loaded; the dashboard's stats fill in meanwhile.
  const ready = caseload.length > 0 || (!loading && !error)
  const stats = dash.dashboard?.stats
  // null = still loading (skeleton); undefined = unavailable ("—") once both sources have failed.
  const pending = loading || dash.loading ? null : undefined
  const patients = ready ? caseload.length : stats?.patients ?? pending
  const highRisk = ready ? caseload.filter((p) => p.risk_band === "high").length : stats?.high_risk ?? pending
  const unseen = ready ? caseload.reduce((n, p) => n + p.unseen_alerts, 0) : stats?.unseen_alerts ?? pending
  const undiscussed = stats ? stats.undiscussed_misinfo : dash.error ? undefined : null
  const inboxCount = typeof unseen === "number" ? unseen + (undiscussed ?? 0) : undefined

  const refreshing = (loading && caseload.length > 0) || (dash.loading && !!dash.dashboard)
  const refresh = () => {
    void refetch()
    void dash.refetch()
  }

  return (
    <DietitianShell active="caseload" inboxCount={inboxCount} title="Caseload">
      <Head>
        <title>Caseload · GlucoLens</title>
      </Head>
      <PageHeader
        eyebrow={formatDate(new Date().toISOString())}
        title={`${greeting()}${firstName ? `, Dr. ${firstName}` : ""}`}
        description="Patients sorted by risk. Open a record to review meals, glucose, alerts and health claims before the consultation."
        actions={
          <Button variant="secondary" size="sm" leftIcon={<RefreshCw />} onClick={refresh} loading={refreshing} loadingText="Refreshing…">
            Refresh
          </Button>
        }
      />

      <CaseloadStats
        patients={patients}
        highRisk={highRisk}
        unseenAlerts={unseen}
        undiscussedClaims={undiscussed}
        summary={dash.dashboard?.summary}
      />

      <section aria-labelledby="caseload-heading" className="mt-8">
        <h2 id="caseload-heading" className="mb-4 font-display text-h4 font-semibold text-gl-ink">
          Patients
        </h2>
        {loading && caseload.length === 0 ? (
          <TableSkeleton />
        ) : error && caseload.length === 0 ? (
          <ErrorState title="Couldn't load your caseload" message={error} onRetry={() => void refetch()} retrying={loading} />
        ) : caseload.length === 0 ? (
          <EmptyState icon={<Users />} title="No patients assigned yet" description="Patients assigned to you will appear here, sorted by risk." />
        ) : (
          <>
            {error && <ErrorState variant="inline" className="mb-4" title="Couldn't refresh" message={error} onRetry={() => void refetch()} retrying={loading} />}
            <CaseloadTable caseload={caseload} />
          </>
        )}
      </section>
    </DietitianShell>
  )
}
