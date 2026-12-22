import clsx from "clsx"
import { Card, CardHeader, CardSection } from "@/components/shared/Card"
import { AgentChip } from "@/components/shared/AgentChip"
import { formatNumber } from "@/lib/format"
import type { NutrientKey, RiskBreakdown } from "@/lib/types"
import { widthClass } from "./barWidth"

const ROWS: { key: NutrientKey; label: string; unit: string; shortfall?: boolean }[] = [
  { key: "gl", label: "Glycaemic load", unit: "" },
  { key: "carbs", label: "Carbohydrates", unit: "g" },
  { key: "sodium", label: "Sodium (salt)", unit: "mg" },
  { key: "protein", label: "Protein", unit: "g", shortfall: true },
]

export interface RiskBreakdownCardProps {
  breakdown?: RiskBreakdown
  riskScore: number
}

/** Explains the risk score: how many points each nutrient added and why. */
export function RiskBreakdownCard({ breakdown, riskScore }: RiskBreakdownCardProps) {
  const nutrients = breakdown?.nutrients ?? {}
  const rows = ROWS.filter((r) => nutrients[r.key])
  if (!rows.length) return null
  const maxPoints = Math.max(1, ...rows.map((r) => nutrients[r.key]?.points ?? 0))

  return (
    <Card padding="none" as="section">
      <CardHeader
        eyebrow="Why this score"
        title={`What makes up ${Math.round(riskScore)} points`}
        description={breakdown?.targets_source === "patient_profile" ? "Compared with the targets your dietitian set for you." : "Compared with the standard MOH per-meal targets."}
      />
      <CardSection>
        <ul className="space-y-4">
          {rows.map((r) => {
            const d = nutrients[r.key]!
            const over = d.delta_pct > 0
            const pct = Math.round(Math.abs(d.delta_pct))
            const status = r.shortfall
              ? over ? `${pct}% below the minimum` : "Meets your minimum"
              : over ? `${pct}% over target` : "Within target"
            return (
              <li key={r.key}>
                <div className="flex items-baseline justify-between gap-3">
                  <p className="text-[15px] font-semibold text-gl-ink">{r.label}</p>
                  <p className="numeric shrink-0 text-sm font-semibold text-gl-ink">
                    +{formatNumber(d.points, d.points % 1 ? 1 : 0)} <span className="font-medium text-gl-stone-500">pts</span>
                  </p>
                </div>
                <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-gl-stone-100" aria-hidden="true">
                  <div
                    className={clsx(
                      "h-full rounded-full",
                      d.points === 0 ? "w-0" : over ? "bg-gl-red" : "bg-gl-green",
                      // width in 10% steps keeps this Tailwind-only
                      widthClass(d.points / maxPoints),
                    )}
                  />
                </div>
                <p className={clsx("mt-1 text-sm", over ? "text-gl-red-ink" : "text-gl-green-ink")}>
                  {formatNumber(d.value, d.value % 1 ? 1 : 0)}{r.unit} vs {r.shortfall ? "minimum " : "target "}
                  {formatNumber(d.target, d.target % 1 ? 1 : 0)}{r.unit} · {status}
                </p>
              </li>
            )
          })}
        </ul>
        <AgentChip agent="clinical" className="mt-5" />
      </CardSection>
    </Card>
  )
}

