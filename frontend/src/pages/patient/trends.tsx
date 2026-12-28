import { useMemo, useState } from "react"
import Link from "next/link"
import { Activity, Droplet, Plus, UtensilsCrossed } from "lucide-react"
import { Card, CardHeader, CardSection } from "@/components/shared/Card"
import { EmptyState } from "@/components/shared/EmptyState"
import { ErrorState } from "@/components/shared/ErrorState"
import { MetricTile } from "@/components/shared/MetricTile"
import { PageHeader } from "@/components/shared/PageHeader"
import { SegmentedControl } from "@/components/shared/SegmentedControl"
import { Skeleton } from "@/components/shared/Skeleton"
import { GlucoseInsightsCard } from "@/components/patient/GlucoseInsightsCard"
import { GlucoseTrendChart, type GlucosePoint } from "@/components/patient/GlucoseTrendChart"
import { MealRiskChart, type DayRisk } from "@/components/patient/MealRiskChart"
import { NutrientAveragesCard } from "@/components/patient/NutrientAveragesCard"
import { PatientShell } from "@/components/patient/PatientShell"
import { usePatientShell } from "@/components/patient/PatientShellContext"
import { usePatientInsights } from "@/hooks/usePatientInsights"
import { usePatientOverview } from "@/hooks/usePatientOverview"
import { usePatientGlucose, usePatientMeals } from "@/hooks/usePatientRecords"
import { dayKey, formatMmol, formatNumber, riskBand, riskLabel } from "@/lib/format"
import { RISK_BAND_HIGH, RISK_BAND_MODERATE } from "@/lib/constants"
import { DEFAULT_TARGETS } from "@/lib/normalize"

type Range = "7" | "14" | "30"
const DAY_MS = 86_400_000

const linkClass =
  "inline-flex items-center gap-1.5 rounded-pill border border-gl-stone-200 bg-gl-bg-elev px-4 py-2.5 text-sm font-semibold text-gl-ink transition-colors hover:bg-gl-bg-sunk focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"

