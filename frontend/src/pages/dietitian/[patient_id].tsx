import { useCallback, useEffect, useMemo, useState } from "react"
import Head from "next/head"
import Link from "next/link"
import { useRouter } from "next/router"
import { ArrowLeft, BellRing, CalendarPlus, ClipboardList, Droplet, LayoutDashboard, MessageCircleQuestion, Target, Utensils } from "lucide-react"
import { DietitianShell } from "@/components/dietitian/DietitianShell"
import { PatientProfileCard } from "@/components/dietitian/PatientProfileCard"
import { PatientAvatar } from "@/components/dietitian/PatientAvatar"
import { RiskBandBadge } from "@/components/dietitian/RiskBandBadge"
import { GlucoseTrendCard } from "@/components/dietitian/GlucoseTrendCard"
import { NeedsAttentionCard } from "@/components/dietitian/NeedsAttentionCard"
import { MealLog } from "@/components/dietitian/MealLog"
import { AlertHistory } from "@/components/dietitian/AlertHistory"
import { HealthClaimLog } from "@/components/dietitian/HealthClaimLog"
import { MeetingPlanCard } from "@/components/dietitian/MeetingPlanCard"
import { WeeklyPdfCard } from "@/components/dietitian/WeeklyPdfCard"
import { PageHeader } from "@/components/shared/PageHeader"
import { Button } from "@/components/shared/Button"
import { MetricTile, type MetricTone } from "@/components/shared/MetricTile"
import { Skeleton } from "@/components/shared/Skeleton"
import { ErrorState } from "@/components/shared/ErrorState"
import { Tabs, TabPanel } from "@/components/shared/Tabs"
import { usePatientOverview } from "@/hooks/usePatientOverview"
import { usePatientAlerts, usePatientGlucose, usePatientMeals } from "@/hooks/usePatientRecords"
import { useDietitianActions } from "@/hooks/useDietitianActions"
import { useDietitianMeetingPlan } from "@/hooks/useDietitianMeetingPlan"
import { useAuth } from "@/contexts/AuthContext"
import { formatMmol, formatPct, riskBand, titleCase } from "@/lib/format"

type TabId = "overview" | "meals" | "alerts" | "claims" | "consult"
const TAB_IDS: TabId[] = ["overview", "meals", "alerts", "claims", "consult"]
const MEAL_DAYS = 30

