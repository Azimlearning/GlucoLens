import type { ReactNode } from "react"
import clsx from "clsx"
import { CircleAlert, RefreshCw } from "lucide-react"
import { Button } from "./Button"

export interface ErrorStateProps {
  title?: ReactNode
  /** Human message — pass getErrorMessage(err). */
  message?: ReactNode
  onRetry?: () => void
  retrying?: boolean
  /** "inline" = slim banner inside a card · "block" = centred panel. */
  variant?: "inline" | "block"
  className?: string
}

/** Recoverable error with an optional retry. Never show raw stack traces. */
export function ErrorState({
  title = "Couldn't load this", message, onRetry, retrying, variant = "block", className,
}: ErrorStateProps) {
  if (variant === "inline") {
    return (
      <div role="alert" data-load-failed={retrying ? undefined : ""} className={clsx("flex items-start gap-3 rounded-md border border-gl-red/20 bg-gl-red-soft/60 px-4 py-3", className)}>
        <CircleAlert aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-gl-red-ink" />
        <div className="min-w-0 flex-1 text-sm">
          <p className="font-semibold text-gl-red-ink">{title}</p>
          {message && <p className="mt-0.5 text-gl-red-ink/90">{message}</p>}
        </div>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            disabled={retrying}
            className="shrink-0 rounded-pill px-2 py-1 text-sm font-semibold text-gl-red-ink underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gl-red disabled:opacity-50"
          >
            {retrying ? "Retrying…" : "Retry"}
          </button>
        )}
      </div>
    )
  }
  return (
    <div role="alert" data-load-failed={retrying ? undefined : ""} className={clsx("flex flex-col items-center justify-center gap-3 py-12 text-center", className)}>
      <div aria-hidden="true" className="flex h-14 w-14 items-center justify-center rounded-lg bg-gl-red-soft text-gl-red-ink">
        <CircleAlert className="h-6 w-6" />
      </div>
      <p className="font-display text-h4 font-semibold text-gl-ink">{title}</p>
      {message && <p className="max-w-sm text-sm text-gl-stone-500">{message}</p>}
      {onRetry && (
        <Button variant="secondary" size="sm" onClick={onRetry} loading={retrying} leftIcon={<RefreshCw />} className="mt-1">
          Try again
        </Button>
      )}
    </div>
  )
}
