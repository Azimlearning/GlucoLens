import type { ReactNode } from "react"
import clsx from "clsx"

export type MetricTone = "neutral" | "green" | "amber" | "red" | "brand"

export interface MetricTileProps {
  label: ReactNode
  /** The number. Rendered in General Sans display numerals. */
  value: ReactNode
  unit?: ReactNode
  /** Secondary line under the value (context, target, trend). */
  caption?: ReactNode
  /** Colours the value + a short status bar. Also pass `status` text so meaning isn't colour-only. */
  tone?: MetricTone
  /** Text status shown as a chip (e.g. "In range"). */
  status?: ReactNode
  icon?: ReactNode
  size?: "sm" | "md" | "lg"
  /** "card" = bordered tile · "ink" = on dark hero · "plain" = no chrome (inside another card). */
  variant?: "card" | "ink" | "plain"
  className?: string
}

const VALUE_TONE: Record<MetricTone, string> = {
  neutral: "text-gl-ink",
  green: "text-gl-green",
  amber: "text-gl-amber-ink",
  red: "text-gl-red",
  brand: "text-brand-700",
}
const INK_VALUE_TONE: Record<MetricTone, string> = {
  neutral: "text-gl-bg",
  green: "text-[#9CCBA8]",
  amber: "text-brand-300",
  red: "text-[#F0A493]",
  brand: "text-brand-300",
}
const BAR_TONE: Record<MetricTone, string> = {
  neutral: "bg-gl-stone-200",
  green: "bg-gl-green",
  amber: "bg-gl-amber",
  red: "bg-gl-red",
  brand: "bg-brand-500",
}
const STATUS_TONE: Record<MetricTone, string> = {
  neutral: "bg-gl-stone-50 text-gl-stone-600",
  green: "bg-gl-green-soft text-gl-green-ink",
  amber: "bg-gl-amber-soft text-gl-amber-ink",
  red: "bg-gl-red-soft text-gl-red-ink",
  brand: "bg-brand-50 text-brand-800",
}
const SIZE = { sm: "text-metric-sm", md: "text-metric", lg: "text-metric-lg" }

/** Key number with label — the building block of dashboards. Also exported as `Stat`. */
export function MetricTile({
  label, value, unit, caption, tone = "neutral", status, icon, size = "md", variant = "card", className,
}: MetricTileProps) {
  const onInk = variant === "ink"
  return (
    <div
      className={clsx(
        "relative flex min-w-0 flex-col",
        variant === "card" && "rounded-md border border-gl-stone-100 bg-gl-bg-elev p-4 shadow-gl-sm",
        variant === "ink" && "rounded-md border border-gl-ink-line bg-gl-ink-soft/60 p-4",
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <p className={clsx("eyebrow truncate", onInk && "!text-gl-stone-300")}>{label}</p>
        {icon && <span className={clsx("shrink-0 [&_svg]:h-4 [&_svg]:w-4", onInk ? "text-gl-stone-300" : "text-gl-stone-400")}>{icon}</span>}
      </div>
      <p className="mt-2 flex items-baseline gap-1.5">
        <span className={clsx("numeric font-display font-semibold", SIZE[size], onInk ? INK_VALUE_TONE[tone] : VALUE_TONE[tone])}>
          {value}
        </span>
        {unit && <span className={clsx("text-sm font-medium", onInk ? "text-gl-stone-300" : "text-gl-stone-500")}>{unit}</span>}
      </p>
      {(caption || status) && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {status && (
            <span className={clsx("rounded-pill px-2 py-0.5 text-2xs font-semibold", STATUS_TONE[tone])}>{status}</span>
          )}
          {caption && <span className={clsx("text-xs", onInk ? "text-gl-stone-300" : "text-gl-stone-500")}>{caption}</span>}
        </div>
      )}
      {tone !== "neutral" && variant === "card" && (
        <span aria-hidden="true" className={clsx("absolute inset-x-4 top-0 h-0.5 rounded-b-full", BAR_TONE[tone])} />
      )}
    </div>
  )
}

/** Alias — same component. */
export const Stat = MetricTile
