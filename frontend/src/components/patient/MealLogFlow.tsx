/* eslint-disable @next/next/no-img-element -- local blob: previews */
import { useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { CircleCheck, Cookie, ImageOff, Moon, RefreshCw, Sun, Sunrise, Trash2, UtensilsCrossed } from "lucide-react"
import { AgentPipeline } from "@/components/shared/AgentPipeline"
import { Button } from "@/components/shared/Button"
import { Card, CardHeader, CardSection } from "@/components/shared/Card"
import { RiskGauge } from "@/components/shared/RiskGauge"
import { TrafficLightBadge } from "@/components/shared/TrafficLight"
import { PIPELINES } from "@/constants/agents"
import { useToast } from "@/hooks/useToast"
import { api, getErrorMessage } from "@/lib/api"
import { NUTRIENT_LABELS } from "@/lib/constants"
import type {
  Alert,
  AgentTraceEntry,
  MealConfirmRequest,
  MealConfirmResponse,
  MealUploadResponse,
  NutrientKey,
  NutritionTotals,
} from "@/lib/types"
import { AlertList } from "./AlertList"
import { ChoiceCards } from "./ChoiceCards"
import { DrugInteractionsCard } from "./DrugInteractionsCard"
import { MealItemCard } from "./MealItemCard"
import { MealPhotoPicker } from "./MealPhotoPicker"
import { MealTotalsCard } from "./MealTotalsCard"
import { MealVerdictHero } from "./MealVerdictHero"
import { RiskBreakdownCard } from "./RiskBreakdownCard"
import { SwapSuggestions, type SwapState } from "./SwapSuggestions"
import { computeTotals, mealName, prepareMealPhoto, suggestMealType } from "./mealMath"

type Phase = "pick" | "ready" | "analysing" | "failed" | "review" | "saving" | "saved"

const MEAL_TYPES = [
  { value: "breakfast" as const, label: "Breakfast", icon: <Sunrise /> },
  { value: "lunch" as const, label: "Lunch", icon: <Sun /> },
  { value: "dinner" as const, label: "Dinner", icon: <Moon /> },
  { value: "snack" as const, label: "Snack", icon: <Cookie /> },
]
type LoggableMealType = (typeof MEAL_TYPES)[number]["value"]

const UPLOAD_AGENTS = PIPELINES.meal_upload
const RECEIPT_AGENTS = [...PIPELINES.meal_upload.slice(0, 3), "alert", "dashboard"] as const

const NUTRIENTS: NutrientKey[] = ["carbs", "gl", "sodium", "protein"]

/** What the backend saved: risk, traffic lights and totals recomputed from the saved portions. */
interface SavedMeal {
  mealId: string
  alerts: Alert[]
  trace: AgentTraceEntry[]
  riskScore: number
  trafficLight: Partial<Record<NutrientKey, string>>
  totals: NutritionTotals
  targets: { carbs?: number; gl?: number; sodium?: number; protein?: number }
}

function savedFrom(res: MealConfirmResponse, fallback: { totals: NutritionTotals; riskScore: number; trafficLight: Record<string, string>; targets: SavedMeal["targets"] }, trace: AgentTraceEntry[]): SavedMeal {
  const t = res.risk_breakdown?.nutrients
  const hasTotals = res.nutrition_totals && Object.keys(res.nutrition_totals).length > 0
  const hasLights = res.traffic_light && Object.keys(res.traffic_light).length > 0
  return {
    mealId: res.meal_id,
    alerts: res.alerts ?? [],
    trace,
    riskScore: typeof res.risk_score === "number" ? res.risk_score : fallback.riskScore,
    trafficLight: hasLights ? res.traffic_light : fallback.trafficLight,
    totals: hasTotals ? { ...fallback.totals, ...res.nutrition_totals } : fallback.totals,
    targets: t
      ? { carbs: t.carbs?.target, gl: t.gl?.target, sodium: t.sodium?.target, protein: t.protein?.target }
      : fallback.targets,
  }
}

function failureMessage(res: MealUploadResponse): string {
  const prompt = res.unrecognized_items?.find((u) => typeof u.prompt_to_user === "string")?.prompt_to_user
  const reason = res.unrecognized_items?.[0]?.reason
  if (reason === "no_food_detected") return "We couldn't find any food in this photo. Try a clearer photo of the whole plate."
  if (typeof prompt === "string" && prompt) return prompt
  return "We couldn't analyse this photo right now. Please try again in a moment."
}

export interface MealLogFlowProps {
  /** Called after a meal is saved (refresh lists). */
  onSaved?: () => void
}

/**
 * The core flow: photo → meal type → analyse (live agent pipeline) → review
 * (verdict, risk breakdown, items with portions, totals, swaps, medicine check) → save or discard.
 * Analysis is a dry run: nothing is saved and no alerts fire until the patient taps Save.
 */
export function MealLogFlow({ onSaved }: MealLogFlowProps) {
  const toast = useToast()
  const [phase, setPhase] = useState<Phase>("pick")
  const [mealType, setMealType] = useState<LoggableMealType>(suggestMealType())
  const [photo, setPhoto] = useState<{ base64: string; previewUrl: string } | null>(null)
  const [preparing, setPreparing] = useState(false)
  const [pickError, setPickError] = useState<string | null>(null)
  const [analysis, setAnalysis] = useState<MealUploadResponse | null>(null)
  const [failure, setFailure] = useState<{ message: string; trace?: AgentTraceEntry[] } | null>(null)
  const [multipliers, setMultipliers] = useState<Record<number, number>>({})
  const [kept, setKept] = useState<Set<number>>(new Set())
  const [confirmed, setConfirmed] = useState<Set<number>>(new Set())
  const [swaps, setSwaps] = useState<Record<number, SwapState>>({})
  const [saved, setSaved] = useState<SavedMeal | null>(null)
  const headingRef = useRef<HTMLDivElement>(null)

  // Revoke the preview URL when it changes / on unmount.
  useEffect(() => {
    const url = photo?.previewUrl
    return () => {
      if (url) URL.revokeObjectURL(url)
    }
  }, [photo?.previewUrl])

  // Move focus to the top of each new step (keyboard + screen reader users).
  useEffect(() => {
    if (phase === "review" || phase === "failed" || phase === "saved") {
      headingRef.current?.focus()
      headingRef.current?.scrollIntoView({ block: "start", behavior: "smooth" })
    }
  }, [phase])

  const items = useMemo(() => analysis?.meal_items ?? [], [analysis])
  const portions = useMemo(() => {
    const out: Record<number, number> = {}
    items.forEach((it, i) => {
      out[i] = Math.round((it.portion_g ?? 0) * (multipliers[i] ?? 1))
    })
    return out
  }, [items, multipliers])
  const totals = useMemo(() => computeTotals(items, portions, kept), [items, portions, kept])
  const adjusted = items.some((_, i) => (multipliers[i] ?? 1) !== 1) || kept.size !== items.length
  const breakdown = analysis?.risk_breakdown
  const targets = {
    carbs: breakdown?.nutrients?.carbs?.target,
    gl: breakdown?.nutrients?.gl?.target,
    sodium: breakdown?.nutrients?.sodium?.target,
    protein: breakdown?.nutrients?.protein?.target,
  }
  const recommendations = analysis?.recommendations ?? []
  const pendingConfirm = items.filter((it, i) => it.needs_user_confirmation && kept.has(i) && !confirmed.has(i)).length

  const choosePhoto = async (file: File) => {
    setPickError(null)
    setPreparing(true)
    try {
      const prepared = await prepareMealPhoto(file)
      setPhoto(prepared)
      setPhase("ready")
    } catch (err) {
      setPickError(getErrorMessage(err, "Couldn't open that photo. Please try another."))
    } finally {
      setPreparing(false)
    }
  }

  const analyse = async () => {
    if (!photo) return
    setPhase("analysing")
    setFailure(null)
    try {
      const res = await api.uploadMeal(photo.base64, mealType)
      const list = res.meal_items ?? []
      if (!list.length) {
        setAnalysis(null)
        setFailure({ message: failureMessage(res), trace: res.agent_trace })
        setPhase("failed")
        return
      }
      setAnalysis({ ...res, meal_items: list })
      setMultipliers({})
      setKept(new Set(list.map((_, i) => i)))
      setConfirmed(new Set())
      setSwaps({})
      setPhase("review")
    } catch (err) {
      setFailure({ message: getErrorMessage(err, "We couldn't analyse this photo. Please try again.") })
      setPhase("failed")
    }
  }

  const save = async () => {
    if (!analysis) return
    if (kept.size === 0) {
      toast.error("Nothing to save", "Add at least one food back before saving.")
      return
    }
    setPhase("saving")
    const keptItems = items
      .map((it, i) => ({ it, i }))
      .filter(({ i }) => kept.has(i))
      .map(({ it, i }) => ({ ...it, portion_g: portions[i] }))
    const payload: MealConfirmRequest = {
      meal_name: mealName(items, kept),
      meal_type: mealType,
      nutrition_totals: { ...totals, fiber_g: totals.fiber_g ?? 0 },
      meal_items: keptItems,
      traffic_light: analysis.traffic_light as Record<string, string>,
      risk_score: Math.max(0, Math.min(100, analysis.risk_score ?? 0)),
      risk_breakdown: breakdown ?? {},
      recommendations,
      drug_interactions: analysis.drug_interactions ?? [],
      applied_swaps: recommendations.filter((_, i) => swaps[i] === "applied"),
    }
    try {
      const res = await api.confirmMeal(payload)
      setSaved(
        savedFrom(
          res,
          { totals, riskScore: payload.risk_score, trafficLight: payload.traffic_light, targets },
          [...(analysis.agent_trace ?? []), ...(res.agent_trace ?? [])],
        ),
      )
      setPhase("saved")
      toast.success(
        "Meal saved",
        res.alerts?.length ? `${res.alerts.length} alert${res.alerts.length === 1 ? "" : "s"} sent to you and your dietitian.` : "Your dietitian can see it now.",
      )
      onSaved?.()
    } catch (err) {
      setPhase("review")
      toast.error("Couldn't save your meal", getErrorMessage(err, "Please try again."))
    }
  }

  const reset = () => {
    setPhoto(null)
    setAnalysis(null)
    setFailure(null)
    setSaved(null)
    setPickError(null)
    setMealType(suggestMealType())
    setPhase("pick")
  }

  const typeLabel = MEAL_TYPES.find((m) => m.value === mealType)?.label ?? "Meal"

  // ── Step 1: pick photo + meal type ───────────────────────────────────────
  if (phase === "pick" || phase === "ready") {
    return (
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:items-start">
        <div className="space-y-3" data-tour="log-photo">
          {phase === "ready" && photo ? (
            <Card padding="none" className="overflow-hidden">
              <img src={photo.previewUrl} alt="Your meal photo" className="max-h-[26rem] w-full bg-gl-bg-sunk object-contain" />
              <div className="flex items-center justify-between gap-3 px-4 py-3">
                <p className="text-sm font-semibold text-gl-ink-soft">Photo ready</p>
                <Button size="sm" variant="ghost" leftIcon={<RefreshCw />} onClick={reset}>Change photo</Button>
              </div>
            </Card>
          ) : (
            <MealPhotoPicker onFile={choosePhoto} disabled={preparing} />
          )}
          {preparing && <p className="text-sm text-gl-stone-500" role="status">Preparing your photo…</p>}
          {pickError && (
            <p role="alert" className="flex items-start gap-2 rounded-md bg-gl-red-soft px-4 py-3 text-sm font-semibold text-gl-red-ink">
              <ImageOff aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
              {pickError}
            </p>
          )}
        </div>
        <Card as="section" className="space-y-6">
          <div data-tour="log-mealtype">
            <ChoiceCards<LoggableMealType>
              legend="Which meal is this?"
              options={MEAL_TYPES}
              value={mealType}
              onChange={setMealType}
              columns="grid-cols-2"
            />
          </div>
          <div className="space-y-3">
            <Button size="lg" fullWidth onClick={analyse} disabled={!photo} leftIcon={<UtensilsCrossed />}>
              Analyse my {typeLabel.toLowerCase()}
            </Button>
            <p className="text-center text-xs text-gl-stone-500">
              {photo ? "Nothing is saved until you check the result and tap Save." : "Add a photo first."}
            </p>
          </div>
          <div className="border-t border-gl-stone-100 pt-5" data-tour="log-pipeline">
            <AgentPipeline agents={UPLOAD_AGENTS} variant="horizontal" title="Who checks your meal" />
          </div>
        </Card>
      </div>
    )
  }

  // ── Step 2: analysing ────────────────────────────────────────────────────
  if (phase === "analysing") {
    return (
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:items-start" aria-busy="true">
        {photo && (
          <Card padding="none" className="relative overflow-hidden">
            <img src={photo.previewUrl} alt="Your meal photo, being analysed" className="max-h-[24rem] w-full bg-gl-bg-sunk object-contain" />
            <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-1 overflow-hidden bg-gl-ink/10">
              <div className="h-full w-1/3 bg-brand-500 motion-safe:animate-progress-indeterminate" />
            </div>
          </Card>
        )}
        <Card variant="ink" as="section" aria-label="Analysing your meal">
          <p className="eyebrow relative !text-gl-stone-300">Analysing your {typeLabel.toLowerCase()}</p>
          <p className="relative mt-1 font-display text-h3 font-semibold text-gl-bg">Our care team of agents is on it</p>
          <p className="relative mt-1 text-sm text-gl-stone-200">This usually takes 10–30 seconds. Please keep this page open.</p>
          <AgentPipeline agents={UPLOAD_AGENTS} running surface="ink" title="Meal analysis" className="relative mt-6" />
        </Card>
      </div>
    )
  }

  // ── Failure ──────────────────────────────────────────────────────────────
  if (phase === "failed") {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <div ref={headingRef} tabIndex={-1} className="scroll-mt-20 focus:outline-none">
          <Card as="section" className="text-center" role="alert">
            <div aria-hidden="true" className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-gl-amber-soft text-gl-amber-ink">
              <ImageOff className="h-6 w-6" />
            </div>
            <h2 className="mt-4 font-display text-h3 font-semibold text-gl-ink">We couldn&apos;t read this meal</h2>
            <p className="mx-auto mt-2 max-w-md text-[15px] text-gl-ink-soft">{failure?.message}</p>
            <p className="mx-auto mt-1 max-w-md text-sm text-gl-stone-500">Nothing was saved. You can try again with the same photo or pick a different one.</p>
            {photo && <img src={photo.previewUrl} alt="The photo you chose" className="mx-auto mt-5 h-40 w-auto max-w-full rounded-md object-cover" />}
            <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
              <Button size="lg" leftIcon={<RefreshCw />} onClick={analyse} disabled={!photo}>Try again</Button>
              <Button size="lg" variant="secondary" onClick={reset}>Choose another photo</Button>
            </div>
          </Card>
        </div>
        {failure?.trace && failure.trace.length > 0 && <AgentPipeline agents={UPLOAD_AGENTS} trace={failure.trace} variant="receipt" />}
      </div>
    )
  }

  // ── Saved ────────────────────────────────────────────────────────────────
  if (phase === "saved" && saved && analysis) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <div ref={headingRef} tabIndex={-1} className="scroll-mt-20 focus:outline-none">
          <Card variant="ink" as="section">
            <div className="relative flex items-start gap-4">
              <span aria-hidden="true" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-gl-green text-white">
                <CircleCheck className="h-6 w-6" />
              </span>
              <div className="min-w-0">
                <p className="eyebrow !text-gl-stone-300">{typeLabel} saved</p>
                <h2 className="font-display text-h3 font-semibold text-gl-bg">{mealName(items, kept)}</h2>
                <p className="mt-1 text-sm text-gl-stone-200">Saved to your meal history. Your dietitian can see it too.</p>
              </div>
            </div>
            <div className="relative mt-5 flex flex-col items-center gap-4 border-t border-gl-ink-line pt-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 text-center sm:text-left">
                <p className="text-sm font-semibold text-gl-bg">Risk score for what you saved</p>
                <p className="mt-0.5 text-xs text-gl-stone-300">
                  {adjusted ? "Recalculated from the portions you set." : "Calculated from the portions in your photo."}
                </p>
                <p className="sr-only">Traffic lights for this meal</p>
                <ul className="mt-3 flex flex-wrap justify-center gap-2 sm:justify-start">
                  {NUTRIENTS.filter((k) => saved.trafficLight[k]).map((k) => (
                    <li key={k}>
                      <TrafficLightBadge value={saved.trafficLight[k]} prefix={NUTRIENT_LABELS[k]} />
                    </li>
                  ))}
                </ul>
              </div>
              <RiskGauge score={saved.riskScore} size="sm" inverted />
            </div>
          </Card>
        </div>
        <MealTotalsCard
          totals={saved.totals}
          targets={saved.targets}
          title="What you saved"
          description="Totals for the foods and portions you saved."
        />
        <Card padding="none" as="section">
          <CardHeader
            eyebrow="Alerts"
            title={saved.alerts.length ? `${saved.alerts.length} thing${saved.alerts.length === 1 ? "" : "s"} to watch` : "No alerts for this meal"}
            description={saved.alerts.length ? "These were sent to you and your dietitian." : "Everything was within your per-meal limits."}
          />
          {saved.alerts.length > 0 && (
            <CardSection>
              <AlertList alerts={saved.alerts} showUnseen={false} />
            </CardSection>
          )}
        </Card>
        <AgentPipeline agents={RECEIPT_AGENTS} trace={saved.trace} variant="receipt" />
        <div className="flex flex-col gap-3 sm:flex-row">
          <Button size="lg" onClick={reset} fullWidth>Log another meal</Button>
          <Link
            href="/patient/history"
            className="inline-flex h-14 w-full items-center justify-center rounded-pill border border-gl-stone-200 bg-gl-bg-elev px-7 text-base font-semibold text-gl-ink transition-colors hover:bg-gl-stone-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
          >
            See my meals
          </Link>
        </div>
      </div>
    )
  }

  // ── Review (and saving) ──────────────────────────────────────────────────
  if (!analysis) return null
  const saving = phase === "saving"
  return (
    <div className="space-y-5">
      <div ref={headingRef} tabIndex={-1} className="scroll-mt-20 space-y-5 focus:outline-none">
        <DrugInteractionsCard interactions={analysis.drug_interactions ?? []} />
        <MealVerdictHero
          name={mealName(items, kept)}
          mealType={mealType}
          riskScore={analysis.risk_score ?? 0}
          trafficLight={analysis.traffic_light as Record<string, string>}
          previewUrl={photo?.previewUrl}
          recognitionMethod={analysis.recognition_method}
          localCandidates={analysis.local_candidates}
        />
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] lg:items-start">
        <div className="space-y-5">
          <section aria-labelledby="items-title">
            <div className="mb-3 flex items-end justify-between gap-3">
              <div>
                <p className="eyebrow">Step 1 · Check the food</p>
                <h3 id="items-title" className="font-display text-h4 font-semibold text-gl-ink">
                  We found {items.length} item{items.length === 1 ? "" : "s"}
                </h3>
              </div>
              {pendingConfirm > 0 && <p className="text-xs font-semibold text-gl-amber-ink">{pendingConfirm} to confirm</p>}
            </div>
            <ul className="space-y-3">
              {items.map((item, i) => (
                <MealItemCard
                  key={`${item.name}-${i}`}
                  item={item}
                  multiplier={multipliers[i] ?? 1}
                  onMultiplier={(m) => setMultipliers((prev) => ({ ...prev, [i]: m }))}
                  kept={kept.has(i)}
                  onKeep={(keep) =>
                    setKept((prev) => {
                      const next = new Set(prev)
                      if (keep) next.add(i)
                      else next.delete(i)
                      return next
                    })
                  }
                  confirmed={confirmed.has(i)}
                  onConfirm={() => setConfirmed((prev) => new Set(prev).add(i))}
                  disabled={saving}
                />
              ))}
            </ul>
          </section>
          <SwapSuggestions
            suggestions={recommendations}
            states={swaps}
            onChange={(i, st) => setSwaps((prev) => ({ ...prev, [i]: st }))}
            disabled={saving}
          />
        </div>
        <div className="space-y-5 lg:sticky lg:top-24">
          <MealTotalsCard totals={totals} targets={targets} adjusted={adjusted} />
          <RiskBreakdownCard breakdown={breakdown} riskScore={analysis.risk_score ?? 0} />
          <AgentPipeline agents={UPLOAD_AGENTS} trace={analysis.agent_trace} variant="receipt" />
        </div>
      </div>

      <Card variant="elevated" className="sticky bottom-[calc(5.5rem+env(safe-area-inset-bottom,0px))] z-20 lg:bottom-6" padding="sm">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <p className="min-w-0 flex-1 text-sm text-gl-ink-soft">
            {kept.size === 0
              ? "Add at least one food back to save."
              : pendingConfirm > 0
                ? `Please answer the ${pendingConfirm === 1 ? "question" : "questions"} above, or save as it is.`
                : "Looks right? Save it to your meal history."}
          </p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button variant="ghost" leftIcon={<Trash2 />} onClick={reset} disabled={saving}>
              Discard
            </Button>
            <Button size="lg" onClick={save} loading={saving} loadingText="Saving…" disabled={kept.size === 0}>
              Save meal
            </Button>
          </div>
        </div>
      </Card>
    </div>
  )
}
