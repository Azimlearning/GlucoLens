import { forwardRef, type HTMLAttributes, type ReactNode } from "react"
import clsx from "clsx"

export type CardVariant = "default" | "elevated" | "ink" | "sunken" | "outline"

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  /** default = paper card · elevated = lifted · ink = dark hero surface · sunken = well · outline = no fill */
  variant?: CardVariant
  /** Inner padding. Use "none" when composing with CardHeader/CardSection. */
  padding?: "none" | "sm" | "md" | "lg"
  /** @deprecated use variant="elevated" */
  elevated?: boolean
  as?: "div" | "section" | "article"
}

const VARIANTS: Record<CardVariant, string> = {
  default:  "bg-gl-bg-elev border border-gl-stone-100 shadow-gl-sm",
  elevated: "bg-gl-bg-elev border border-gl-stone-100 shadow-gl",
  ink:      "bg-gl-ink text-gl-bg border border-gl-ink shadow-gl-ink gl-grain-ink relative overflow-hidden",
  sunken:   "bg-gl-bg-sunk border border-gl-stone-100",
  outline:  "bg-transparent border border-gl-stone-200",
}

const PADDING = { none: "", sm: "p-4", md: "p-5 sm:p-6", lg: "p-6 sm:p-8" }

/**
 * Surface container. Compose with slots:
 *   <Card padding="none"><CardHeader title="Meals" action={…} /><CardSection>…</CardSection></Card>
 */
export const Card = forwardRef<HTMLDivElement, CardProps>(function Card(
  { variant, padding = "md", elevated, as: Tag = "div", className, children, ...props },
  ref,
) {
  const v: CardVariant = variant ?? (elevated ? "elevated" : "default")
  return (
    <Tag ref={ref as never} className={clsx("rounded-lg", VARIANTS[v], PADDING[padding], className)} {...props}>
      {children}
    </Tag>
  )
})

export interface CardHeaderProps {
  title: ReactNode
  /** Small uppercase line above the title. */
  eyebrow?: ReactNode
  description?: ReactNode
  /** Right-aligned slot (button, link, badge). */
  action?: ReactNode
  /** Leading icon / AgentIcon. */
  icon?: ReactNode
  /** Use on ink cards. */
  inverted?: boolean
  className?: string
  /** Heading level for document outline (default h2). */
  as?: "h2" | "h3" | "h4"
}

/** Card title row — slot for Card. */
export function CardHeader({ title, eyebrow, description, action, icon, inverted, className, as: H = "h2" }: CardHeaderProps) {
  return (
    <div className={clsx("flex items-start justify-between gap-3 px-5 pt-5 sm:px-6 sm:pt-6", className)}>
      <div className="flex min-w-0 items-start gap-3">
        {icon && <div className="shrink-0">{icon}</div>}
        <div className="min-w-0">
          {eyebrow && <p className={clsx("eyebrow mb-1", inverted && "!text-gl-stone-300")}>{eyebrow}</p>}
          <H className={clsx("font-display text-h4 leading-tight", inverted ? "text-gl-bg" : "text-gl-ink")}>{title}</H>
          {description && (
            <p className={clsx("mt-1 text-sm", inverted ? "text-gl-stone-200" : "text-gl-stone-500")}>{description}</p>
          )}
        </div>
      </div>
      {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
    </div>
  )
}

export interface CardSectionProps extends HTMLAttributes<HTMLDivElement> {
  /** Draw a hairline above the section. */
  divided?: boolean
  inverted?: boolean
}

/** Padded body region — slot for Card. */
export function CardSection({ divided, inverted, className, children, ...props }: CardSectionProps) {
  return (
    <div
      className={clsx(
        "px-5 py-5 sm:px-6",
        divided && (inverted ? "border-t border-gl-ink-line" : "border-t border-gl-stone-100"),
        className,
      )}
      {...props}
    >
      {children}
    </div>
  )
}
