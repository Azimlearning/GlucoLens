import { useId, useState } from "react"
import clsx from "clsx"
import { ArrowRightLeft, ChevronDown, Lightbulb, Pill } from "lucide-react"
import { TrafficLightBadge, TrafficLightDot } from "@/components/shared/TrafficLight"
import { NUTRIENT_LABELS } from "@/lib/constants"
import { asRecord, num } from "@/lib/normalize"
import { formatGrams, formatKcal, formatMg, formatNumber, formatTime, riskColor, titleCase } from "@/lib/format"
import type { Meal, MealItem, NutrientKey } from "@/lib/types"

const NUTRIENTS: NutrientKey[] = ["carbs", "gl", "sodium", "protein"]

/** Per-portion values for an item: the backend's `nutrition`, else per-100 g scaled by portion. */
function itemNutrition(item: MealItem) {
  const n = asRecord((item as unknown as Record<string, unknown>).nutrition)
  const per100 = item.nutrition_per_100g
  const scale = item.portion_g && per100 ? item.portion_g / 100 : null
  const pick = (key: "carbs_g" | "sodium_mg" | "calories_kcal" | "protein_g") =>
    num(n[key]) ?? (scale !== null && per100 ? per100[key] * scale : null)
  return {
    carbs: pick("carbs_g"),
    sodium: pick("sodium_mg"),
    kcal: pick("calories_kcal"),
    protein: pick("protein_g"),
    gl: num(n.glycemic_load) ?? num(n.gl) ?? (typeof item.gl === "number" ? item.gl : null),
  }
}

function RiskChip({ score }: { score: number | null }) {
  return (
    <span className={clsx("numeric inline-flex items-center rounded-pill border px-2 py-0.5 text-xs font-bold", riskColor(score))}>
      <span className="mr-1 font-semibold opacity-80">Risk</span>
      {score === null ? "—" : Math.round(score)}
    </span>
  )
}

export interface MealLogEntryProps {
  meal: Meal
}

