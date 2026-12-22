import { useMemo, useState } from "react"
import { Utensils } from "lucide-react"
import { Card, CardHeader, CardSection } from "@/components/shared/Card"
import { SegmentedControl } from "@/components/shared/SegmentedControl"
import { Skeleton } from "@/components/shared/Skeleton"
import { EmptyState } from "@/components/shared/EmptyState"
import { ErrorState } from "@/components/shared/ErrorState"
import { dayKey, formatDayLabel } from "@/lib/format"
import type { Meal, TrafficLightBand } from "@/lib/types"
import { MealLogEntry } from "./MealLogEntry"

type Filter = "all" | TrafficLightBand | "interactions"

export interface MealLogProps {
  meals: Meal[]
  loading: boolean
  error: string | null
  onRetry: () => void
  /** Window the meals were fetched for, e.g. 30 (shown in copy). */
  days: number
}

/** Meal log grouped by day, filterable by traffic light; each meal expands to its breakdown. */
export function MealLog({ meals, loading, error, onRetry, days }: MealLogProps) {
  const [filter, setFilter] = useState<Filter>("all")

  const counts = useMemo(() => {
    const c = { all: meals.length, red: 0, amber: 0, green: 0, interactions: 0 }
    meals.forEach((m) => {
      const b = m.traffic_light.overall
      if (b) c[b]++
      if (m.drug_interactions.length) c.interactions++
    })
    return c
  }, [meals])

  const groups = useMemo(() => {
    const shown = meals
      .filter((m) =>
        filter === "all" ? true : filter === "interactions" ? m.drug_interactions.length > 0 : m.traffic_light.overall === filter,
      )
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
    const out: { key: string; label: string; meals: Meal[] }[] = []
    for (const m of shown) {
      const key = dayKey(m.timestamp)
      const last = out[out.length - 1]
      if (last && last.key === key) last.meals.push(m)
      else out.push({ key, label: formatDayLabel(m.timestamp), meals: [m] })
    }
    return out
  }, [meals, filter])

  const options: { value: Filter; label: string }[] = [
    { value: "all", label: `All ${counts.all}` },
    { value: "red", label: `Over ${counts.red}` },
    { value: "amber", label: `Watch ${counts.amber}` },
    { value: "green", label: `On target ${counts.green}` },
    ...(counts.interactions ? [{ value: "interactions" as const, label: `Drug interactions ${counts.interactions}` }] : []),
  ]

  return (
    <Card padding="none" as="section" aria-labelledby="meal-log-title">
      <CardHeader
        as="h3"
        title={<span id="meal-log-title">Meal log</span>}
        description={`Last ${days} days, newest first. Select a meal for items, swaps and interactions.`}
      />
      <CardSection>
        {loading && meals.length === 0 ? (
          <div className="space-y-2">
            {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-14 w-full" />)}
          </div>
        ) : error && meals.length === 0 ? (
          <ErrorState variant="inline" title="Couldn't load meals" message={error} onRetry={onRetry} retrying={loading} />
        ) : meals.length === 0 ? (
          <EmptyState size="compact" icon={<Utensils />} title={`No meals logged in the last ${days} days`} description="Meals the patient logs will appear here with their traffic lights and risk." />
        ) : (
          <>
            <div className="mb-4 overflow-x-auto pb-1">
              <SegmentedControl label="Filter meals by traffic light" size="sm" options={options} value={filter} onChange={setFilter} />
            </div>
            {groups.length === 0 ? (
              <EmptyState size="compact" icon={<Utensils />} title="No meals match this filter" />
            ) : (
              <div className="space-y-5">
                {groups.map((g) => (
                  <section key={g.key} aria-label={g.label}>
                    <h4 className="mb-2 flex items-center gap-2 text-2xs font-semibold uppercase tracking-wider text-gl-stone-500">
                      {g.label}
                      <span className="h-px flex-1 bg-gl-stone-100" aria-hidden="true" />
                      <span className="numeric font-medium normal-case tracking-normal">{g.meals.length} {g.meals.length === 1 ? "meal" : "meals"}</span>
                    </h4>
                    <ul className="space-y-2">
                      {g.meals.map((m) => <MealLogEntry key={m.meal_id || m.timestamp} meal={m} />)}
                    </ul>
                  </section>
                ))}
              </div>
            )}
          </>
        )}
      </CardSection>
    </Card>
  )
}
