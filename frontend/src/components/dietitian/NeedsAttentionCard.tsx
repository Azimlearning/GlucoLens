import type { ReactNode } from "react"
import clsx from "clsx"
import { ArrowRight, BellRing, CircleCheck, MessageCircleQuestion, Pill } from "lucide-react"
import { Card, CardHeader, CardSection } from "@/components/shared/Card"
import { Skeleton } from "@/components/shared/Skeleton"
import { VERDICT_COLORS, VERDICT_LABELS } from "@/lib/constants"
import { ALERT_SEVERITY_LABELS, breachLabel, formatRelative } from "@/lib/format"
import type { Alert, Meal, MisinfoQuery } from "@/lib/types"

const SEV_DOT = { critical: "bg-gl-red", moderate: "bg-gl-amber", minor: "bg-gl-stone-300" } as const

function JumpButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1 rounded-pill text-xs font-semibold text-brand-700 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
    >
      {label}
      <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
    </button>
  )
}

function Heading({ icon, title, count, tone }: { icon: ReactNode; title: string; count: number; tone: "red" | "plum" }) {
  return (
    <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-gl-ink [&_svg]:h-4 [&_svg]:w-4">
      <span aria-hidden="true" className={tone === "red" ? "text-gl-red" : "text-gl-plum"}>{icon}</span>
      {title}
      <span className={clsx("numeric ml-auto rounded-pill px-2 text-xs font-bold", count ? (tone === "red" ? "bg-gl-red-soft text-gl-red-ink" : "bg-gl-plum-soft text-gl-plum") : "bg-gl-stone-50 text-gl-stone-500")}>
        {count}
      </span>
    </p>
  )
}

export interface NeedsAttentionCardProps {
  alerts: Alert[]
  alertsLoading: boolean
  claims: MisinfoQuery[]
  meals: Meal[]
  onOpen: (tab: "alerts" | "claims" | "meals") => void
}

/** Triage digest for one patient: unseen alerts, open health claims and meals with drug interactions. */
export function NeedsAttentionCard({ alerts, alertsLoading, claims, meals, onOpen }: NeedsAttentionCardProps) {
  const unseen = alerts.filter((a) => !a.seen)
  const open = claims.filter((c) => !c.discussed)
  const interactions = meals.filter((m) => m.drug_interactions.length > 0)
  const clear = !alertsLoading && !unseen.length && !open.length && !interactions.length

  return (
    <Card padding="none" as="section" aria-labelledby="attention-title" className="h-full">
      <CardHeader as="h3" title={<span id="attention-title">Needs attention</span>} description="What to review before the next session." />
      <CardSection className="space-y-5">
        {clear ? (
          <div className="flex items-center gap-3 rounded-md bg-gl-green-soft/60 px-4 py-3 text-sm text-gl-green-ink">
            <CircleCheck aria-hidden="true" className="h-5 w-5 shrink-0" />
            Nothing waiting: all alerts are seen and claims discussed.
          </div>
        ) : (
          <>
            <div>
              <Heading icon={<BellRing />} title="Unseen alerts" count={unseen.length} tone="red" />
              {alertsLoading && !alerts.length ? (
                <Skeleton lines={2} />
              ) : unseen.length ? (
                <>
                  <ul className="space-y-1.5">
                    {unseen.slice(0, 3).map((a) => (
                      <li key={a.alert_id} className="flex items-center gap-2 text-sm">
                        <span aria-hidden="true" className={clsx("h-2 w-2 shrink-0 rounded-full", SEV_DOT[a.severity])} />
                        <span className="sr-only">{ALERT_SEVERITY_LABELS[a.severity]}:</span>
                        <span className="min-w-0 flex-1 truncate text-gl-stone-600">{breachLabel(a.breach_type)}</span>
                        <span className="shrink-0 text-xs text-gl-stone-500">{formatRelative(a.timestamp)}</span>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-2"><JumpButton label="Review alerts" onClick={() => onOpen("alerts")} /></div>
                </>
              ) : (
                <p className="text-sm text-gl-stone-500">All seen.</p>
              )}
            </div>

            <div>
              <Heading icon={<MessageCircleQuestion />} title="Claims to discuss" count={open.length} tone="plum" />
              {open.length ? (
                <>
                  <ul className="space-y-2">
                    {open.slice(0, 2).map((c) => (
                      <li key={c.query_id} className="text-sm">
                        <p className="line-clamp-2 text-gl-stone-600">&ldquo;{c.claim || c.raw_query}&rdquo;</p>
                        <span className={clsx("mt-1 inline-block rounded-pill px-2 py-0.5 text-2xs font-semibold", VERDICT_COLORS[c.verdict])}>
                          {VERDICT_LABELS[c.verdict]}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-2"><JumpButton label="Review claims" onClick={() => onOpen("claims")} /></div>
                </>
              ) : (
                <p className="text-sm text-gl-stone-500">None waiting.</p>
              )}
            </div>

            {interactions.length > 0 && (
              <div>
                <Heading icon={<Pill />} title="Drug–food interactions" count={interactions.length} tone="red" />
                <p className="text-sm text-gl-stone-600">
                  In {interactions.length} recent {interactions.length === 1 ? "meal" : "meals"}, latest: {interactions[0].name}.
                </p>
                <div className="mt-2"><JumpButton label="Open meal log" onClick={() => onOpen("meals")} /></div>
              </div>
            )}
          </>
        )}
      </CardSection>
    </Card>
  )
}
