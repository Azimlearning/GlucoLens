import clsx from "clsx"
import { Scale } from "lucide-react"
import { Card, CardHeader, CardSection } from "@/components/shared/Card"
import { EmptyState } from "@/components/shared/EmptyState"
import { formatNumber } from "@/lib/format"
import type { ClinicalTargets, Meal } from "@/lib/types"
import { widthClass } from "./barWidth"

type Kind = "max" | "min"

interface Row {
  key: string
  label: string
  unit: string
  value: number
  target: number
  kind: Kind
  digits: number
}

type Tone = "green" | "amber" | "red"

const BAR: Record<Tone, string> = { green: "bg-gl-green", amber: "bg-gl-amber", red: "bg-gl-red" }
const TEXT: Record<Tone, string> = { green: "text-gl-green-ink", amber: "text-gl-amber-ink", red: "text-gl-red-ink" }

function assess(row: Row): { tone: Tone; words: string } {
  const ratio = row.target > 0 ? row.value / row.target : 0
  if (row.kind === "max") {
    if (ratio <= 1) return { tone: "green", words: "Within your target" }
    const over = Math.round((ratio - 1) * 100)
    return { tone: ratio <= 1.2 ? "amber" : "red", words: `${over}% over your target` }
  }
  if (ratio >= 1) return { tone: "green", words: "Meeting your target" }
  return { tone: ratio >= 0.75 ? "amber" : "red", words: "Below your minimum" }
}

function average(meals: Meal[], pick: (m: Meal) => number | undefined): number {
  const vals = meals.map(pick).filter((v): v is number => typeof v === "number" && Number.isFinite(v))
  return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0
}

/** Average per-meal nutrients against the patient's per-meal targets (bar scale = 1.5 × target, target marked at ⅔). */
export function NutrientAveragesCard({ meals, targets }: { meals: Meal[]; targets: ClinicalTargets }) {
  const rows: Row[] = [
    { key: "carbs", label: "Carbohydrates", unit: "g", value: average(meals, (m) => m.nutrition_totals?.carbs_g), target: targets.carbs_g_per_meal, kind: "max", digits: 0 },
    { key: "gl", label: "Glycaemic load", unit: "", value: average(meals, (m) => m.nutrition_totals?.glycemic_load), target: targets.glycemic_load_per_meal, kind: "max", digits: 0 },
    { key: "sodium", label: "Sodium", unit: "mg", value: average(meals, (m) => m.nutrition_totals?.sodium_mg), target: targets.sodium_mg_per_meal, kind: "max", digits: 0 },
    { key: "protein", label: "Protein", unit: "g", value: average(meals, (m) => m.nutrition_totals?.protein_g), target: targets.protein_g_per_meal_min, kind: "min", digits: 0 },
  ]

  return (
    <Card padding="none" as="section">
      <CardHeader eyebrow="Per meal, on average" title="Your plate vs your targets" description={meals.length ? `Based on ${meals.length} meal${meals.length === 1 ? "" : "s"} in this period.` : undefined} />
      <CardSection>
        {meals.length === 0 ? (
          <EmptyState size="compact" icon={<Scale />} title="No meals in this period" description="Log a meal photo and your averages will show here." />
        ) : (
          <ul className="space-y-5">
            {rows.map((row) => {
              const { tone, words } = assess(row)
              const unit = row.unit ? ` ${row.unit}` : ""
              return (
                <li key={row.key}>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                    <span className="text-[15px] font-semibold text-gl-ink">{row.label}</span>
                    <span className="numeric text-sm text-gl-stone-600">
                      <span className="font-semibold text-gl-ink">{formatNumber(row.value, row.digits)}{unit}</span>
                      {" · "}
                      {row.kind === "max" ? "target ≤ " : "aim ≥ "}
                      {formatNumber(row.target, row.digits)}
                      {unit}
                    </span>
                  </div>
                  <div className="relative mt-2 h-2.5 rounded-pill bg-gl-bg-sunk">
                    <div className={clsx("h-full rounded-pill", BAR[tone], widthClass(Math.min(1, row.value / (row.target * 1.5 || 1))))} />
                    <span aria-hidden="true" className="absolute -top-1 left-2/3 h-[1.125rem] w-0.5 rounded-pill bg-gl-ink" />
                  </div>
                  <p className={clsx("mt-1.5 text-sm font-medium", TEXT[tone])}>{words}</p>
                </li>
              )
            })}
          </ul>
        )}
        {meals.length > 0 && (
          <p className="mt-5 flex items-center gap-2 text-xs text-gl-stone-500">
            <span aria-hidden="true" className="inline-block h-3 w-0.5 rounded-pill bg-gl-ink" />
            The black tick marks your target.
          </p>
        )}
      </CardSection>
    </Card>
  )
}
