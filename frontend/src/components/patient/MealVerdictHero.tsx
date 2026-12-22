/* eslint-disable @next/next/no-img-element -- local blob: preview, not an optimisable remote image */
import { Card } from "@/components/shared/Card"
import { RiskGauge } from "@/components/shared/RiskGauge"
import { TrafficLightBadge } from "@/components/shared/TrafficLight"
import { NUTRIENT_LABELS } from "@/lib/constants"
import { riskBand, titleCase } from "@/lib/format"
import type { LocalCandidate, NutrientKey } from "@/lib/types"

const VERDICT: Record<"low" | "moderate" | "high", { title: string; body: string }> = {
  low: { title: "A steady choice for your blood sugar", body: "This plate fits your targets well. Enjoy it." },
  moderate: { title: "Okay, with a few things to watch", body: "Small changes below can bring this meal closer to your targets." },
  high: { title: "This meal may push your blood sugar up", body: "See what's driving it and try one of the swaps below." },
}

const NUTRIENTS: NutrientKey[] = ["carbs", "gl", "sodium", "protein"]

export interface MealVerdictHeroProps {
  name: string
  mealType: string
  riskScore: number
  trafficLight: Record<string, string>
  previewUrl?: string | null
  /** vision recognition_method, e.g. "gpt4v", "local_model", "gpt4v+local". */
  recognitionMethod?: string
  /** On-device classifier suggestions; the top one is shown as a small secondary line. */
  localCandidates?: LocalCandidate[]
}

const METHOD_LABELS: Record<string, string> = {
  gpt4v: "AI photo recognition",
  "gpt4v+tavily": "AI photo recognition + web check",
  mydietcam: "MyDietCam model",
  local_model: "On-device model",
  "gpt4v+local": "AI + on-device model",
}

/** Human label for a recognition method; raw value for anything unknown; null for no/failed recognition. */
export function recognitionLabel(method?: string): string | null {
  if (!method || method === "error" || method === "no_input") return null
  return METHOD_LABELS[method] ?? method
}

/** The bold "ink" verdict that opens a meal result: photo, risk dial, plain-language verdict, traffic lights. */
export function MealVerdictHero({ name, mealType, riskScore, trafficLight, previewUrl, recognitionMethod, localCandidates }: MealVerdictHeroProps) {
  const method = recognitionLabel(recognitionMethod)
  const local = (localCandidates ?? []).find((c) => c && typeof c.name === "string" && c.name && Number.isFinite(c.confidence))
  const band = riskBand(riskScore) ?? "low"
  const v = VERDICT[band]
  return (
    <Card variant="ink" padding="none" as="section" aria-label="Meal verdict">
      <div className="relative grid gap-6 p-5 sm:p-7 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
        <div className="flex min-w-0 items-start gap-4">
          {previewUrl && (
            <img
              src={previewUrl}
              alt="Your meal photo"
              className="h-20 w-20 shrink-0 rounded-md object-cover ring-2 ring-white/10 sm:h-24 sm:w-24"
            />
          )}
          <div className="min-w-0">
            <p className="eyebrow !text-gl-stone-300">{titleCase(mealType)} · Analysis</p>
            <h2 className="mt-1 font-display text-h3 font-semibold leading-tight text-gl-bg sm:text-h2">{name}</h2>
            <p className="mt-3 text-body-lg font-semibold text-brand-300">{v.title}</p>
            <p className="mt-1 text-sm text-gl-stone-200">{v.body}</p>
            {method && <p className="mt-2 text-xs text-gl-stone-300">Recognised by: {method}</p>}
            {local && (
              <p className="mt-0.5 text-xs text-gl-stone-300">
                On-device model also suggested: {titleCase(local.name)} (
                <span className="numeric">{Math.round(local.confidence <= 1 ? local.confidence * 100 : local.confidence)}%</span>)
              </p>
            )}
          </div>
        </div>
        <div className="flex justify-center md:justify-end">
          <RiskGauge score={riskScore} size="lg" inverted />
        </div>
      </div>
      <div className="relative border-t border-gl-ink-line px-5 py-4 sm:px-7">
        <p className="sr-only">Traffic lights for this meal</p>
        <ul className="flex flex-wrap gap-2">
          {NUTRIENTS.filter((k) => trafficLight[k]).map((k) => (
            <li key={k}>
              <TrafficLightBadge value={trafficLight[k]} prefix={NUTRIENT_LABELS[k]} size="md" />
            </li>
          ))}
        </ul>
      </div>
    </Card>
  )
}
