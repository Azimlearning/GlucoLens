import type { ReactNode } from "react"
import clsx from "clsx"

export interface FieldProps {
  /** id of the control this field labels. */
  id: string
  label?: ReactNode
  hint?: ReactNode
  error?: ReactNode
  required?: boolean
  /** Right side of the label row (e.g. "Forgot?" link, unit). */
  labelAside?: ReactNode
  className?: string
  children: ReactNode
}

/** ids used for aria-describedby wiring. */
export function fieldIds(id: string) {
  return { hint: `${id}-hint`, error: `${id}-error` }
}

/**
 * Label + control + hint/error. Input/TextArea/Select already use this —
 * reach for Field directly only to wrap a custom control.
 */
export function Field({ id, label, hint, error, required, labelAside, className, children }: FieldProps) {
  const ids = fieldIds(id)
  return (
    <div className={clsx("space-y-1.5", className)}>
      {(label || labelAside) && (
        <div className="flex items-baseline justify-between gap-2">
          {label && (
            <label htmlFor={id} className="block text-sm font-semibold text-gl-ink-soft">
              {label}
              {required && <span aria-hidden="true" className="ml-0.5 text-gl-red">*</span>}
            </label>
          )}
          {labelAside && <div className="text-xs text-gl-stone-500">{labelAside}</div>}
        </div>
      )}
      {children}
      {error ? (
        <p id={ids.error} className="text-xs font-medium text-gl-red-ink" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p id={ids.hint} className="text-xs text-gl-stone-500">
          {hint}
        </p>
      ) : null}
    </div>
  )
}

/** Shared control styling for inputs, textareas and selects. */
export function controlClasses(invalid: boolean, extra?: string): string {
  return clsx(
    "w-full rounded-md border bg-gl-bg-elev px-4 text-[15px] text-gl-ink placeholder:text-gl-stone-400",
    "transition-[border-color,box-shadow] duration-fast ease-gl",
    "focus:outline-none focus:ring-4",
    "disabled:cursor-not-allowed disabled:bg-gl-bg-sunk disabled:text-gl-stone-500",
    invalid
      ? "border-gl-red focus:border-gl-red focus:ring-gl-red/15"
      : "border-gl-stone-200 hover:border-gl-stone-300 focus:border-brand-500 focus:ring-brand-500/20",
    extra,
  )
}