/** One meal in the dietitian's log: summary row that expands to items, swaps and drug interactions. */
export function MealLogEntry({ meal }: MealLogEntryProps) {
  const [open, setOpen] = useState(false)
  const panelId = useId()
  const t = meal.nutrition_totals
  const swaps = [
    ...meal.applied_swaps.map((s) => ({ text: s, applied: true })),
    ...(meal.swap_suggestions ?? []).map((s) => ({ text: `${s.original} → ${s.swap}${s.reason ? ` (${s.reason})` : ""}`, applied: false })),
  ]
  const hasInteractions = meal.drug_interactions.length > 0

  return (
    <li className={clsx("rounded-md border bg-gl-bg-elev transition-shadow", open ? "border-gl-stone-200 shadow-gl-sm" : "border-gl-stone-100")}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-3 rounded-md px-4 py-3 text-left transition-colors hover:bg-gl-bg-sunk/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
      >
        <span className="numeric hidden w-16 shrink-0 text-xs font-semibold text-gl-stone-500 sm:block">{formatTime(meal.timestamp)}</span>
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 text-sm font-semibold text-gl-ink sm:block sm:truncate">{meal.name}</span>
          <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gl-stone-500">
            <span className="numeric font-semibold text-gl-stone-600 sm:hidden">{formatTime(meal.timestamp)}</span>
            {meal.meal_type !== "unspecified" && <span>{titleCase(meal.meal_type)}</span>}
            <span className="numeric">{formatKcal(t.calories_kcal)}</span>
            <span className="numeric">{formatGrams(t.carbs_g)} carbs</span>
            {hasInteractions && (
              <span className="inline-flex items-center gap-1 font-semibold text-gl-red-ink">
                <Pill aria-hidden="true" className="h-3.5 w-3.5" />
                Drug interaction
              </span>
            )}
          </span>
        </span>
        <span className="hidden items-center gap-1.5 sm:flex" aria-hidden="true">
          {NUTRIENTS.map((k) => (meal.traffic_light[k] ? <TrafficLightDot key={k} value={meal.traffic_light[k]} size="sm" /> : null))}
        </span>
        <TrafficLightBadge value={meal.traffic_light} className="hidden xs:inline-flex" />
        <RiskChip score={meal.risk_score} />
        <ChevronDown aria-hidden="true" className={clsx("h-4 w-4 shrink-0 text-gl-stone-400 transition-transform duration-fast", open && "rotate-180")} />
      </button>

      {open && (
        <div id={panelId} className="space-y-4 border-t border-gl-stone-100 px-4 py-4 motion-safe:animate-fade-in">
          {hasInteractions && (
            <div className="rounded-md border border-gl-red/25 bg-gl-red-soft/60 p-3">
              <p className="mb-1.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-gl-red-ink">
                <Pill aria-hidden="true" className="h-3.5 w-3.5" />
                Drug–food interactions
              </p>
              <ul className="space-y-1.5 text-sm text-gl-red-ink">
                {meal.drug_interactions.map((d, i) => (
                  <li key={i}>
                    <span className="font-semibold capitalize">{d.medication}</span>
                    {d.food && <> with <span className="font-semibold">{d.food}</span></>}
                    {d.severity && <span className="ml-1 text-xs uppercase">({d.severity})</span>}
                    {d.note && <span className="block text-gl-red-ink/90">{d.note}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex flex-wrap gap-1.5">
            {NUTRIENTS.map((k) =>
              meal.traffic_light[k] ? <TrafficLightBadge key={k} value={meal.traffic_light[k]} prefix={NUTRIENT_LABELS[k]} /> : null,
            )}
            {!NUTRIENTS.some((k) => meal.traffic_light[k]) && <TrafficLightBadge value={meal.traffic_light} prefix="Overall" />}
          </div>

          <dl className="grid grid-cols-3 gap-3 rounded-md bg-gl-bg-sunk px-3 py-2.5 text-xs sm:grid-cols-6">
            {[
              ["Energy", formatKcal(t.calories_kcal)],
              ["Carbs", formatGrams(t.carbs_g)],
              ["Protein", formatGrams(t.protein_g)],
              ["Fat", formatGrams(t.fat_g)],
              ["Sodium", formatMg(t.sodium_mg)],
              ["Glyc. load", formatNumber(t.glycemic_load)],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-gl-stone-500">{label}</dt>
                <dd className="numeric font-semibold text-gl-ink">{value}</dd>
              </div>
            ))}
          </dl>

          {meal.meal_items.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[28rem] text-left text-xs">
                <caption className="sr-only">Items in {meal.name}</caption>
                <thead>
                  <tr className="text-2xs uppercase tracking-wider text-gl-stone-500">
                    <th scope="col" className="pb-1.5 pr-3 font-semibold">Item</th>
                    <th scope="col" className="pb-1.5 pr-3 text-right font-semibold">Portion</th>
                    <th scope="col" className="pb-1.5 pr-3 text-right font-semibold">Carbs</th>
                    <th scope="col" className="pb-1.5 pr-3 text-right font-semibold">GL</th>
                    <th scope="col" className="pb-1.5 pr-3 text-right font-semibold">Sodium</th>
                    <th scope="col" className="pb-1.5 text-right font-semibold">Energy</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gl-stone-100">
                  {meal.meal_items.map((item, i) => {
                    const n = itemNutrition(item)
                    return (
                      <tr key={`${item.name}-${i}`}>
                        <td className="py-1.5 pr-3 font-medium capitalize text-gl-ink">
                          {item.name}
                          {item.allergens_triggered?.length ? (
                            <span className="ml-1.5 rounded-pill bg-gl-red-soft px-1.5 text-2xs font-semibold normal-case text-gl-red-ink">
                              Allergen: {item.allergens_triggered.join(", ")}
                            </span>
                          ) : null}
                        </td>
                        <td className="numeric py-1.5 pr-3 text-right text-gl-stone-600">{formatGrams(item.portion_g)}</td>
                        <td className="numeric py-1.5 pr-3 text-right text-gl-stone-600">{formatGrams(n.carbs)}</td>
                        <td className="numeric py-1.5 pr-3 text-right text-gl-stone-600">{formatNumber(n.gl, n.gl !== null && n.gl < 10 ? 1 : 0)}</td>
                        <td className="numeric py-1.5 pr-3 text-right text-gl-stone-600">{formatMg(n.sodium)}</td>
                        <td className="numeric py-1.5 text-right text-gl-stone-600">{formatKcal(n.kcal)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-xs text-gl-stone-500">No item breakdown was saved for this meal.</p>
          )}

          {(swaps.length > 0 || meal.recommendations.length > 0) && (
            <div className="grid gap-4 sm:grid-cols-2">
              {swaps.length > 0 && (
                <div>
                  <p className="mb-1.5 flex items-center gap-1.5 text-2xs font-semibold uppercase tracking-wider text-gl-stone-500">
                    <ArrowRightLeft aria-hidden="true" className="h-3.5 w-3.5" />
                    Swaps
                  </p>
                  <ul className="space-y-1 text-sm text-gl-stone-600">
                    {swaps.map((s, i) => (
                      <li key={i}>
                        {s.text}
                        {s.applied && <span className="ml-1.5 rounded-pill bg-gl-green-soft px-1.5 text-2xs font-semibold text-gl-green-ink">Applied</span>}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {meal.recommendations.length > 0 && (
                <div>
                  <p className="mb-1.5 flex items-center gap-1.5 text-2xs font-semibold uppercase tracking-wider text-gl-stone-500">
                    <Lightbulb aria-hidden="true" className="h-3.5 w-3.5" />
                    Recommendations shown to patient
                  </p>
                  <ul className="list-disc space-y-1 pl-4 text-sm text-gl-stone-600 marker:text-gl-stone-400">
                    {meal.recommendations.map((r, i) => <li key={i}>{r}</li>)}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </li>
  )
}
