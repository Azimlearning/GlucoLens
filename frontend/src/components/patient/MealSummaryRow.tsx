import clsx from "clsx"
import { Cookie, Moon, Sun, Sunrise, UtensilsCrossed } from "lucide-react"
import { formatKcal, formatTime, riskBand, riskLabel, titleCase } from "@/lib/format"
import type { Meal, MealType } from "@/lib/types"

export const MEAL_TYPE_ICON: Record<MealType, typeof Sun> = {
  breakfast: Sunrise,
  lunch: Sun,
  dinner: Moon,
  snack: Cookie,
  unspecified: UtensilsCrossed,
}

const RISK_CHIP = {
  low: "bg-gl-green-soft text-gl-green-ink",
  moderate: "bg-gl-amber-soft text-gl-amber-ink",
  high: "bg-gl-red-soft text-gl-red-ink",
} as const

const RISK_BAR = { low: "bg-gl-green", moderate: "bg-gl-amber", high: "bg-gl-red" } as const

/** Meal line: type icon, name, time · kcal, and a risk chip with its score (text, not colour alone). */
export function MealSummaryRow({ meal, className }: { meal: Meal; className?: string }) {
  const Icon = MEAL_TYPE_ICON[meal.meal_type] ?? UtensilsCrossed
  const band = riskBand(meal.risk_score)
  return (
    <div className={clsx("relative flex min-w-0 items-center gap-3", className)}>
      <span aria-hidden="true" className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gl-bg-sunk text-gl-stone-600">
        <Icon className="h-[18px] w-[18px]" />
        {band && <span className={clsx("absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full ring-2 ring-gl-bg-elev", RISK_BAR[band])} />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] font-semibold text-gl-ink">{meal.name}</p>
        <p className="truncate text-xs text-gl-stone-500">
          {meal.meal_type !== "unspecified" ? `${titleCase(meal.meal_type)} · ` : ""}
          {formatTime(meal.timestamp)} · {formatKcal(meal.calories)}
        </p>
      </div>
      <span className={clsx("numeric shrink-0 rounded-pill px-2.5 py-1 text-xs font-semibold", band ? RISK_CHIP[band] : "bg-gl-stone-50 text-gl-stone-600")}>
        {band ? `${riskLabel(meal.risk_score)} · ${Math.round(meal.risk_score ?? 0)}` : "Unscored"}
      </span>
    </div>
  )
}
