import clsx from "clsx"
import { CircleHelp, Database, RotateCcw, Trash2, TriangleAlert } from "lucide-react"
import { Badge } from "@/components/shared/Badge"
import { Button } from "@/components/shared/Button"
import { SegmentedControl } from "@/components/shared/SegmentedControl"
import { formatGrams, formatMg, formatNumber, titleCase } from "@/lib/format"
import { itemGlycemicLoad, itemNutrition } from "./mealMath"
import type { MealItem } from "@/lib/types"

const PORTION_STEPS = [
  { value: "0.5", label: "Half" },
  { value: "0.75", label: "Less" },
  { value: "1", label: "As shown" },
  { value: "1.5", label: "More" },
  { value: "2", label: "Double" },
] as const

type Step = (typeof PORTION_STEPS)[number]["value"]

export interface MealItemCardProps {
  item: MealItem
  /** Multiplier of the analysed portion (1 = as analysed). */
  multiplier: number
  onMultiplier: (m: number) => void
  kept: boolean
  onKeep: (keep: boolean) => void
  /** The patient answered the "is this right?" prompt. */
  confirmed: boolean
  onConfirm: () => void
  disabled?: boolean
}

function sourceLabel(item: MealItem): string {
  const m = item.match
  if (!m?.source) return "Estimated values"
  if (m.source === "myfcd") return `Malaysian food database${m.matched_name && m.matched_name.toLowerCase() !== item.name.toLowerCase() ? ` · ${m.matched_name}` : ""}`
  if (m.source === "llm_estimate") return "AI estimate"
  if (m.source === "fallback") return "Rough estimate"
  return titleCase(m.source)
}

/** One detected food: portion editor, "is this right?" prompt, allergen flag and per-portion nutrition. */
export function MealItemCard({ item, multiplier, onMultiplier, kept, onKeep, confirmed, onConfirm, disabled }: MealItemCardProps) {
  const basePortion = item.portion_g ?? 0
  const portion = Math.round(basePortion * multiplier)
  const nut = itemNutrition(item, portion)
  const gl = itemGlycemicLoad(item, portion)
  const allergens = item.allergens_triggered ?? []
  const confidence = typeof item.confidence === "number" ? Math.round(item.confidence * 100) : null
  const askConfirm = item.needs_user_confirmation && !confirmed && kept

  if (!kept) {
    return (
      <li className="flex items-center gap-3 rounded-md border border-dashed border-gl-stone-200 bg-gl-bg-sunk/60 px-4 py-3">
        <p className="min-w-0 flex-1 truncate text-sm text-gl-stone-500">
          <span className="line-through">{titleCase(item.name)}</span> · not counted
        </p>
        <Button size="sm" variant="ghost" leftIcon={<RotateCcw />} onClick={() => onKeep(true)} disabled={disabled}>
          Add back
        </Button>
      </li>
    )
  }

  const stats = [
    { label: "Energy", value: formatNumber(nut.calories_kcal), unit: "kcal" },
    { label: "Carbs", value: formatGrams(nut.carbs_g), unit: "" },
    { label: "Protein", value: formatGrams(nut.protein_g), unit: "" },
    { label: "Fat", value: formatGrams(nut.fat_g), unit: "" },
    { label: "Sodium", value: formatMg(nut.sodium_mg), unit: "" },
    { label: "Glycaemic load", value: formatNumber(gl, 1), unit: "" },
  ]

  return (
    <li className={clsx("rounded-md border bg-gl-bg-elev p-4 shadow-gl-sm sm:p-5", allergens.length ? "border-gl-red/30" : "border-gl-stone-100")}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h4 className="font-display text-lg font-semibold leading-tight text-gl-ink">{titleCase(item.name)}</h4>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gl-stone-500">
            {item.parent_dish && <span>Part of {titleCase(item.parent_dish)} ·</span>}
            <span className="numeric font-semibold text-gl-ink-soft">{portion} g</span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1">
              <Database aria-hidden="true" className="h-3.5 w-3.5" />
              {sourceLabel(item)}
            </span>
            {confidence !== null && <span>· {confidence}% sure</span>}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onKeep(false)}
          disabled={disabled}
          aria-label={`Remove ${item.name} from this meal`}
          title="Not in my meal"
          className="-mr-1 -mt-1 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-pill text-gl-stone-500 transition-colors hover:bg-gl-red-soft hover:text-gl-red-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-50"
        >
          <Trash2 aria-hidden="true" className="h-[18px] w-[18px]" />
        </button>
      </div>

      {askConfirm && (
        <div className="mt-3 rounded-md border border-gl-amber/30 bg-gl-amber-soft/60 p-3.5">
          <p className="flex items-start gap-2 text-sm font-semibold text-gl-amber-ink">
            <CircleHelp aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
            {item.prompt_to_user || `We're not fully sure this is ${titleCase(item.name)}. Is it in your meal?`}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" variant="ink" onClick={onConfirm} disabled={disabled}>Yes, that&apos;s right</Button>
            <Button size="sm" variant="secondary" onClick={() => onKeep(false)} disabled={disabled}>No, remove it</Button>
          </div>
        </div>
      )}

      {allergens.length > 0 && (
        <p role="note" className="mt-3 flex items-start gap-2 rounded-md bg-gl-red-soft px-3.5 py-2.5 text-sm font-semibold text-gl-red-ink">
          <TriangleAlert aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
          Contains your allergen: {allergens.map(titleCase).join(", ")}
        </p>
      )}

      <div className="mt-4">
        <p className="mb-2 text-sm font-semibold text-gl-ink-soft">How much did you eat?</p>
        <SegmentedControl<Step>
          label={`Portion of ${item.name}`}
          size="sm"
          fullWidth
          options={PORTION_STEPS.map((s) => ({ value: s.value, label: s.label, disabled }))}
          value={(PORTION_STEPS.find((s) => Number(s.value) === multiplier)?.value ?? "1") as Step}
          onChange={(v) => onMultiplier(Number(v))}
        />
      </div>

      <dl className="mt-4 grid grid-cols-3 gap-x-3 gap-y-3 border-t border-gl-stone-100 pt-4">
        {stats.map((s) => (
          <div key={s.label} className="min-w-0">
            <dt className="truncate text-2xs font-semibold uppercase tracking-wider text-gl-stone-500">{s.label}</dt>
            <dd className="numeric mt-0.5 text-[15px] font-semibold text-gl-ink">
              {s.value}
              {s.unit && <span className="ml-0.5 text-xs font-medium text-gl-stone-500">{s.unit}</span>}
            </dd>
          </div>
        ))}
      </dl>
      {typeof item.gi === "number" && item.gi > 0 && (
        <Badge variant="outline" className="mt-3">Glycaemic index {item.gi}</Badge>
      )}
    </li>
  )
}