function HeaderSkeleton() {
  return (
    <div aria-hidden="true">
      <Skeleton className="mb-4 h-4 w-24" />
      <div className="mb-8 flex items-center gap-4">
        <Skeleton circle className="h-16 w-16" />
        <div className="space-y-2">
          <Skeleton className="h-8 w-64" />
          <Skeleton className="h-4 w-48" />
        </div>
      </div>
      <Skeleton className="h-48 w-full rounded-lg" />
      <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-5">
        {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-24" />)}
      </div>
    </div>
  )
}

export default function PatientWorkspacePage() {
  const router = useRouter()
  const { user } = useAuth()
  const routeId = typeof router.query.patient_id === "string" ? router.query.patient_id : null
  // Wait for the restored session before fetching: on a hard reload the API client has no token yet.
  const patientId = user?.role === "dietitian" ? routeId : null
  const queryTab = typeof router.query.tab === "string" && TAB_IDS.includes(router.query.tab as TabId) ? (router.query.tab as TabId) : null

  const { overview, loading, error, refetch, setOverview } = usePatientOverview(patientId)
  const meals = usePatientMeals(patientId, { days: MEAL_DAYS, limit: 150 })
  const glucose = usePatientGlucose(patientId, 30)
  const alerts = usePatientAlerts(patientId, { limit: 50 })
  const actions = useDietitianActions()
  const meeting = useDietitianMeetingPlan(patientId)

  const [tab, setTabState] = useState<TabId>("overview")
  useEffect(() => {
    if (queryTab) setTabState(queryTab)
  }, [queryTab])
  const setTab = useCallback(
    (next: TabId) => {
      setTabState(next)
      const { tab: _drop, ...rest } = router.query
      void router.replace({ pathname: router.pathname, query: next === "overview" ? rest : { ...rest, tab: next } }, undefined, { shallow: true, scroll: false })
    },
    [router],
  )

  const profile = overview?.profile
  const name = overview?.user.name || profile?.name || "Patient"
  const claims = useMemo(() => overview?.misinfo ?? [], [overview])
  const openClaims = claims.filter((c) => !c.discussed).length
  const unseenAlerts = alerts.alerts.length || !alerts.loading ? alerts.unseen : overview?.stats.alerts_unseen ?? 0
  const stats = overview?.stats
  const band = riskBand(stats?.avg_risk)

  const markSeen = async (ids: string[]) => {
    const ok = await actions.markSeen(ids)
    if (!ok) return
    const set = new Set(ids)
    alerts.setAlerts((prev) => (prev ? prev.map((a) => (set.has(a.alert_id) ? { ...a, seen: true } : a)) : prev))
    void refetch()
  }

  const markDiscussed = async (queryId: string) => {
    if (!patientId) return
    const ok = await actions.markDiscussed(patientId, queryId)
    if (!ok) return
    setOverview((prev) => (prev ? { ...prev, misinfo: prev.misinfo.map((c) => (c.query_id === queryId ? { ...c, discussed: true, seen: true } : c)) } : prev))
  }

  const prepareConsultation = () => {
    setTab("consult")
    if (!meeting.result && !meeting.running) void meeting.generate()
  }

  const demographics = profile
    ? [
        profile.age !== null ? `${profile.age} years` : null,
        profile.sex ? titleCase(profile.sex) : null,
        profile.diagnosed ? `Type 2 diabetes since ${profile.diagnosed}` : "Type 2 diabetes",
      ].filter(Boolean).join(" · ")
    : ""

  const tirTone: MetricTone = stats?.time_in_range_pct == null ? "neutral" : stats.time_in_range_pct >= 70 ? "green" : stats.time_in_range_pct >= 50 ? "amber" : "red"
  const glucoseTone: MetricTone = stats?.avg_glucose == null ? "neutral" : stats.avg_glucose <= 7.8 ? "green" : stats.avg_glucose <= 10 ? "amber" : "red"

  return (
    <DietitianShell active="caseload" title={overview ? name : "Patient record"}>
      <Head>
        <title>{overview ? `${name} · ` : ""}Patient record · GlucoLens</title>
      </Head>

      {(loading || !patientId) && !overview ? (
        <HeaderSkeleton />
      ) : error && !overview ? (
        <div className="rounded-lg border border-gl-stone-100 bg-gl-bg-elev">
          <ErrorState title="Couldn't open this patient record" message={error} onRetry={() => void refetch()} retrying={loading} />
          <div className="flex justify-center pb-8">
            <Link href="/dietitian" className="inline-flex items-center gap-1.5 rounded-pill text-sm font-semibold text-gl-stone-600 hover:text-gl-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
              <ArrowLeft aria-hidden="true" className="h-4 w-4" />
              Back to caseload
            </Link>
          </div>
        </div>
      ) : overview && profile && patientId ? (
        <>
          <PageHeader
            back={{ href: "/dietitian", label: "Caseload" }}
            title={
              <span className="flex items-center gap-4">
                <PatientAvatar name={name} band={band} size="lg" className="hidden sm:inline-flex" />
                <span className="min-w-0">{name}</span>
              </span>
            }
            description={
              band || demographics ? (
                <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                  {band && <RiskBandBadge band={band} score={stats?.avg_risk} />}
                  {demographics && <span>{demographics}</span>}
                </span>
              ) : undefined
            }
            actions={
              <Button leftIcon={<CalendarPlus />} onClick={prepareConsultation}>
                Prepare consultation
              </Button>
            }
          />

          <PatientProfileCard profile={profile} avgRisk={stats?.avg_risk ?? null} />

          <section aria-label="Key numbers, last 14 days" data-tour="patient-stats" className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
            <MetricTile
              label="Time in range"
              value={formatPct(stats?.time_in_range_pct)}
              tone={tirTone}
              status={stats?.time_in_range_pct == null ? undefined : stats.time_in_range_pct >= 70 ? "Meets goal" : "Below 70% goal"}
              caption="3.9–10 mmol/L"
              icon={<Target aria-hidden="true" />}
              className="col-span-2 xl:col-span-1"
            />
            <MetricTile
              label="Avg glucose"
              value={formatMmol(stats?.avg_glucose, false)}
              unit={stats?.avg_glucose != null ? "mmol/L" : undefined}
              tone={glucoseTone}
              caption={`${overview.glucose.length} readings · 14 d`}
              icon={<Droplet aria-hidden="true" />}
            />
            <MetricTile label="Meals logged" value={stats?.meals_count ?? 0} caption="Last 14 days" icon={<Utensils aria-hidden="true" />} />
            <MetricTile
              label="Unseen alerts"
              value={unseenAlerts}
              tone={unseenAlerts ? "red" : "neutral"}
              status={unseenAlerts ? "Needs review" : undefined}
              caption={unseenAlerts ? undefined : "All seen"}
              icon={<BellRing aria-hidden="true" />}
            />
            <MetricTile
              label="Open claims"
              value={openClaims}
              tone={openClaims ? "amber" : "neutral"}
              status={openClaims ? "To discuss" : undefined}
              caption={openClaims ? undefined : "None waiting"}
              icon={<MessageCircleQuestion aria-hidden="true" />}
            />
          </section>

          <div className="mt-8">
            <Tabs
              label="Patient record sections"
              idPrefix="pt"
              tour="patient-tabs"
              value={tab}
              onChange={setTab}
              items={[
                { id: "overview", label: "Overview", icon: <LayoutDashboard aria-hidden="true" /> },
                { id: "meals", label: "Meals", icon: <Utensils aria-hidden="true" />, badge: meals.meals.length || undefined },
                { id: "alerts", label: "Alerts", icon: <BellRing aria-hidden="true" />, badge: unseenAlerts || undefined },
                { id: "claims", label: "Health claims", icon: <MessageCircleQuestion aria-hidden="true" />, badge: openClaims || undefined },
                { id: "consult", label: "Consultation", icon: <ClipboardList aria-hidden="true" />, tour: "patient-tab-consult" },
              ]}
            />
            <div className="pt-6">
              <TabPanel idPrefix="pt" id="overview" active={tab === "overview"}>
                <div className="grid gap-4 xl:grid-cols-3">
                  <div className="xl:col-span-2">
                    <GlucoseTrendCard readings={glucose.readings} loading={glucose.loading} error={glucose.error} onRetry={() => void glucose.refetch()} />
                  </div>
                  <NeedsAttentionCard alerts={alerts.alerts} alertsLoading={alerts.loading} claims={claims} meals={meals.meals} onOpen={setTab} />
                </div>
              </TabPanel>
              <TabPanel idPrefix="pt" id="meals" active={tab === "meals"}>
                <MealLog meals={meals.meals} loading={meals.loading} error={meals.error} onRetry={() => void meals.refetch()} days={MEAL_DAYS} />
              </TabPanel>
              <TabPanel idPrefix="pt" id="alerts" active={tab === "alerts"}>
                <AlertHistory
                  alerts={alerts.alerts}
                  loading={alerts.loading}
                  error={alerts.error}
                  onRetry={() => void alerts.refetch()}
                  pendingIds={actions.pendingAlerts}
                  onMarkSeen={(ids) => void markSeen(ids)}
                />
              </TabPanel>
              <TabPanel idPrefix="pt" id="claims" active={tab === "claims"}>
                <HealthClaimLog claims={claims} pendingIds={actions.pendingClaims} onMarkDiscussed={(qid) => void markDiscussed(qid)} />
              </TabPanel>
              <TabPanel idPrefix="pt" id="consult" active={tab === "consult"}>
                <div className="grid items-start gap-4 xl:grid-cols-3">
                  <div className="xl:col-span-2">
                    <MeetingPlanCard result={meeting.result} running={meeting.running} error={meeting.error} onGenerate={() => void meeting.generate()} />
                  </div>
                  <WeeklyPdfCard patientId={patientId} patientName={name} />
                </div>
              </TabPanel>
            </div>
          </div>
        </>
      ) : null}
    </DietitianShell>
  )
}
