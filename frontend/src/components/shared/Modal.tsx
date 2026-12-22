import { useEffect, useId, useRef, type ReactNode } from "react"
import { createPortal } from "react-dom"
import clsx from "clsx"
import { X } from "lucide-react"
import { IconButton } from "./IconButton"

export interface ModalProps {
  open: boolean
  onClose: () => void
  title: ReactNode
  description?: ReactNode
  children?: ReactNode
  /** Action row (right-aligned on desktop, stacked on mobile). */
  footer?: ReactNode
  size?: "sm" | "md" | "lg"
  /** Prevent closing on backdrop click / Esc (e.g. while saving). */
  dismissible?: boolean
  /** Element to focus first (defaults to the first focusable element). */
  initialFocusRef?: React.RefObject<HTMLElement>
}

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'

const SIZES = { sm: "sm:max-w-sm", md: "sm:max-w-lg", lg: "sm:max-w-2xl" }

/**
 * Accessible dialog: portal, aria-modal, focus trap, Esc to close, scroll lock,
 * focus restored to the trigger on close. Bottom sheet on mobile, centred on desktop.
 */
export function Modal({ open, onClose, title, description, children, footer, size = "md", dismissible = true, initialFocusRef }: ModalProps) {
  const panelRef = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const descId = useId()
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    if (!open) return
    const previouslyFocused = document.activeElement as HTMLElement | null
    const { overflow } = document.body.style
    document.body.style.overflow = "hidden"

    const focusFirst = () => {
      const target = initialFocusRef?.current ?? panelRef.current?.querySelector<HTMLElement>(FOCUSABLE) ?? panelRef.current
      target?.focus()
    }
    const raf = requestAnimationFrame(focusFirst)

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && dismissible) {
        e.stopPropagation()
        onCloseRef.current()
        return
      }
      if (e.key !== "Tab" || !panelRef.current) return
      const nodes = Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((n) => n.offsetParent !== null)
      if (nodes.length === 0) {
        e.preventDefault()
        return
      }
      const first = nodes[0]
      const last = nodes[nodes.length - 1]
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
    document.addEventListener("keydown", onKey)
    return () => {
      cancelAnimationFrame(raf)
      document.removeEventListener("keydown", onKey)
      document.body.style.overflow = overflow
      previouslyFocused?.focus?.()
    }
  }, [open, dismissible, initialFocusRef])

  if (!open || typeof document === "undefined") return null

  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center sm:p-6">
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gl-ink/50 backdrop-blur-[2px] animate-fade-in"
        onClick={() => dismissible && onClose()}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined}
        tabIndex={-1}
        className={clsx(
          "relative flex max-h-[90vh] w-full flex-col overflow-hidden rounded-t-xl bg-gl-bg-elev shadow-gl-lg focus:outline-none",
          "animate-slide-up sm:animate-scale-in sm:rounded-xl",
          SIZES[size],
        )}
      >
        <div className="flex items-start justify-between gap-4 px-6 pb-2 pt-6">
          <div className="min-w-0">
            <h2 id={titleId} className="font-display text-h4 font-semibold text-gl-ink">{title}</h2>
            {description && <p id={descId} className="mt-1 text-sm text-gl-stone-500">{description}</p>}
          </div>
          {dismissible && <IconButton label="Close dialog" icon={<X />} size="sm" onClick={onClose} className="-mr-2 -mt-1" />}
        </div>
        {children && <div className="overflow-y-auto px-6 py-4">{children}</div>}
        {footer && (
          <div className="flex flex-col-reverse gap-2 border-t border-gl-stone-100 bg-gl-bg px-6 py-4 pb-safe sm:flex-row sm:justify-end">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}
