import Link from "next/link"
import clsx from "clsx"
import { Check, CircleAlert, Info, TriangleAlert } from "lucide-react"
import { Button } from "@/components/shared/Button"
import { ALERT_SEVERITY_LABELS, breachLabel, formatDateTime, formatNumber, formatRelative } from "@/lib/format"
import type { Alert, AlertSeverity } from "@/lib/types"

const SEV_STYLE: Record<AlertSeverity, string> = {
  critical: "bg-gl-red-soft text-gl-red-ink",
  moderate: "bg-gl-amber-soft text-gl-amber-ink",
  minor: "bg-gl-stone-50 text-gl-stone-600",
}
const SEV_ICON = { critical: CircleAlert, moderate: TriangleAlert, minor: Info }
const SEV_BAR: Record<AlertSeverity, string> = { critical: "bg-gl-red", moderate: "bg-gl-amber", minor: "bg-gl-stone-300" }

const UNITS: Record<string, string> = { carbs_g: "g", sodium_mg: "mg", protein_g: "g", glucose_hypo: "mmol/L", glucose_hyper: "mmol/L" }

function SeverityBadge({ severity }: { severity: AlertSeverity }) {
  const Icon = SEV_ICON[severity]
  return (
    <span className={clsx("inline-flex items-center gap-1 whitespace-nowrap rounded-pill px-2 py-0.5 text-xs font-semibold", SEV_STYLE[severity])}>
      <Icon aria-hidden="true" className="h-3.5 w-3.5" />
      {ALERT_SEVERITY_LABELS[severity]}
    </span>
  )
}

export interface AlertListProps {
  alerts: Alert[]
  /** Ids currently being marked seen. */
  pendingIds: Set<string>
  onMarkSeen: (ids: string[]) => void
  /** Show which patient each alert belongs to (caseload inbox). */
  showPatient?: boolean
}

/** Alert rows: severity, what breached (actual vs target), when, and a per-row "mark seen". */
export function AlertList({ alerts, pendingIds, onMarkSeen, showPatient }: AlertListProps) {
  return (
    <ul className="divide-y divide-gl-stone-100">
      {alerts.map((a) => {
        const unit = UNITS[a.breach_type] ?? ""
        const hasValues = typeof a.actual === "number" && typeof a.target === "number"
        return (
          <li key={`${a.patient_id ?? ""}-${a.alert_id}`} className={clsx("relative flex flex-col gap-3 py-3.5 pl-4 sm:flex-row sm:items-start", a.seen && "opacity-80")}>
            <span aria-hidden="true" className={clsx("absolute inset-y-3.5 left-0 w-1 rounded-full", a.seen ? "bg-gl-stone-100" : SEV_BAR[a.severity])} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <SeverityBadge severity={a.severity} />
                <span className="text-sm font-semibold text-gl-ink">{breachLabel(a.breach_type)}</span>
                {!a.seen && <span className="rounded-pill bg-gl-ink px-2 py-0.5 text-2xs font-bold uppercase tracking-wider text-gl-bg">New</span>}
                {showPatient && a.patient_id && (
                  <Link
                    href={`/dietitian/${encodeURIComponent(a.patient_id)}`}
                    className="rounded-sm text-sm font-semibold text-brand-700 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                  >
                    {a.patient_name || a.patient_id}
                  </Link>
                )}
              </div>
              <p className="mt-1 text-sm text-gl-stone-600">{a.message}</p>
              <p className="mt-1 flex flex-wrap gap-x-3 text-xs text-gl-stone-500">
                {hasValues && (
                  <span className="numeric">
                    Actual <strong className="font-semibold text-gl-ink">{formatNumber(a.actual, a.actual! % 1 ? 1 : 0)}{unit && ` ${unit}`}</strong>
                    {" · "}target {formatNumber(a.target, a.target! % 1 ? 1 : 0)}{unit && ` ${unit}`}
                  </span>
                )}
                <time dateTime={a.timestamp} title={formatDateTime(a.timestamp)}>{formatRelative(a.timestamp)}</time>
              </p>
            </div>
            <div className="shrink-0 sm:pt-0.5">
              {a.seen ? (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-gl-green-ink">
                  <Check aria-hidden="true" className="h-3.5 w-3.5" />
                  Seen
                </span>
              ) : (
                <Button
                  size="sm"
                  variant="secondary"
                  loading={pendingIds.has(a.alert_id)}
                  onClick={() => onMarkSeen([a.alert_id])}
                  aria-label={`Mark ${breachLabel(a.breach_type)} alert${showPatient && a.patient_name ? ` for ${a.patient_name}` : ""} as seen`}
                >
                  Mark seen
                </Button>
              )}
            </div>
          </li>
        )
      })}
    </ul>
  )
}
