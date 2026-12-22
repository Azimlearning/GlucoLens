import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import clsx from "clsx"
import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from "lucide-react"

export type ToastTone = "success" | "error" | "info" | "warning"

export interface ToastOptions {
  title: ReactNode
  description?: ReactNode
  tone?: ToastTone
  /** ms; 0 = sticky until dismissed. Default 5000 (errors 8000). */
  duration?: number
  action?: { label: string; onClick: () => void }
}

interface ToastItem extends ToastOptions {
  id: number
  tone: ToastTone
}

interface ToastApi {
  toast: (opts: ToastOptions) => number
  success: (title: ReactNode, description?: ReactNode) => number
  error: (title: ReactNode, description?: ReactNode) => number
  info: (title: ReactNode, description?: ReactNode) => number
  dismiss: (id: number) => void
}

const ToastContext = createContext<ToastApi | null>(null)

const TONE: Record<ToastTone, { icon: typeof Info; bar: string; iconClass: string }> = {
  success: { icon: CircleCheck, bar: "bg-gl-green", iconClass: "text-[#9CCBA8]" },
  error:   { icon: CircleAlert, bar: "bg-gl-red", iconClass: "text-[#F0A493]" },
  warning: { icon: TriangleAlert, bar: "bg-gl-amber", iconClass: "text-brand-300" },
  info:    { icon: Info, bar: "bg-brand-500", iconClass: "text-brand-300" },
}

/** Provides useToast(). Mounted once in _app. Toasts render on ink, above the mobile tab bar. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const nextId = useRef(1)
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>())

  const dismiss = useCallback((id: number) => {
    setToasts((ts) => ts.filter((t) => t.id !== id))
    const timer = timers.current.get(id)
    if (timer) clearTimeout(timer)
    timers.current.delete(id)
  }, [])

  const toast = useCallback(
    (opts: ToastOptions) => {
      const id = nextId.current++
      const tone = opts.tone ?? "info"
      setToasts((ts) => [...ts.slice(-3), { ...opts, id, tone }])
      const duration = opts.duration ?? (tone === "error" ? 8000 : 5000)
      if (duration > 0) timers.current.set(id, setTimeout(() => dismiss(id), duration))
      return id
    },
    [dismiss],
  )

  useEffect(() => {
    const map = timers.current
    return () => map.forEach((t) => clearTimeout(t))
  }, [])

  const api = useMemo<ToastApi>(
    () => ({
      toast,
      dismiss,
      success: (title, description) => toast({ title, description, tone: "success" }),
      error: (title, description) => toast({ title, description, tone: "error" }),
      info: (title, description) => toast({ title, description, tone: "info" }),
    }),
    [toast, dismiss],
  )

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        aria-live="polite"
        aria-relevant="additions"
        className="pointer-events-none fixed inset-x-0 bottom-[calc(5.5rem+env(safe-area-inset-bottom,0px))] z-[70] flex flex-col items-center gap-2 px-4 lg:bottom-6 lg:left-auto lg:right-6 lg:items-end"
      >
        {toasts.map((t) => {
          const { icon: Icon, bar, iconClass } = TONE[t.tone]
          return (
            <div
              key={t.id}
              role={t.tone === "error" ? "alert" : "status"}
              className="pointer-events-auto relative flex w-full max-w-sm items-start gap-3 overflow-hidden rounded-md bg-gl-ink py-3 pl-4 pr-2 text-gl-bg shadow-gl-lg animate-rise"
            >
              <span aria-hidden="true" className={clsx("absolute inset-y-0 left-0 w-1", bar)} />
              <Icon aria-hidden="true" className={clsx("mt-0.5 h-5 w-5 shrink-0", iconClass)} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">{t.title}</p>
                {t.description && <p className="mt-0.5 text-sm text-gl-stone-200">{t.description}</p>}
                {t.action && (
                  <button
                    type="button"
                    onClick={() => {
                      t.action?.onClick()
                      dismiss(t.id)
                    }}
                    className="mt-2 text-sm font-semibold text-brand-300 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300"
                  >
                    {t.action.label}
                  </button>
                )}
              </div>
              <button
                type="button"
                aria-label="Dismiss notification"
                onClick={() => dismiss(t.id)}
                className="shrink-0 rounded-pill p-1.5 text-gl-stone-300 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )
        })}
      </div>
    </ToastContext.Provider>
  )
}

/** const toast = useToast(); toast.success("Meal logged") */
export function useToast(): ToastApi {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error("useToast must be used within ToastProvider")
  return ctx
}
