import type { ReactNode } from "react"
import clsx from "clsx"
import { Inbox } from "lucide-react"

export interface EmptyStateProps {
  title: ReactNode
  description?: ReactNode
  icon?: ReactNode
  /** Primary next step, e.g. <Button>Log a meal</Button>. */
  action?: ReactNode
  /** "compact" for inside cards/lists. */
  size?: "compact" | "default"
  className?: string
}

/** What to show when there is no data yet — always suggest the next step. */
export function EmptyState({ title, description, icon, action, size = "default", className }: EmptyStateProps) {
  return (
    <div className={clsx("flex flex-col items-center justify-center text-center", size === "compact" ? "gap-2 py-8" : "gap-3 py-14", className)}>
      <div
        aria-hidden="true"
        className={clsx(
          "flex items-center justify-center rounded-lg border border-gl-stone-100 bg-gl-bg-sunk text-gl-stone-400",
          size === "compact" ? "h-10 w-10 [&_svg]:h-5 [&_svg]:w-5" : "h-14 w-14 [&_svg]:h-6 [&_svg]:w-6",
        )}
      >
        {icon ?? <Inbox />}
      </div>
      <p className={clsx("font-display font-semibold text-gl-ink", size === "compact" ? "text-base" : "text-h4")}>{title}</p>
      {description && <p className="max-w-sm text-sm text-gl-stone-500">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  )
}
