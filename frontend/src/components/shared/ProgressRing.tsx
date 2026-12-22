import type { ReactNode } from "react"
import clsx from "clsx"

export interface ProgressRingProps {
  /** 0–max */
  value: number | null | undefined
  max?: number
  size?: number
  strokeWidth?: number
  /** Tailwind stroke class for the arc, e.g. "stroke-gl-green". */
  colorClass?: string
  trackClass?: string
  /** Centre content (defaults to the percentage). */
  children?: ReactNode
  /** Accessible label, e.g. "Time in range". */
  label: string
  className?: string
}

/** Circular progress (time-in-range, targets met). Exposes role="meter" for screen readers. */
export function ProgressRing({
  value, max = 100, size = 120, strokeWidth = 10, colorClass = "stroke-brand-500", trackClass = "stroke-gl-stone-100",
  children, label, className,
}: ProgressRingProps) {
  const v = typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.min(max, value)) : 0
  const r = (size - strokeWidth) / 2
  const c = 2 * Math.PI * r
  const pct = max > 0 ? v / max : 0
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={typeof value === "number" ? Math.round(v) : undefined}
      className={clsx("relative inline-flex items-center justify-center", className)}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={strokeWidth} className={trackClass} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct)}
          className={clsx("transition-[stroke-dashoffset] duration-slow ease-gl", colorClass)}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        {children ?? (
          <span className="numeric font-display text-metric-sm font-semibold text-gl-ink">
            {typeof value === "number" ? `${Math.round(pct * 100)}%` : "—"}
          </span>
        )}
      </div>
    </div>
  )
}
