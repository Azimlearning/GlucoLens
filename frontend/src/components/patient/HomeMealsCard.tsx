import Link from "next/link"
import { ArrowRight, Camera, UtensilsCrossed } from "lucide-react"
import { Card, CardHeader, CardSection } from "@/components/shared/Card"
import { EmptyState } from "@/components/shared/EmptyState"
import { Skeleton } from "@/components/shared/Skeleton"
import { dayKey, formatDayLabel } from "@/lib/format"
import { byNewest } from "@/lib/normalize"
import type { Meal } from "@/lib/types"
import { MealSummaryRow } from "./MealSummaryRow"

export interface HomeMealsCardProps {
  meals: Meal[]
  loading: boolean
  /** The summary failed to load (the page shows the retry). */
  unavailable?: boolean
}

const linkClass =
  "inline-flex items-center gap-1 rounded-pill text-sm font-semibold text-brand-700 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"

/** Today's meals with their risk; if nothing is logged today, the most recent day instead. */
export function HomeMealsCard({ meals, loading, unavailable }: HomeMealsCardProps) {
  const sorted = [...meals].sort(byNewest)
  const today = dayKey(new Date())
  const todays = sorted.filter((m) => dayKey(m.timestamp) === today)
  const latestDay = sorted[0] ? dayKey(sorted[0].timestamp) : ""
  const showing = todays.length ? todays : sorted.filter((m) => dayKey(m.timestamp) === latestDay)
  const label = todays.length ? "Today" : sorted[0] ? formatDayLabel(sorted[0].timestamp) : "Today"
  const scored = showing.filter((m) => typeof m.risk_score === "number")
  const avgRisk = scored.length ? Math.round(scored.reduce((s, m) => s + (m.risk_score ?? 0), 0) / scored.length) : null

  return (
    <Card padding="none" as="section">
      <CardHeader
        eyebrow={`Meals · ${label}`}
        title={todays.length ? `${todays.length} meal${todays.length === 1 ? "" : "s"} today` : unavailable ? "Your meals" : "Nothing logged today yet"}
        description={avgRisk !== null ? `Average meal risk: ${avgRisk} out of 100.` : undefined}
        action={<Link href="/patient/history" className={linkClass}>All meals <ArrowRight aria-hidden="true" className="h-4 w-4" /></Link>}
      />
      <CardSection>
        {loading && !meals.length ? (
          <div className="space-y-4">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex items-center gap-3">
                <Skeleton circle className="h-10 w-10" />
                <Skeleton lines={2} className="flex-1" />
              </div>
            ))}
          </div>
        ) : unavailable && !meals.length ? (
          <p className="text-body text-gl-stone-600">Your meals couldn&apos;t be loaded just now. Use Retry at the top of the page.</p>
        ) : showing.length === 0 ? (
          <EmptyState
            size="compact"
            icon={<UtensilsCrossed />}
            title="No meals yet"
            description="Snap your next plate and we'll check it against your targets."
            action={<Link href="/patient/log" className={linkClass}><Camera aria-hidden="true" className="h-4 w-4" /> Log a meal</Link>}
          />
        ) : (
          <>
            {!todays.length && <p className="mb-3 text-sm text-gl-stone-500">Your last logged day:</p>}
            <ul className="divide-y divide-gl-stone-100">
              {showing.map((m) => (
                <li key={m.meal_id} className="py-3 first:pt-0 last:pb-0">
                  <MealSummaryRow meal={m} />
                </li>
              ))}
            </ul>
          </>
        )}
      </CardSection>
    </Card>
  )
}
