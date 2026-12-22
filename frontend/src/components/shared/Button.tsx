import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react"
import clsx from "clsx"
import { Spinner } from "./Spinner"

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "ink"
export type ButtonSize = "sm" | "md" | "lg"

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** primary = saffron CTA (one per view) · ink = strong dark · secondary = outline · ghost = text · danger = destructive */
  variant?: ButtonVariant
  size?: ButtonSize
  /** Shows a spinner, disables the button and sets aria-busy. */
  loading?: boolean
  /** Text announced/shown while loading (defaults to children). */
  loadingText?: ReactNode
  leftIcon?: ReactNode
  rightIcon?: ReactNode
  fullWidth?: boolean
}

const BASE =
  "relative inline-flex items-center justify-center gap-2 rounded-pill font-semibold select-none whitespace-nowrap " +
  "border transition-[background-color,border-color,color,box-shadow,transform] duration-fast ease-spring-snap " +
  "active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 " +
  "focus-visible:ring-offset-gl-bg disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100"

const SIZES: Record<ButtonSize, string> = {
  sm: "h-9 px-4 text-sm [&_svg]:h-4 [&_svg]:w-4",
  md: "h-11 px-5 text-[15px] [&_svg]:h-[18px] [&_svg]:w-[18px]",
  lg: "h-14 px-7 text-base [&_svg]:h-5 [&_svg]:w-5",
}

const VARIANTS: Record<ButtonVariant, string> = {
  primary:   "bg-brand-500 text-gl-ink border-transparent shadow-saffron hover:bg-brand-400",
  ink:       "bg-gl-ink text-gl-bg border-transparent hover:bg-gl-ink-soft",
  secondary: "bg-gl-bg-elev text-gl-ink border-gl-stone-200 hover:bg-gl-stone-50 hover:border-gl-stone-300",
  ghost:     "bg-transparent text-gl-stone-600 border-transparent hover:bg-gl-stone-50 hover:text-gl-ink",
  danger:    "bg-gl-red text-white border-transparent hover:bg-gl-red-ink",
}

/**
 * The one button. Example:
 *   <Button leftIcon={<Camera />} loading={saving}>Log meal</Button>
 */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "primary", size = "md", loading = false, loadingText, leftIcon, rightIcon, fullWidth, className, disabled, children, type = "button", ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={clsx(BASE, SIZES[size], VARIANTS[variant], fullWidth && "w-full", className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading ? <Spinner size="sm" tone="current" label="" /> : leftIcon}
      <span className="truncate">{loading && loadingText ? loadingText : children}</span>
      {!loading && rightIcon}
    </button>
  )
})
