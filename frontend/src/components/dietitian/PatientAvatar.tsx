import clsx from "clsx"
import { initials } from "@/lib/format"
import type { RiskBand } from "@/lib/types"

const RING: Record<RiskBand, string> = {
  high: "ring-gl-red",
  moderate: "ring-gl-amber",
  low: "ring-gl-green",
}

export interface PatientAvatarProps {
  name: string
  band?: RiskBand | null
  size?: "sm" | "md" | "lg"
  /** On an ink surface. */
  inverted?: boolean
  className?: string
}

const SIZE = { sm: "h-9 w-9 text-xs", md: "h-11 w-11 text-sm", lg: "h-16 w-16 text-lg" }

/** Initials monogram with an optional risk-coloured ring (decorative; the band is always written next to it). */
export function PatientAvatar({ name, band, size = "md", inverted, className }: PatientAvatarProps) {
  return (
    <span
      aria-hidden="true"
      className={clsx(
        "inline-flex shrink-0 items-center justify-center rounded-full font-display font-semibold",
        inverted ? "bg-gl-ink-soft text-gl-bg" : "bg-gl-bg-sunk text-gl-ink",
        band && "ring-2 ring-offset-2",
        band && RING[band],
        band && (inverted ? "ring-offset-gl-ink" : "ring-offset-gl-bg-elev"),
        SIZE[size],
        className,
      )}
    >
      {initials(name)}
    </span>
  )
}
