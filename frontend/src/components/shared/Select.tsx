import { forwardRef, useId, type ReactNode, type SelectHTMLAttributes } from "react"
import { ChevronDown } from "lucide-react"
import { Field, controlClasses, fieldIds } from "./Field"

export interface SelectOption {
  value: string
  label: string
  disabled?: boolean
}

export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, "children"> {
  label?: ReactNode
  hint?: ReactNode
  error?: ReactNode
  options: SelectOption[]
  placeholder?: string
  containerClassName?: string
}

/** Native select (best mobile UX + accessibility) styled to match Input. */
export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { id, label, hint, error, options, placeholder, required, className, containerClassName, ...props },
  ref,
) {
  const autoId = useId()
  const selectId = id ?? `sel-${autoId}`
  const ids = fieldIds(selectId)
  return (
    <Field id={selectId} label={label} hint={hint} error={error} required={required} className={containerClassName}>
      <div className="relative">
        <select
          ref={ref}
          id={selectId}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? ids.error : hint ? ids.hint : undefined}
          className={controlClasses(!!error, `h-12 appearance-none pr-10 ${className ?? ""}`)}
          {...props}
        >
          {placeholder && (
            <option value="" disabled>
              {placeholder}
            </option>
          )}
          {options.map((o) => (
            <option key={o.value} value={o.value} disabled={o.disabled}>
              {o.label}
            </option>
          ))}
        </select>
        <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gl-stone-500" />
      </div>
    </Field>
  )
})
