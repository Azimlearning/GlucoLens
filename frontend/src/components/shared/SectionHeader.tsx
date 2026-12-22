import type { ReactNode } from "react"
import clsx from "clsx"

export interface SectionHeaderProps {
  title: ReactNode
  eyebrow?: ReactNode
  description?: ReactNode
  action?: ReactNode
  icon?: ReactNode
  as?: "h2" | "h3"
  className?: string
}

/** Heading for a group of cards within a page. */
export function SectionHeader({ title, eyebrow, description, action, icon, as: H = "h2", className }: SectionHeaderProps) {
  return (
    <div className={clsx("mb-4 flex items-end justify-between gap-3", className)}>
      <div className="flex min-w-0 items-center gap-3">
        {icon}
        <div className="min-w-0">
          {eyebrow && <p className="eyebrow mb-1">{eyebrow}</p>}
          <H className="font-display text-h4 font-semibold text-gl-ink">{title}</H>
          {description && <p className="mt-0.5 text-sm text-gl-stone-500">{description}</p>}
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  )
}
