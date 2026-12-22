import { useId, useState } from "react"
import clsx from "clsx"
import { Check, ChevronDown, Lightbulb, Trash2 } from "lucide-react"
import { Button } from "@/components/shared/Button"
import { TrafficLightBadge } from "@/components/shared/TrafficLight"
import { formatDateTime, formatNumber } from "@/lib/format"
import { NUTRIENT_LABELS } from "@/lib/constants"
import type { Meal, NutrientKey } from "@/lib/types"
import { DrugInteractionsCard } from "./DrugInteractionsCard"
import { MealSummaryRow } from "./MealSummaryRow"
import { itemNutrition } from "./mealMath"

const LIGHT_KEYS: NutrientKey[] = ["carbs", "gl", "sodium", "protein"]

export interface MealHistoryItemProps {
  meal: Meal
  onDelete: (meal: Meal) => void
}

/** One meal in History: summary row as a disclosure button, details (medicine check first) when open. */
export function MealHistoryItem({ meal, onDelete }: MealHistoryItemProps) {
  const [open, setOpen] = useState(false)
  const panelId = useId()
  const t = meal.nutrition_totals
  const items = meal.meal_items

  return (
    <li className="overflow-hidden rounded-lg border border-gl-stone-100 bg-gl-bg-elev shadow-gl-sm">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-gl-bg-sunk/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500 sm:px-5"
      >
        <MealSummaryRow meal={meal} className="flex-1" />
        <ChevronDown aria-hidden="true" className={clsx("h-5 w-5 shrink-0 text-gl-stone-500 transition-transform motion-reduce:transition-none", open && "rotate-180")} />
        <span className="sr-only">{open ? "Hide details" : "Show details"}</span>
      </button>

      {open && (
        <div id={panelId} className="space-y-5 border-t border-gl-stone-100 px-4 py-5 sm:px-5">
          {meal.drug_interactions.length > 0 && <DrugInteractionsCard interactions={meal.drug_interactions} />}

          <div className="flex flex-wrap gap-2">
            {LIGHT_KEYS.filter((k) => meal.traffic_light[k]).map((k) => (
              <TrafficLightBadge key={k} value={meal.traffic_light[k]} prefix={NUTRIENT_LABELS[k]} />
            ))}
          </div>

          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Stat label="Energy" value={`${formatNumber(t.calories_kcal)} kcal`} />
            <Stat label="Carbs" value={`${formatNumber(t.carbs_g)} g`} />
            <Stat label="Glycaemic load" value={formatNumber(t.glycemic_load)} />
            <Stat label="Protein" value={`${formatNumber(t.protein_g)} g`} />
            <Stat label="Fat" value={`${formatNumber(t.fat_g)} g`} />
            <Stat label="Sodium" value={`${formatNumber(t.sodium_mg)} mg`} />
          </dl>

          {items.length > 0 && (
            <div>
              <h3 className="eyebrow mb-2">On the plate</h3>
              <ul className="divide-y divide-gl-stone-100 rounded-md border border-gl-stone-100">
                {items.map((item, i) => {
                  const n = itemNutrition(item, item.portion_g)
                  return (
                    <li key={`${item.name}-${i}`} className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm">
                      <span className="min-w-0">
                        <span className="block truncate font-medium text-gl-ink">{item.name}</span>
                        {item.portion_g ? <span className="text-xs text-gl-stone-500">{Math.round(item.portion_g)} g</span> : null}
                      </span>
                      <span className="numeric shrink-0 text-right text-xs text-gl-stone-600">
                        {formatNumber(n.calories_kcal)} kcal · {formatNumber(n.carbs_g)} g carbs
                      </span>
                    </li>
                  )
                })}
              </ul>
            </div>
          )}

          {meal.applied_swaps.length > 0 && (
            <div>
              <h3 className="eyebrow mb-2">Changes you made</h3>
              <ul className="space-y-1.5">
                {meal.applied_swaps.map((s) => (
                  <li key={s} className="flex gap-2 text-sm text-gl-ink">
                    <Check aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-gl-green" />
                    {s}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {meal.recommendations.length > 0 && (
            <div>
              <h3 className="eyebrow mb-2">Tips for next time</h3>
              <ul className="space-y-1.5">
                {meal.recommendations.map((r) => (
                  <li key={r} className="flex gap-2 text-sm text-gl-stone-600">
                    <Lightbulb aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
                    {r}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gl-stone-100 pt-4">
            <p className="text-xs text-gl-stone-500">Logged {formatDateTime(meal.timestamp)}</p>
            <Button variant="ghost" size="sm" leftIcon={<Trash2 />} onClick={() => onDelete(meal)} className="text-gl-red-ink hover:bg-gl-red-soft/60">
              Delete meal
            </Button>
          </div>
        </div>
      )}
    </li>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md bg-gl-bg-sunk px-3 py-2.5">
      <dt className="text-xs text-gl-stone-500">{label}</dt>
      <dd className="numeric text-[15px] font-semibold text-gl-ink">{value}</dd>
    </div>
  )
}
