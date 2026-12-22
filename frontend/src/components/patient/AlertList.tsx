import clsx from "clsx"
import { BellRing, Droplet, TriangleAlert } from "lucide-react"
import { Badge, type BadgeVariant } from "@/components/shared/Badge"
import { ALERT_SEVERITY_LABELS, breachLabel, formatRelative } from "@/lib/format"
import type { Alert, AlertSeverity } from "@/lib/types"

const SEVERITY_VARIANT: Record<AlertSeverity, BadgeVariant> = { minor: "default", moderate: "amber", critical: "red" }

export interface AlertListProps {
  alerts: Alert[]
  /** Highlight unseen alerts with a dot. */
  showUnseen?: boolean
  className?: string
}

/** Readable list of clinical alerts: what was over, by how much, and when. */
export function AlertList({ alerts, showUnseen = true, className }: AlertListProps) {
  return (
    <ul className={clsx("divide-y divide-gl-stone-100", className)}>
      {alerts.map((a) => {
        const glucose = a.breach_type.startsWith("glucose")
        const Icon = glucose ? Droplet : a.severity === "critical" ? TriangleAlert : BellRing
        const unseen = showUnseen && !a.seen
        return (
          <li key={a.alert_id} className="flex items-start gap-3 py-3.5 first:pt-0 last:pb-0">
            <span
              aria-hidden="true"
              className={clsx(
                "mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full",
                a.severity === "critical" ? "bg-gl-red-soft text-gl-red-ink" : a.severity === "moderate" ? "bg-gl-amber-soft text-gl-amber-ink" : "bg-gl-stone-50 text-gl-stone-600",
              )}
            >
              <Icon className="h-[18px] w-[18px]" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-[15px] font-semibold text-gl-ink">{breachLabel(a.breach_type)}</p>
                <Badge variant={SEVERITY_VARIANT[a.severity]}>{ALERT_SEVERITY_LABELS[a.severity]}</Badge>
                {unseen && (
                  <span className="inline-flex items-center gap-1 text-2xs font-semibold uppercase tracking-wider text-brand-700">
                    <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-brand-500" /> New
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-sm leading-relaxed text-gl-ink-soft">{a.message}</p>
              <p className="mt-0.5 text-xs text-gl-stone-500">{formatRelative(a.timestamp)}</p>
            </div>
          </li>
        )
      })}
    </ul>
  )
}
