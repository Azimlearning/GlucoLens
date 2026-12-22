import { forwardRef, useId, type InputHTMLAttributes, type ReactNode } from "react"
import clsx from "clsx"
import { Field, controlClasses, fieldIds } from "./Field"

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "size"> {
  label?: ReactNode
  hint?: ReactNode
  error?: ReactNode
  labelAside?: ReactNode
  /** Icon inside the left edge. */
  leftIcon?: ReactNode
  /** Element inside the right edge (unit text, IconButton). */
  rightElement?: ReactNode
  size?: "md" | "lg"
  containerClassName?: string
}

/** Text input with built-in label, hint and error wiring (aria-invalid / aria-describedby). */
export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { id, label, hint, error, labelAside, leftIcon, rightElement, size = "md", required, className, containerClassName, ...props },
  ref,
) {
  const autoId = useId()
  const inputId = id ?? `in-${autoId}`
  const ids = fieldIds(inputId)
  return (
    <Field id={inputId} label={label} hint={hint} error={error} required={required} labelAside={labelAside} className={containerClassName}>
      <div className="relative">
        {leftIcon && (
          <span aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-gl-stone-400 [&_svg]:h-[18px] [&_svg]:w-[18px]">
            {leftIcon}
          </span>
        )}
        <input
          ref={ref}
          id={inputId}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? ids.error : hint ? ids.hint : undefined}
          className={controlClasses(!!error, clsx(size === "lg" ? "h-14" : "h-12", leftIcon && "pl-11", rightElement && "pr-12", className))}
          {...props}
        />
        {rightElement && <div className="absolute right-1.5 top-1/2 -translate-y-1/2">{rightElement}</div>}
      </div>
    </Field>
  )
})
