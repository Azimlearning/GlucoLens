import { forwardRef, useId, type ReactNode, type TextareaHTMLAttributes } from "react"
import { Field, controlClasses, fieldIds } from "./Field"

export interface TextAreaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: ReactNode
  hint?: ReactNode
  error?: ReactNode
  labelAside?: ReactNode
  containerClassName?: string
}

/** Multi-line input with label/hint/error wiring. */
export const TextArea = forwardRef<HTMLTextAreaElement, TextAreaProps>(function TextArea(
  { id, label, hint, error, labelAside, required, className, containerClassName, rows = 4, ...props },
  ref,
) {
  const autoId = useId()
  const areaId = id ?? `ta-${autoId}`
  const ids = fieldIds(areaId)
  return (
    <Field id={areaId} label={label} hint={hint} error={error} required={required} labelAside={labelAside} className={containerClassName}>
      <textarea
        ref={ref}
        id={areaId}
        rows={rows}
        required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? ids.error : hint ? ids.hint : undefined}
        className={controlClasses(!!error, `py-3 leading-relaxed resize-y min-h-[6rem] ${className ?? ""}`)}
        {...props}
      />
    </Field>
  )
})
