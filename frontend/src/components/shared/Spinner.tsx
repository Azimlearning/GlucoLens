import clsx from "clsx"

export interface SpinnerProps {
  size?: "xs" | "sm" | "md" | "lg"
  /** "brand" on light surfaces, "current" inherits text colour (e.g. inside buttons). */
  tone?: "brand" | "current" | "light"
  /** Accessible label; pass "" when a parent already announces loading. */
  label?: string
  className?: string
}

const SIZES = {
  xs: "h-3.5 w-3.5 border-2",
  sm: "h-4 w-4 border-2",
  md: "h-7 w-7 border-[3px]",
  lg: "h-11 w-11 border-4",
}

const TONES = {
  brand: "border-brand-100 border-t-brand-500",
  current: "border-current border-t-transparent",
  light: "border-white/20 border-t-brand-300",
}

/** Circular loading indicator. Prefer Skeleton for content placeholders. */
export function Spinner({ size = "md", tone = "brand", label = "Loading", className }: SpinnerProps) {
  return (
    <span
      role={label ? "status" : undefined}
      aria-label={label || undefined}
      aria-hidden={label ? undefined : true}
      className={clsx("inline-block shrink-0 animate-spin rounded-full motion-reduce:animate-spin-slow", SIZES[size], TONES[tone], className)}
    />
  )
}
