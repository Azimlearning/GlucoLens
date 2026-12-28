import { useRef, type KeyboardEvent, type ReactNode } from "react"
import clsx from "clsx"

export interface SegmentOption<T extends string = string> {
  value: T
  label: ReactNode
  icon?: ReactNode
  disabled?: boolean
  /** data-tour target name (onboarding). */
  tour?: string
}

export interface SegmentedControlProps<T extends string = string> {
  options: SegmentOption<T>[]
  value: T
  onChange: (value: T) => void
  /** Accessible group name, e.g. "Meal type". */
  label: string
  size?: "sm" | "md"
  fullWidth?: boolean
  className?: string
  /** data-tour target name for the whole group (onboarding). */
  tour?: string
}

/** Pill-shaped single choice (radiogroup semantics, arrow-key navigation). */
export function SegmentedControl<T extends string>({
  options, value, onChange, label, size = "md", fullWidth, className, tour,
}: SegmentedControlProps<T>) {
  const refs = useRef<Array<HTMLButtonElement | null>>([])

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const enabled = options.filter((o) => !o.disabled)
    const idx = enabled.findIndex((o) => o.value === value)
    let next = -1
    if (e.key === "ArrowRight" || e.key === "ArrowDown") next = (idx + 1) % enabled.length
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") next = (idx - 1 + enabled.length) % enabled.length
    if (next < 0) return
    e.preventDefault()
    onChange(enabled[next].value)
    refs.current[options.indexOf(enabled[next])]?.focus()
  }

  return (
    <div
      role="radiogroup"
      aria-label={label}
      data-tour={tour}
      onKeyDown={onKeyDown}
      className={clsx("inline-flex gap-1 rounded-pill border border-gl-stone-100 bg-gl-bg-sunk p-1", fullWidth && "flex w-full", className)}
    >
      {options.map((o, i) => {
        const selected = o.value === value
        return (
          <button
            key={o.value}
            ref={(el) => {
              refs.current[i] = el
            }}
            type="button"
            role="radio"
            data-tour={o.tour}
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            disabled={o.disabled}
            onClick={() => onChange(o.value)}
            className={clsx(
              "inline-flex items-center justify-center gap-1.5 rounded-pill font-semibold transition-all duration-fast ease-gl [&_svg]:h-4 [&_svg]:w-4",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500",
              size === "sm" ? "h-8 px-3 text-xs" : "h-10 px-4 text-sm",
              fullWidth && "flex-1",
              selected ? "bg-gl-bg-elev text-gl-ink shadow-gl-sm" : "text-gl-stone-500 hover:text-gl-ink",
              "disabled:opacity-40",
            )}
          >
            {o.icon}
            {o.label}
          </button>
        )
      })}
    </div>
  )
}
