import type { ReactNode } from "react"
import clsx from "clsx"
import { ArrowDown, ArrowUp, CalendarClock, CalendarPlus, Check, Clock, ListChecks, RotateCw, TriangleAlert } from "lucide-react"
import { Card, CardHeader, CardSection } from "@/components/shared/Card"
import { Button } from "@/components/shared/Button"
import { ErrorState } from "@/components/shared/ErrorState"
import { AgentPipeline } from "@/components/shared/AgentPipeline"
import { AgentChip } from "@/components/shared/AgentChip"
import { AgentIcon } from "@/components/shared/AgentIcon"
import { PIPELINES } from "@/constants/agents"
import { formatDateTime, formatNumber, titleCase } from "@/lib/format"
import type { MeetingPlanResult, MeetingPlanTarget } from "@/lib/types"

const PRIORITY: Record<string, { label: string; cls: string }> = {
  critical: { label: "Critical priority", cls: "bg-gl-red-soft text-gl-red-ink" },
  urgent: { label: "Urgent", cls: "bg-gl-amber-soft text-gl-amber-ink" },
  soon: { label: "See soon", cls: "bg-gl-amber-soft text-gl-amber-ink" },
  routine: { label: "Routine", cls: "bg-gl-green-soft text-gl-green-ink" },
}

const TARGET_STATUS: Record<MeetingPlanTarget["status"], { label: string; cls: string; icon: typeof Check }> = {
  over: { label: "Over target", cls: "text-gl-red-ink", icon: ArrowUp },
  under: { label: "Under target", cls: "text-gl-amber-ink", icon: ArrowDown },
  on_target: { label: "On target", cls: "text-gl-green-ink", icon: Check },
}

