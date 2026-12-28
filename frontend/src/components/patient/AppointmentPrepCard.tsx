import { useState } from "react"
import { CalendarClock, ChevronDown, ClipboardList, RefreshCw, Target } from "lucide-react"
import { AgentChip } from "@/components/shared/AgentChip"
import { AgentPipeline } from "@/components/shared/AgentPipeline"
import { Badge, type BadgeVariant } from "@/components/shared/Badge"
import { Button } from "@/components/shared/Button"
import { Card, CardHeader, CardSection } from "@/components/shared/Card"
import { ErrorState } from "@/components/shared/ErrorState"
import { PIPELINES } from "@/constants/agents"
import { useToast } from "@/hooks/useToast"
import { api, getErrorMessage } from "@/lib/api"
import { formatNumber, formatRelative, titleCase } from "@/lib/format"
import type { MeetingPlan, MeetingPlanTarget } from "@/lib/types"

const PRIORITY: Record<string, { label: string; variant: BadgeVariant; words: string }> = {
  routine: { label: "Routine", variant: "green", words: "No rush — keep your usual appointment." },
  soon: { label: "Soon", variant: "amber", words: "Try to see your dietitian soon." },
  urgent: { label: "Soon", variant: "amber", words: "Try to see your dietitian soon." },
  critical: { label: "Priority", variant: "red", words: "Your numbers suggest seeing your dietitian soon." },
}

const NUTRIENT_NAME: Record<string, string> = {
  carbs_g: "Carbohydrates",
  glycemic_load: "Glycaemic load",
  sodium_mg: "Sodium",
  protein_g: "Protein",
  calories_kcal: "Calories",
}

function targetLine(t: MeetingPlanTarget): string {
  const name = NUTRIENT_NAME[t.nutrient] || titleCase(t.nutrient || "Target")
  const unit = t.unit ? ` ${t.unit}` : ""
  const parts = [name]
  if (t.current_avg != null) parts.push(`your average ${formatNumber(t.current_avg)}${unit}`)
  if (t.target != null) parts.push(`target ${formatNumber(t.target)}${unit}`)
  return parts.join(" · ")
}

function statusVariant(status?: string): BadgeVariant {
  if (!status) return "default"
  if (/over|above|high|exceed/i.test(status)) return "red"
  if (/below|under|low/i.test(status)) return "amber"
  return "green"
}

