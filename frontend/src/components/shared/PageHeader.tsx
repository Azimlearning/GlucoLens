import type { ReactNode } from "react"
import Link from "next/link"
import clsx from "clsx"
import { ArrowLeft } from "lucide-react"

export interface PageHeaderProps {
  title: ReactNode
  eyebrow?: ReactNode
  description?: ReactNode
  /** Right-aligned actions (buttons). Wrap below the title on mobile. */
  actions?: ReactNode
  /** Back link shown above the title. */
  back?: { href: string; label: string }
  /** Extra content under the header (tabs, meta row). */
  children?: ReactNode
  className?: string
}

/** Top-of-page heading block — one per page, renders the page's <h1>. */
export function PageHeader({ title, eyebrow, description, actions, back, children, className }: PageHeaderProps) {
  return (
    <header className={clsx("mb-6 sm:mb-8", className)}>
      {back && (
        <Link
          href={back.href}
          className="mb-3 inline-flex items-center gap-1.5 rounded-pill text-sm font-semibold text-gl-stone-500 transition-colors hover:text-gl-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
        >
          <ArrowLeft aria-hidden="true" className="h-4 w-4" />
          {back.label}
        </Link>
      )}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          {eyebrow && <p className="eyebrow mb-2">{eyebrow}</p>}
          <h1 className="font-display text-h2 font-semibold text-gl-ink sm:text-h1">{title}</h1>
          {description && <p className="mt-2 max-w-2xl text-body text-gl-stone-500">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children && <div className="mt-5">{children}</div>}
    </header>
  )
}