function Meta({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return (
    <div className="flex items-center gap-2.5">
      <span aria-hidden="true" className="flex h-8 w-8 items-center justify-center rounded-sm bg-gl-bg-sunk text-gl-stone-500 [&_svg]:h-4 [&_svg]:w-4">{icon}</span>
      <div>
        <p className="text-2xs font-semibold uppercase tracking-wider text-gl-stone-500">{label}</p>
        <p className="text-sm font-semibold text-gl-ink">{value}</p>
      </div>
    </div>
  )
}

export interface MeetingPlanCardProps {
  result: MeetingPlanResult | null
  running: boolean
  error: string | null
  onGenerate: () => void
}

/** Consultation agenda from the Scheduling agent: priority, concerns, timed agenda, targets to review, actions. */
export function MeetingPlanCard({ result, running, error, onGenerate }: MeetingPlanCardProps) {
  const plan = result?.plan
  const priority = PRIORITY[plan?.priority ?? ""] ?? (plan?.priority ? { label: titleCase(plan.priority), cls: "bg-gl-stone-50 text-gl-stone-600" } : null)

  return (
    <Card padding="none" as="section" aria-labelledby="meeting-plan-title" data-tour="patient-plan">
      <CardHeader
        as="h3"
        icon={<AgentIcon agent="scheduling" size="md" state={running ? "running" : "resting"} decorative />}
        title={<span id="meeting-plan-title">Consultation agenda</span>}
        description="A timed agenda for the next session, drafted from the last 14 days of meals, glucose, alerts and health claims."
      />
      <CardSection>
        {running ? (
          <AgentPipeline agents={PIPELINES.meeting_plan} running title="Scheduling agent" />
        ) : !plan ? (
          <div className="flex flex-col items-start gap-4 rounded-md border border-dashed border-gl-stone-200 bg-gl-bg-sunk/50 p-5 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-gl-ink">No agenda yet</p>
              <p className="mt-0.5 text-sm text-gl-stone-500">Generate one before the consultation. It takes a few seconds.</p>
            </div>
            <Button variant="ink" leftIcon={<CalendarPlus />} onClick={onGenerate}>
              Generate agenda
            </Button>
          </div>
        ) : (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
              {priority && <span className={clsx("rounded-pill px-3 py-1 text-sm font-bold", priority.cls)}>{priority.label}</span>}
              {plan.meeting_date_suggestion && <Meta icon={<CalendarClock />} label="Meet" value={plan.meeting_date_suggestion} />}
              {plan.duration_min ? <Meta icon={<Clock />} label="Duration" value={`${plan.duration_min} min`} /> : null}
              {plan.follow_up_interval_weeks ? (
                <Meta icon={<RotateCw />} label="Follow-up" value={`Every ${plan.follow_up_interval_weeks} weeks`} />
              ) : null}
            </div>

            {plan.fallback && (
              <p className="flex gap-2 rounded-md bg-gl-amber-soft/70 px-3 py-2 text-sm text-gl-amber-ink">
                <TriangleAlert aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
                The AI planner was unavailable, so this agenda was built from rules over the same data. Review it before use.
              </p>
            )}

            {plan.key_concerns.length > 0 && (
              <div className="rounded-md border border-gl-amber/30 bg-gl-amber-soft/40 p-4">
                <p className="mb-2 text-2xs font-bold uppercase tracking-wider text-gl-amber-ink">Key clinical concerns</p>
                <ul className="space-y-1.5 text-sm text-gl-ink">
                  {plan.key_concerns.map((c, i) => (
                    <li key={i} className="flex gap-2">
                      <span aria-hidden="true" className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-gl-amber" />
                      {c}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div>
              <p className="mb-3 text-2xs font-bold uppercase tracking-wider text-gl-stone-500">Agenda</p>
              <ol className="relative space-y-4 border-l-2 border-gl-stone-100 pl-6">
                {plan.agenda_items.map((item) => (
                  <li key={item.order} className="relative">
                    <span
                      aria-hidden="true"
                      className="numeric absolute -left-[2.15rem] top-0 flex h-6 w-6 items-center justify-center rounded-full bg-gl-ink text-2xs font-bold text-gl-bg"
                    >
                      {item.order}
                    </span>
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <p className="font-semibold text-gl-ink">{item.topic}</p>
                      {item.duration_min > 0 && <span className="numeric text-xs font-semibold text-gl-stone-500">{item.duration_min} min</span>}
                    </div>
                    {item.talking_points.length > 0 && (
                      <ul className="mt-1.5 list-disc space-y-1 pl-4 text-sm text-gl-stone-600 marker:text-gl-stone-400">
                        {item.talking_points.map((pt, i) => <li key={i}>{pt}</li>)}
                      </ul>
                    )}
                    {item.clinical_basis && <p className="mt-1.5 text-xs text-gl-stone-500">Basis: {item.clinical_basis}</p>}
                  </li>
                ))}
              </ol>
            </div>

            {plan.dietary_targets_to_review.length > 0 && (
              <div>
                <p className="mb-2 text-2xs font-bold uppercase tracking-wider text-gl-stone-500">Dietary targets to review</p>
                <div className="overflow-x-auto rounded-md border border-gl-stone-100">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-gl-bg-sunk text-2xs uppercase tracking-wider text-gl-stone-500">
                      <tr>
                        <th scope="col" className="px-3 py-2 font-semibold">Nutrient</th>
                        <th scope="col" className="px-3 py-2 text-right font-semibold">Current avg</th>
                        <th scope="col" className="px-3 py-2 text-right font-semibold">Target</th>
                        <th scope="col" className="px-3 py-2 font-semibold">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gl-stone-100">
                      {plan.dietary_targets_to_review.map((t) => {
                        const st = TARGET_STATUS[t.status]
                        const Icon = st.icon
                        return (
                          <tr key={t.nutrient}>
                            <td className="px-3 py-2 font-medium capitalize text-gl-ink">{t.nutrient}</td>
                            <td className="numeric px-3 py-2 text-right text-gl-ink">{t.current_avg !== null ? `${formatNumber(t.current_avg, t.current_avg % 1 ? 1 : 0)} ${t.unit}` : "—"}</td>
                            <td className="numeric px-3 py-2 text-right text-gl-stone-600">{t.target !== null ? `${formatNumber(t.target)} ${t.unit}` : "—"}</td>
                            <td className={clsx("px-3 py-2 font-semibold", st.cls)}>
                              <span className="inline-flex items-center gap-1">
                                <Icon aria-hidden="true" className="h-3.5 w-3.5" />
                                {st.label}
                              </span>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {plan.recommended_actions.length > 0 && (
              <div>
                <p className="mb-2 flex items-center gap-1.5 text-2xs font-bold uppercase tracking-wider text-gl-stone-500">
                  <ListChecks aria-hidden="true" className="h-3.5 w-3.5" />
                  Recommended actions
                </p>
                <ul className="space-y-1.5 text-sm text-gl-ink">
                  {plan.recommended_actions.map((a, i) => (
                    <li key={i} className="flex gap-2">
                      <Check aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-gl-green" />
                      {a}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <AgentPipeline agents={PIPELINES.meeting_plan} trace={result.agent_trace} variant="receipt" />
          </div>
        )}
        {error && !running && <ErrorState variant="inline" className="mt-4" title="Couldn't generate the agenda" message={error} onRetry={onGenerate} />}
      </CardSection>
      <CardSection divided className="flex flex-wrap items-center gap-x-4 gap-y-2 !py-3">
        <AgentChip agent="scheduling" />
        {plan?.generated_at && (
          <span className="text-xs text-gl-stone-500">
            Generated {formatDateTime(plan.generated_at)}
            {plan.data_window ? ` · ${plan.data_window.meals} meals, ${plan.data_window.glucose_readings} readings` : ""}
          </span>
        )}
        {plan && !running && (
          <Button size="sm" variant="secondary" leftIcon={<RotateCw />} onClick={onGenerate} className="ml-auto">
            Regenerate
          </Button>
        )}
      </CardSection>
    </Card>
  )
}