/** "Prepare for my visit": the Scheduling agent builds a meeting plan from the patient's recent data. */
export function AppointmentPrepCard({ uid }: { uid: string }) {
  const toast = useToast()
  const [plan, setPlan] = useState<MeetingPlan | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const generate = async () => {
    setBusy(true)
    setError(null)
    try {
      const { plan: p } = await api.getMeetingPlan(uid)
      setPlan(p)
      toast.success("Visit plan ready", "Here's what to talk about with your dietitian.")
    } catch (err) {
      setError(getErrorMessage(err, "We couldn't prepare your plan right now."))
    } finally {
      setBusy(false)
    }
  }

  const priority = PRIORITY[plan?.priority ?? ""] ?? null
  const targets = plan?.dietary_targets_to_review ?? []

  return (
    <Card padding="none" as="section" aria-labelledby="visit-plan-title" data-tour="care-prep">
      <CardHeader
        icon={<ClipboardList />}
        eyebrow="Appointment prep"
        title={<span id="visit-plan-title">Get ready for your visit</span>}
        description="A short list of what to talk about, based on your last two weeks."
        action={
          plan && !busy ? (
            <Button variant="ghost" size="sm" leftIcon={<RefreshCw />} onClick={() => void generate()}>
              Refresh
            </Button>
          ) : undefined
        }
      />
      <CardSection>
        {busy ? (
          <div className="rounded-lg bg-gl-ink p-5">
            <AgentPipeline agents={PIPELINES.meeting_plan} running surface="ink" title="Preparing your visit plan" />
          </div>
        ) : error ? (
          <ErrorState variant="inline" message={error} onRetry={() => void generate()} />
        ) : !plan ? (
          <div className="space-y-4">
            <p className="text-body text-gl-stone-600">
              We&apos;ll look at your meals, glucose and alerts and suggest the most useful topics, so you get the most out of your time with your dietitian.
            </p>
            <Button size="lg" fullWidth leftIcon={<CalendarClock />} onClick={() => void generate()}>
              Prepare my visit plan
            </Button>
          </div>
        ) : (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md bg-gl-bg-sunk px-4 py-3">
              {priority && <Badge variant={priority.variant} size="md">{priority.label}</Badge>}
              <p className="text-sm text-gl-ink">
                {priority?.words}
                {plan.meeting_date_suggestion ? <> Suggested: <strong className="font-semibold">{plan.meeting_date_suggestion}</strong>.</> : null}
              </p>
            </div>

            {plan.key_concerns.length > 0 && (
              <div>
                <h3 className="eyebrow mb-2">Main things to raise</h3>
                <ul className="space-y-2">
                  {plan.key_concerns.map((c) => (
                    <li key={c} className="flex gap-2.5 text-body text-gl-ink">
                      <span aria-hidden="true" className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-500" />
                      {c}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {plan.agenda_items.length > 0 && (
              <div>
                <h3 className="eyebrow mb-2">Visit agenda{plan.duration_min ? ` · about ${plan.duration_min} min` : ""}</h3>
                <ol className="space-y-2">
                  {[...plan.agenda_items]
                    .sort((a, b) => a.order - b.order)
                    .map((item, i) => (
                      <li key={`${item.order}-${item.topic}`}>
                        <details className="group rounded-md border border-gl-stone-100 bg-gl-bg-elev [&_summary::-webkit-details-marker]:hidden">
                          <summary className="flex cursor-pointer list-none items-center gap-3 rounded-md px-4 py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
                            <span className="numeric flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gl-ink text-xs font-semibold text-white">{i + 1}</span>
                            <span className="min-w-0 flex-1 text-[15px] font-semibold text-gl-ink">{item.topic}</span>
                            {item.duration_min ? <span className="numeric shrink-0 text-xs text-gl-stone-500">{item.duration_min} min</span> : null}
                            <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 text-gl-stone-500 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
                          </summary>
                          <div className="space-y-2 border-t border-gl-stone-100 px-4 py-3">
                            {item.talking_points?.length ? (
                              <ul className="list-disc space-y-1 pl-5 text-sm text-gl-ink">
                                {item.talking_points.map((tp) => (
                                  <li key={tp}>{tp}</li>
                                ))}
                              </ul>
                            ) : null}
                            {item.clinical_basis && <p className="text-xs text-gl-stone-500">Why: {item.clinical_basis}</p>}
                          </div>
                        </details>
                      </li>
                    ))}
                </ol>
              </div>
            )}

            {targets.length > 0 && (
              <div>
                <h3 className="eyebrow mb-2">Targets to review</h3>
                <ul className="space-y-2">
                  {targets.map((t, i) => (
                    <li key={i} className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-gl-bg-sunk px-3.5 py-2.5 text-sm text-gl-ink">
                      <span className="flex items-center gap-2">
                        <Target aria-hidden="true" className="h-4 w-4 shrink-0 text-brand-700" />
                        {targetLine(t)}
                      </span>
                      {(t.current_avg !== null || t.target !== null) && (
                        <Badge variant={statusVariant(t.status)} size="sm">
                          {titleCase(t.status.replace(/_/g, " "))}
                        </Badge>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {plan.recommended_actions.length > 0 && (
              <div>
                <h3 className="eyebrow mb-2">What your dietitian may suggest</h3>
                <ul className="space-y-2">
                  {plan.recommended_actions.map((a) => (
                    <li key={a} className="flex gap-2.5 text-body text-gl-ink">
                      <span aria-hidden="true" className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-gl-green" />
                      {a}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <p className="text-xs text-gl-stone-500">
              {plan.follow_up_interval_weeks ? `Suggested follow-up every ${plan.follow_up_interval_weeks} weeks. ` : ""}
              {plan.generated_at ? `Prepared ${formatRelative(plan.generated_at)}. ` : ""}
              {plan.fallback ? "Made from your recent numbers." : ""}
            </p>
          </div>
        )}
        <AgentChip agent="scheduling" className="mt-4" />
      </CardSection>
    </Card>
  )
}
