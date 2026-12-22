import { useId, type ReactNode } from "react"
import clsx from "clsx"

export interface ChoiceOption<T extends string> {
  value: T
  label: string
  hint?: string
  icon?: ReactNode
}

export interface ChoiceCardsProps<T extends string> {
  /** Visible group label (a <legend>). */
  legend: string
  options: ChoiceOption<T>[]
  value: T | null
  onChange: (value: T) => void
  /** Tailwind grid columns, e.g. "grid-cols-2 sm:grid-cols-4". */
  columns?: string
  disabled?: boolean
  className?: string
}

/**
 * Large, thumb-friendly single choice built on native radio inputs
 * (arrow keys, Tab and screen readers work out of the box).
 */
export function ChoiceCards<T extends string>({
  legend, options, value, onChange, columns = "grid-cols-2 sm:grid-cols-4", disabled, className,
}: ChoiceCardsProps<T>) {
  const name = useId()
  return (
    <fieldset className={clsx("min-w-0", className)} disabled={disabled}>
      <legend className="mb-2 text-sm font-semibold text-gl-ink-soft">{legend}</legend>
      <div className={clsx("grid gap-2", columns)}>
        {options.map((o) => {
          const selected = o.value === value
          return (
            <label
              key={o.value}
              className={clsx(
                "relative flex min-h-[3.5rem] cursor-pointer items-center gap-2.5 rounded-md border px-3.5 py-2.5 transition-colors duration-fast",
                "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-500 has-[:focus-visible]:ring-offset-2 has-[:focus-visible]:ring-offset-gl-bg",
                selected
                  ? "border-gl-ink bg-gl-ink text-gl-bg shadow-gl-sm"
                  : "border-gl-stone-200 bg-gl-bg-elev text-gl-ink hover:border-gl-stone-300 hover:bg-gl-stone-50",
                disabled && "cursor-not-allowed opacity-60",
              )}
            >
              <input
                type="radio"
                name={name}
                value={o.value}
                checked={selected}
                onChange={() => onChange(o.value)}
                className="sr-only"
              />
              {o.icon && (
                <span aria-hidden="true" className={clsx("shrink-0 [&_svg]:h-5 [&_svg]:w-5", selected ? "text-brand-300" : "text-gl-stone-500")}>
                  {o.icon}
                </span>
              )}
              <span className="min-w-0">
                <span className="block text-[15px] font-semibold leading-tight">{o.label}</span>
                {o.hint && (
                  <span className={clsx("mt-0.5 block text-xs leading-tight", selected ? "text-gl-stone-200" : "text-gl-stone-500")}>{o.hint}</span>
                )}
              </span>
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}
