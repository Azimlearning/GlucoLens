import { useEffect } from "react"
import Link from "next/link"
import { ArrowRight, FileText, SearchCheck } from "lucide-react"
import { ErrorState } from "@/components/shared/ErrorState"
import { MetricTile } from "@/components/shared/MetricTile"
import { Skeleton } from "@/components/shared/Skeleton"
import { GlucoseInsightsCard } from "@/components/patient/GlucoseInsightsCard"
import { HomeAlertsCard } from "@/components/patient/HomeAlertsCard"
import { HomeHero } from "@/components/patient/HomeHero"
import { HomeMealsCard } from "@/components/patient/HomeMealsCard"
import { PatientShell } from "@/components/patient/PatientShell"
import { usePatientShell } from "@/components/patient/PatientShellContext"
import { usePatientInsights } from "@/hooks/usePatientInsights"
import { usePatientOverview } from "@/hooks/usePatientOverview"
import { prefetchPatientRecords } from "@/hooks/usePatientRecords"
import { dayKey, formatMmol, riskBand, riskLabel } from "@/lib/format"
import { byNewest } from "@/lib/normalize"

function HomeContent() {
  const { uid, firstName } = usePatientShell()
  const { overview, loading, error, refetch } = usePatientOverview(uid)
  const insights = usePatientInsights(uid)

  const loaded = !!overview
  useEffect(() => {
    if (loaded) void prefetchPatientRecords(uid)
  }, [loaded, uid])

  const meals = overview?.meals ?? []
  const glucose = [...(overview?.glucose ?? [])].sort(byNewest)
  const stats = overview?.stats
  const today = dayKey(new Date())
  const mealsToday = meals.filter((m) => dayKey(m.timestamp) === today).length
  const avgRiskBand = riskBand(stats?.avg_risk)
  const unavailable = !!error && !overview

  return (
    <div className="space-y-6">
      {error && !overview && <ErrorState variant="inline" title="Couldn't load your summary" message={error} onRetry={() => void refetch()} retrying={loading} />}

      <HomeHero
        firstName={firstName}
        latest={glucose[0] ?? null}
        timeInRange={stats?.time_in_range_pct ?? null}
        mealsToday={mealsToday}
        loading={loading}
        unavailable={unavailable}
      />

      <section aria-label="Last 14 days at a glance" data-tour={loading && !overview ? undefined : "home-stats"} className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {loading && !overview ? (
          [0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[7.5rem]" />)
        ) : (
          <>
            <MetricTile label="Avg glucose" value={stats?.avg_glucose != null ? formatMmol(stats.avg_glucose, false) : "—"} unit="mmol/L" caption="Last 14 days" />
            <MetricTile
              label="Avg meal risk"
              value={stats?.avg_risk != null ? Math.round(stats.avg_risk) : "—"}
              unit="/100"
              tone={avgRiskBand === "high" ? "red" : avgRiskBand === "moderate" ? "amber" : avgRiskBand === "low" ? "green" : "neutral"}
              status={avgRiskBand ? riskLabel(stats?.avg_risk) : undefined}
            />
            <MetricTile label="Meals logged" value={stats ? stats.meals_count : "—"} caption="Last 14 days" />
            <MetricTile label="Readings" value={overview ? glucose.length : "—"} caption="Last 14 days" />
          </>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:items-start">
        <div className="min-w-0 space-y-6">
          <HomeMealsCard meals={meals} loading={loading} unavailable={unavailable} />
          <GlucoseInsightsCard
            insights={insights.insights}
            loading={insights.loading}
            error={insights.error}
            onRetry={() => void insights.refetch()}
          />
        </div>
        <div className="min-w-0 space-y-6">
          <HomeAlertsCard />
          <nav aria-label="More tools" className="grid gap-3">
            <QuickLink href="/patient/check" icon={<SearchCheck />} title="Heard a health tip?" body="Check if it's safe for you before you try it." />
            <QuickLink href="/patient/care" icon={<FileText />} title="Seeing your dietitian soon?" body="Get your weekly report and a visit plan." />
          </nav>
        </div>
      </div>
    </div>
  )
}

function QuickLink({ href, icon, title, body }: { href: string; icon: React.ReactNode; title: string; body: string }) {
  return (
    <Link
      href={href}
      className="group flex items-center gap-4 rounded-lg border border-gl-stone-100 bg-gl-bg-elev p-4 shadow-gl-sm transition-shadow hover:shadow-gl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
    >
      <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-700 [&_svg]:h-5 [&_svg]:w-5">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-semibold text-gl-ink">{title}</span>
        <span className="block text-sm text-gl-stone-500">{body}</span>
      </span>
      <ArrowRight aria-hidden="true" className="h-5 w-5 shrink-0 text-gl-stone-400 transition-transform group-hover:translate-x-0.5" />
    </Link>
  )
}

export default function PatientHomePage() {
  return (
    <PatientShell active="home" pageTitle="Home" title="Home">
      <HomeContent />
    </PatientShell>
  )
}
