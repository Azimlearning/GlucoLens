import clsx from "clsx"
import { riskBand, RISK_BAND_LABELS } from "@/lib/format"

export interface RiskGaugeProps {
  /** Meal / weekly risk 0–100 (higher = worse). */
  score: number | null | undefined
  size?: "sm" | "md" | "lg"
  /** Render on an ink surface. */
  inverted?: boolean
  showLabel?: boolean
  className?: string
}

const DIM = { sm: 96, md: 148, lg: 200 }
const BAND_STROKE = { low: "stroke-gl-green", moderate: "stroke-gl-amber", high: "stroke-gl-red" }
const BAND_TEXT = { low: "text-gl-green-ink", moderate: "text-gl-amber-ink", high: "text-gl-red-ink" }
const BAND_TEXT_INK = { low: "text-[#9CCBA8]", moderate: "text-brand-300", high: "text-[#F0A493]" }

/**
 * Semi-circular 0–100 risk dial with band label (Low / Moderate / High risk).
 * Zones follow RISK_BAND_MODERATE / RISK_BAND_HIGH (lib/constants): 0–34 low, 35–64 moderate, 65–100 high.
 */
export function RiskGauge({ score, size = "md", inverted, showLabel = true, className }: RiskGaugeProps) {
  const w = DIM[size]
  const stroke = Math.round(w * 0.085)
  const r = (w - stroke) / 2
  const cx = w / 2
  const cy = w / 2
  const halfC = Math.PI * r
  const valid = typeof score === "number" && Number.isFinite(score)
  const v = valid ? Math.max(0, Math.min(100, score as number)) : 0
  const band = riskBand(valid ? v : null)
  const arc = `M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`
  // needle end
  const angle = Math.PI * (1 - v / 100)
  const nx = cx + (r - stroke * 1.4) * Math.cos(angle)
  const ny = cy - (r - stroke * 1.4) * Math.sin(angle)

  return (
    <div
      role="meter"
      aria-label="Risk score"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={valid ? Math.round(v) : undefined}
      aria-valuetext={valid && band ? `${Math.round(v)} out of 100, ${RISK_BAND_LABELS[band]}` : "Not scored"}
      className={clsx("inline-flex flex-col items-center", className)}
    >
      <svg width={w} height={w / 2 + stroke} viewBox={`0 0 ${w} ${w / 2 + stroke}`} aria-hidden="true">
        {/* zone track */}
        <path d={arc} fill="none" strokeWidth={stroke} strokeLinecap="round" className={inverted ? "stroke-white/10" : "stroke-gl-stone-100"} />
        {valid && band && (
          <path
            d={arc}
            fill="none"
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={halfC}
            strokeDashoffset={halfC * (1 - v / 100)}
            className={clsx("transition-[stroke-dashoffset] duration-slow ease-gl", BAND_STROKE[band])}
          />
        )}
        {valid && (
          <>
            <line x1={cx} y1={cy} x2={nx} y2={ny} strokeWidth={Math.max(2, stroke / 3)} strokeLinecap="round" className={inverted ? "stroke-gl-bg" : "stroke-gl-ink"} />
            <circle cx={cx} cy={cy} r={stroke / 2.2} className={inverted ? "fill-gl-bg" : "fill-gl-ink"} />
          </>
        )}
      </svg>
      <div className="-mt-1 text-center">
        <p className={clsx("numeric font-display font-semibold", size === "sm" ? "text-metric-sm" : size === "md" ? "text-metric" : "text-metric-lg", inverted ? "text-gl-bg" : "text-gl-ink")}>
          {valid ? Math.round(v) : "—"}
          <span className={clsx("ml-0.5 text-sm font-medium", inverted ? "text-gl-stone-300" : "text-gl-stone-500")}>/100</span>
        </p>
        {showLabel && (
          <p className={clsx("mt-1 text-xs font-semibold uppercase tracking-wider", band ? (inverted ? BAND_TEXT_INK[band] : BAND_TEXT[band]) : inverted ? "text-gl-stone-300" : "text-gl-stone-500")}>
            {band ? RISK_BAND_LABELS[band] : "Not scored"}
          </p>
        )}
      </div>
    </div>
  )
}
