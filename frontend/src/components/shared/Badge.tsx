import type { ReactNode } from "react"
import clsx from "clsx"

export type BadgeVariant = "default" | "green" | "amber" | "red" | "teal" | "plum" | "brand" | "ink" | "outline"

export interface BadgeProps {
  /** Text content (alternatively pass children). */
  label?: ReactNode
  children?: ReactNode
  variant?: BadgeVariant
  size?: "sm" | "md"
  icon?: ReactNode
  /** Leading status dot in the variant's colour. */
  dot?: boolean
  className?: string
  title?: string
}

const VARIANTS: Record<BadgeVariant, string> = {
  default: "bg-gl-stone-50 text-gl-stone-600 border-gl-stone-100",
  green:   "bg-gl-green-soft text-gl-green-ink border-transparent",
  amber:   "bg-gl-amber-soft text-gl-amber-ink border-transparent",
  red:     "bg-gl-red-soft text-gl-red-ink border-transparent",
  teal:    "bg-gl-teal-soft text-gl-teal border-transparent",
  plum:    "bg-gl-plum-soft text-gl-plum border-transparent",
  brand:   "bg-brand-50 text-brand-800 border-brand-100",
  ink:     "bg-gl-ink text-gl-bg border-transparent",
  outline: "bg-transparent text-gl-stone-600 border-gl-stone-200",
}

const DOTS: Record<BadgeVariant, string> = {
  default: "bg-gl-stone-400", green: "bg-gl-green", amber: "bg-gl-amber", red: "bg-gl-red",
  teal: "bg-gl-teal", plum: "bg-gl-plum", brand: "bg-brand-500", ink: "bg-brand-300", outline: "bg-gl-stone-400",
}

/** Compact status / category label. Colour is never the only signal — keep the text meaningful. */
export function Badge({ label, children, variant = "default", size = "sm", icon, dot, className, title }: BadgeProps) {
  return (
    <span
      title={title}
      className={clsx(
        "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-pill border font-semibold [&_svg]:h-3.5 [&_svg]:w-3.5",
        size === "sm" ? "px-2.5 py-0.5 text-xs" : "px-3 py-1 text-sm",
        VARIANTS[variant],
        className,
      )}
    >
      {dot && <span aria-hidden="true" className={clsx("h-1.5 w-1.5 rounded-full", DOTS[variant])} />}
      {icon}
      {label ?? children}
    </span>
  )
}
