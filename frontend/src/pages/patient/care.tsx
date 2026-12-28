import { AppointmentPrepCard } from "@/components/patient/AppointmentPrepCard"
import { DietitianCard } from "@/components/patient/DietitianCard"
import { PatientShell } from "@/components/patient/PatientShell"
import { usePatientShell } from "@/components/patient/PatientShellContext"
import { WeeklyReportCard } from "@/components/patient/WeeklyReportCard"
import { ErrorState } from "@/components/shared/ErrorState"
import { PageHeader } from "@/components/shared/PageHeader"
import { usePatientOverview } from "@/hooks/usePatientOverview"

function CareContent() {
  const { uid } = usePatientShell()
  const { overview, loading, error, refetch } = usePatientOverview(uid)

  return (
    <>
      <PageHeader
        eyebrow="Care team"
        title="Working with your dietitian"
        description="Download your weekly report and get a short plan for your next visit."
      />
      <div className="space-y-6">
        {error && !overview ? (
          <ErrorState variant="inline" title="Couldn't load your dietitian" message={error} onRetry={() => void refetch()} retrying={loading} />
        ) : (
          <div data-tour={loading && !overview ? undefined : "care-dietitian"}>
            <DietitianCard dietitian={overview?.dietitian} loading={loading} />
          </div>
        )}
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] lg:items-start">
          <WeeklyReportCard />
          <AppointmentPrepCard uid={uid} />
        </div>
      </div>
    </>
  )
}

export default function PatientCarePage() {
  return (
    <PatientShell active="care" pageTitle="Care team" title="Care">
      <CareContent />
    </PatientShell>
  )
}