function TrendsContent() {
  const { uid } = usePatientShell()
  const [range, setRange] = useState<Range>("14")
  const days = Number(range)

  const glucose = usePatientGlucose(uid, 30)
  const mealsQ = usePatientMeals(uid, { days: 30, limit: 200 })
  const { overview } = usePatientOverview(uid)
  const insights = usePatientInsights(!!uid)
  const targets = overview?.profile?.targets ?? DEFAULT_TARGETS

  // "now" is fixed per render of a range so the chart domain is stable.
  const domain = useMemo<[number, number]>(() => {
    const end = Date.now()
    return [end - days * DAY_MS, end]
  }, [days])

  const points = useMemo<GlucosePoint[]>(
    () =>
      glucose.readings
        .map((r) => ({ t: new Date(r.timestamp).getTime(), value: r.value_mmol, context: r.context }))
        .filter((p) => Number.isFinite(p.t) && Number.isFinite(p.value) && p.t >= domain[0])
        .sort((a, b) => a.t - b.t),
    [glucose.readings, domain],
  )

  const meals = useMemo(() => mealsQ.meals.filter((m) => new Date(m.timestamp).getTime() >= domain[0]), [mealsQ.meals, domain])

  const dayRisk = useMemo<DayRisk[]>(() => {
    const groups = new Map<string, number[]>()
    for (const m of meals) {
      if (m.risk_score == null) continue
      const k = dayKey(m.timestamp)
      if (!k) continue
      groups.set(k, [...(groups.get(k) ?? []), m.risk_score])
    }
    return [...groups.entries()]
      .map(([key, scores]) => ({ key, t: new Date(`${key}T12:00:00+08:00`).getTime(), avg: scores.reduce((a, b) => a + b, 0) / scores.length, meals: scores.length }))
      .sort((a, b) => a.t - b.t)
  }, [meals])

  const stats = useMemo(() => {
    if (!points.length) return null
    // Same definition as the backend glucose agent and the chart band: 4.0–10.0 mmol/L.
    const inRange = points.filter((p) => p.value >= 4 && p.value <= 10).length
    const values = points.map((p) => p.value)
    return {
      tir: (inRange / points.length) * 100,
      avg: values.reduce((a, b) => a + b, 0) / values.length,
      high: Math.max(...values),
      low: Math.min(...values),
      count: points.length,
    }
  }, [points])

  const avgRisk = dayRisk.length ? dayRisk.reduce((a, d) => a + d.avg * d.meals, 0) / dayRisk.reduce((a, d) => a + d.meals, 0) : null
  const worstDay = dayRisk.length ? dayRisk.reduce((a, b) => (b.avg > a.avg ? b : a)) : null

  const glucoseLoading = glucose.loading && !glucose.readings.length
  const mealsLoading = mealsQ.loading && !mealsQ.meals.length
  const tirTone = stats ? (stats.tir >= 70 ? "green" : stats.tir >= 50 ? "amber" : "red") : "neutral"

  return (
    <>
      <PageHeader
        eyebrow="Trends"
        title="How you've been doing"
        description="Your glucose and meals over time, compared with the targets your care team set."
        actions={
          <Link href="/patient/log?type=glucose" className={linkClass}>
            <Plus aria-hidden="true" className="h-4 w-4" />
            Add reading
          </Link>
        }
      >
        <SegmentedControl<Range>
          label="Time period"
          value={range}
          onChange={setRange}
          options={[
            { value: "7", label: "7 days", tour: glucoseLoading ? undefined : "trends-range" },
            { value: "14", label: "14 days" },
            { value: "30", label: "30 days" },
          ]}
        />
      </PageHeader>

      <div className="space-y-6">
        <section aria-label={`Glucose summary, last ${days} days`} className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {glucoseLoading ? (
            [0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[7.5rem]" />)
          ) : (
            <>
              <MetricTile label="Time in range" value={stats ? Math.round(stats.tir) : "—"} unit="%" tone={tirTone} status={stats ? (stats.tir >= 70 ? "On track" : "Below 70% goal") : undefined} caption="4–10 mmol/L" />
              <MetricTile label="Average" value={stats ? formatMmol(stats.avg, false) : "—"} unit="mmol/L" caption={stats ? `${stats.count} readings` : "No readings"} />
              <MetricTile label="Highest" value={stats ? formatNumber(stats.high, 1) : "—"} unit="mmol/L" />
              <MetricTile label="Lowest" value={stats ? formatNumber(stats.low, 1) : "—"} unit="mmol/L" tone={stats && stats.low < 4 ? "red" : "neutral"} status={stats && stats.low < 4 ? "Had a low" : undefined} />
            </>
          )}
        </section>

        <Card padding="none" as="section" aria-labelledby="glucose-trend-title" data-tour={glucoseLoading ? undefined : "trends-chart"}>
          <CardHeader
            eyebrow="Glucose"
            title={<span id="glucose-trend-title">Your readings</span>}
            description="The green band is your safe range (4–10 mmol/L). The dashed line is the fasting and before-meal target of 7."
          />
          <CardSection>
            {glucoseLoading ? (
              <Skeleton className="h-64 sm:h-72" />
            ) : glucose.error && !glucose.readings.length ? (
              <ErrorState variant="inline" message={glucose.error} onRetry={() => void glucose.refetch()} retrying={glucose.loading} />
            ) : points.length === 0 ? (
              <EmptyState
                size="compact"
                icon={<Droplet />}
                title={`No readings in the last ${days} days`}
                description="Add a reading from your meter to start your chart."
                action={
                  <Link href="/patient/log?type=glucose" className={linkClass}>
                    Add a reading
                  </Link>
                }
              />
            ) : (
              <>
                <p className="sr-only">
                  {stats &&
                    `${stats.count} readings in the last ${days} days. ${Math.round(stats.tir)}% were between 4 and 10 mmol/L. Average ${formatNumber(stats.avg, 1)}, highest ${formatNumber(stats.high, 1)}, lowest ${formatNumber(stats.low, 1)} mmol/L.`}
                </p>
                <GlucoseTrendChart points={points} meals={meals} domain={domain} />
                <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-xs text-gl-stone-600" aria-label="Chart key">
                  <LegendDot className="bg-gl-green" label="In range" />
                  <LegendDot className="bg-gl-amber" label="Above target" />
                  <LegendDot className="bg-gl-red" label="Low or very high" />
                  <li className="flex items-center gap-1.5">
                    <span aria-hidden="true" className="h-3 w-[3px] rounded-pill bg-gl-stone-500" />
                    Meal logged
                  </li>
                </ul>
              </>
            )}
          </CardSection>
        </Card>

        <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
          <Card padding="none" as="section" aria-labelledby="meal-risk-title" data-tour={mealsLoading ? undefined : "trends-risk"}>
            <CardHeader
              eyebrow="Meals"
              title={<span id="meal-risk-title">Meal risk by day</span>}
              description="Average risk score of the meals you logged each day. Lower is better."
            />
            <CardSection>
              {mealsLoading ? (
                <Skeleton className="h-56" />
              ) : mealsQ.error && !mealsQ.meals.length ? (
                <ErrorState variant="inline" message={mealsQ.error} onRetry={() => void mealsQ.refetch()} retrying={mealsQ.loading} />
              ) : dayRisk.length === 0 ? (
                <EmptyState
                  size="compact"
                  icon={<UtensilsCrossed />}
                  title={`No meals in the last ${days} days`}
                  description="Snap a photo of your next meal to see how it scores."
                  action={
                    <Link href="/patient/log" className={linkClass}>
                      Log a meal
                    </Link>
                  }
                />
              ) : (
                <>
                  <p className="mb-4 text-body text-gl-stone-600">
                    Average <span className="numeric font-semibold text-gl-ink">{Math.round(avgRisk ?? 0)}/100</span> ({riskLabel(avgRisk).toLowerCase()}).
                    {worstDay && riskBand(worstDay.avg) !== "low" && (
                      <> Your toughest day was {new Date(worstDay.t).toLocaleDateString("en-MY", { timeZone: "Asia/Kuala_Lumpur", weekday: "long", day: "numeric", month: "short" })}.</>
                    )}
                  </p>
                  <MealRiskChart days={dayRisk} />
                  <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-xs text-gl-stone-600" aria-label="Chart key">
                    <LegendDot className="bg-gl-green" label={`Low (under ${RISK_BAND_MODERATE})`} />
                    <LegendDot className="bg-gl-amber" label={`Moderate (${RISK_BAND_MODERATE}–${RISK_BAND_HIGH - 1})`} />
                    <LegendDot className="bg-gl-red" label={`High (${RISK_BAND_HIGH}+)`} />
                  </ul>
                </>
              )}
            </CardSection>
          </Card>

          {mealsLoading ? <Skeleton className="h-96" /> : <NutrientAveragesCard meals={meals} targets={targets} />}
        </div>

        <GlucoseInsightsCard
          eyebrow="Patterns"
          title="Foods and habits to watch"
          insights={insights.insights}
          loading={insights.loading}
          error={insights.error}
          onRetry={() => void insights.refetch()}
        />

        <p className="flex items-center gap-2 text-xs text-gl-stone-500">
          <Activity aria-hidden="true" className="h-3.5 w-3.5" />
          Targets follow the Malaysian Clinical Practice Guidelines for type 2 diabetes (MOH 2020).
        </p>
      </div>
    </>
  )
}

function LegendDot({ className, label }: { className: string; label: string }) {
  return (
    <li className="flex items-center gap-1.5">
      <span aria-hidden="true" className={`h-2.5 w-2.5 rounded-full ${className}`} />
      {label}
    </li>
  )
}

export default function PatientTrendsPage() {
  return (
    <PatientShell active="trends" pageTitle="Trends" title="Trends">
      <TrendsContent />
    </PatientShell>
  )
}
