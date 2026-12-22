import clsx from "clsx"
import { Check, Minus, TriangleAlert } from "lucide-react"
import { TRAFFIC_LIGHT_COLORS, TRAFFIC_LIGHT_FILL, TRAFFIC_LIGHT_LABELS } from "@/lib/constants"
import { overallBand } from "@/lib/normalize"
import type { TrafficLightBand, TrafficLightInput } from "@/lib/types"

const ICONS: Record<TrafficLightBand, typeof Check> = { green: Check, amber: Minus, red: TriangleAlert }

function resolve(value: TrafficLightInput): TrafficLightBand | null {
  return overallBand(value)
}

export interface TrafficLightBadgeProps {
  /** A band, a legacy string, or a per-nutrient map (its worst band is shown). */
  value: TrafficLightInput
  /** Override the default label ("On target" / "Watch" / "Over target"). */
  label?: string
  /** Prefix such as the nutrient name: "Carbs · Over target". */
  prefix?: string
  size?: "sm" | "md"
  className?: string
}

/**
 * Traffic-light chip: colour + icon + text, so meaning never relies on colour alone.
 */
export function TrafficLightBadge({ value, label, prefix, size = "sm", className }: TrafficLightBadgeProps) {
  const band = resolve(value)
  if (!band) {
    return (
      <span className={clsx("inline-flex items-center rounded-pill border border-gl-stone-100 bg-gl-stone-50 px-2.5 py-0.5 text-xs font-semibold text-gl-stone-500", className)}>
        {prefix ? `${prefix} · ` : ""}Not rated
      </span>
    )
  }
  const Icon = ICONS[band]
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-pill border font-semibold",
        size === "sm" ? "px-2.5 py-0.5 text-xs [&_svg]:h-3.5 [&_svg]:w-3.5" : "px-3 py-1 text-sm [&_svg]:h-4 [&_svg]:w-4",
        TRAFFIC_LIGHT_COLORS[band],
        className,
      )}
    >
      <Icon aria-hidden="true" strokeWidth={2.5} />
      {prefix && <span className="font-medium opacity-80">{prefix} ·</span>}
      {label ?? TRAFFIC_LIGHT_LABELS[band]}
    </span>
  )
}

export interface TrafficLightDotProps {
  value: TrafficLightInput
  size?: "sm" | "md"
  className?: string
}

/** Small coloured dot with a screen-reader label. Pair with visible text where possible. */
export function TrafficLightDot({ value, size = "md", className }: TrafficLightDotProps) {
  const band = resolve(value)
  return (
    <span className={clsx("relative inline-flex shrink-0", className)}>
      <span
        aria-hidden="true"
        className={clsx(
          "inline-block rounded-full ring-2 ring-gl-bg-elev",
          size === "sm" ? "h-2 w-2" : "h-3 w-3",
          band ? TRAFFIC_LIGHT_FILL[band] : "bg-gl-stone-300",
        )}
      />
      <span className="sr-only">{band ? TRAFFIC_LIGHT_LABELS[band] : "Not rated"}</span>
    </span>
  )
}
