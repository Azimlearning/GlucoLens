import clsx from "clsx"
import { ShieldAlert, ShieldCheck, ShieldHalf } from "lucide-react"
import { RISK_BAND_LABELS } from "@/lib/format"
import type { RiskBand } from "@/lib/types"

const STYLE: Record<RiskBand, string> = {
  high: "bg-gl-red-soft text-gl-red-ink",
  moderate: "bg-gl-amber-soft text-gl-amber-ink",
  low: "bg-gl-green-soft text-gl-green-ink",
}
const ICON = { high: ShieldAlert, moderate: ShieldHalf, low: ShieldCheck }

export interface RiskBandBadgeProps {
  band: RiskBand
  /** Weekly / average risk 0–100; appended as "· 72". */
  score?: number | null
  className?: string
}

/** Risk band chip: icon + text (+ score), never colour alone. */
export function RiskBandBadge({ band, score, className }: RiskBandBadgeProps) {
  const Icon = ICON[band]
  return (
    <span className={clsx("inline-flex items-center gap-1.5 whitespace-nowrap rounded-pill px-2.5 py-0.5 text-xs font-semibold", STYLE[band], className)}>
      <Icon aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={2.25} />
      {RISK_BAND_LABELS[band]}
      {typeof score === "number" && Number.isFinite(score) && <span className="numeric font-bold">· {Math.round(score)}</span>}
    </span>
  )
}
