import clsx from "clsx"
import { Card, CardHeader, CardSection } from "@/components/shared/Card"
import { Badge } from "@/components/shared/Badge"
import { AgentChip } from "@/components/shared/AgentChip"
import { formatNumber } from "@/lib/format"
import type { NutritionTotals } from "@/lib/types"

export interface MealTargets {
  carbs?: number
  gl?: number
  sodium?: number
  protein?: number
}

export interface MealTotalsCardProps {
  totals: NutritionTotals
  targets: MealTargets
  /** The patient changed portions or removed items since the analysis. */
  adjusted?: boolean
  title?: string
  description?: string
}

interface Row {
  label: string
  value: number
  unit: string
  target?: number
  /** "max" = stay under, "min" = reach at least */
  kind?: "max" | "min"
  digits?: number
}

/** Meal totals for what the patient actually ate, each against its per-meal target. */
export function MealTotalsCard({ totals, targets, adjusted, title = "What you're eating", description = "Totals for the foods and portions above." }: MealTotalsCardProps) {
  const rows: Row[] = [
    { label: "Carbohydrates", value: totals.carbs_g, unit: "g", target: targets.carbs, kind: "max" },
    { label: "Glycaemic load", value: totals.glycemic_load, unit: "", target: targets.gl, kind: "max", digits: 1 },
    { label: "Sodium", value: totals.sodium_mg, unit: "mg", target: targets.sodium, kind: "max" },
    { label: "Protein", value: totals.protein_g, unit: "g", target: targets.protein, kind: "min" },
    { label: "Energy", value: totals.calories_kcal, unit: "kcal" },
    { label: "Fat", value: totals.fat_g, unit: "g" },
  ]
  return (
    <Card padding="none" as="section">
      <CardHeader
        eyebrow="Meal totals"
        title={title}
        description={description}
        action={adjusted ? <Badge variant="brand">Adjusted</Badge> : undefined}
      />
      <CardSection>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {rows.map((r) => {
            const hasTarget = typeof r.target === "number" && r.target > 0
            const ok = hasTarget ? (r.kind === "min" ? r.value >= r.target! : r.value <= r.target!) : true
            return (
              <div key={r.label} className="rounded-md border border-gl-stone-100 bg-gl-bg-sunk/50 p-3.5">
                <dt className="text-2xs font-semibold uppercase tracking-wider text-gl-stone-500">{r.label}</dt>
                <dd className="mt-1">
                  <span className="numeric font-display text-metric-sm font-semibold text-gl-ink">{formatNumber(r.value, r.digits ?? 0)}</span>
                  {r.unit && <span className="ml-1 text-sm text-gl-stone-500">{r.unit}</span>}
                  {hasTarget && (
                    <span className={clsx("mt-1 block text-xs font-semibold", ok ? "text-gl-green-ink" : "text-gl-red-ink")}>
                      {r.kind === "min" ? "Aim for at least" : "Target up to"} {formatNumber(r.target, r.digits ?? 0)}{r.unit}
                      <span className="sr-only">{ok ? " — on target" : " — off target"}</span>
                    </span>
                  )}
                </dd>
              </div>
            )
          })}
        </dl>
        {adjusted && (
          <p className="mt-4 text-xs text-gl-stone-500">
            The risk score above is for the portions in your photo. When you save, it is recalculated from these adjusted portions, and those are checked for alerts.
          </p>
        )}
        <AgentChip agent="nutrition" className="mt-4" />
      </CardSection>
    </Card>
  )
}
