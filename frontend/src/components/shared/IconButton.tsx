import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react"
import clsx from "clsx"

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  /** Required accessible name — icon-only buttons must be labelled. */
  label: string
  icon: ReactNode
  variant?: "ghost" | "secondary" | "ink" | "on-ink"
  size?: "sm" | "md" | "lg"
}

const SIZES = {
  sm: "h-8 w-8 [&_svg]:h-4 [&_svg]:w-4",
  md: "h-10 w-10 [&_svg]:h-5 [&_svg]:w-5",
  lg: "h-12 w-12 [&_svg]:h-6 [&_svg]:w-6",
}

const VARIANTS = {
  ghost:     "text-gl-stone-600 hover:bg-gl-stone-50 hover:text-gl-ink",
  secondary: "border border-gl-stone-200 bg-gl-bg-elev text-gl-ink hover:bg-gl-stone-50",
  ink:       "bg-gl-ink text-gl-bg hover:bg-gl-ink-soft",
  "on-ink":  "text-gl-stone-200 hover:bg-white/10 hover:text-white",
}

/** Square, icon-only button with a mandatory aria-label (also used as tooltip). */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, icon, variant = "ghost", size = "md", className, type = "button", ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      title={label}
      className={clsx(
        "inline-flex shrink-0 items-center justify-center rounded-pill transition-colors duration-fast ease-gl",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 focus-visible:ring-offset-transparent",
        "disabled:cursor-not-allowed disabled:opacity-50",
        SIZES[size],
        VARIANTS[variant],
        className,
      )}
      {...props}
    >
      {icon}
    </button>
  )
})
