import clsx from "clsx"
import { Droplet, TrendingUp, Utensils } from "lucide-react"
import { Badge } from "@/components/shared/Badge"
import type { GlucoseInsight } from "@/lib/types"

const TONE: Record<string, { bar: string; icon: string; badge: "red" | "amber" | "green"; label: string }> = {
  high: { bar: "bg-gl-red", icon: "bg-gl-red-soft text-gl-red-ink", badge: "red", label: "Act now" },
  medium: { bar: "bg-gl-amber", icon: "bg-gl-amber-soft text-gl-amber-ink", badge: "amber", label: "Worth a look" },
  low: { bar: "bg-gl-green", icon: "bg-gl-green-soft text-gl-green-ink", badge: "green", label: "Good" },
}

const KIND_LABEL: Record<string, string> = { reading: "Your reading", trend: "14-day pattern", trigger_food: "Food pattern" }

export interface GlucoseInsightCardProps {
  insight: GlucoseInsight
  className?: string
}

/** One plain-language glucose insight: headline, why, and what to do next. */
export function GlucoseInsightCard({ insight, className }: GlucoseInsightCardProps) {
  const tone = TONE[insight.severity] ?? TONE.medium
  const Icon = insight.kind === "trigger_food" ? Utensils : insight.kind === "trend" ? TrendingUp : Droplet
  return (
    <article className={clsx("relative overflow-hidden rounded-md border border-gl-stone-100 bg-gl-bg-elev p-4 pl-5 shadow-gl-sm", className)}>
      <span aria-hidden="true" className={clsx("absolute inset-y-0 left-0 w-1", tone.bar)} />
      <div className="flex items-start gap-3">
        <span aria-hidden="true" className={clsx("flex h-9 w-9 shrink-0 items-center justify-center rounded-full", tone.icon)}>
          <Icon className="h-[18px] w-[18px]" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="eyebrow">{KIND_LABEL[insight.kind ?? ""] ?? "Insight"}</p>
            <Badge variant={tone.badge} size="sm">{tone.label}</Badge>
          </div>
          <p className="mt-1 text-[15px] font-semibold leading-snug text-gl-ink">{insight.headline}</p>
          {insight.subheadline && <p className="mt-0.5 text-sm text-gl-stone-500">{insight.subheadline}</p>}
          {insight.action && <p className="mt-2 text-sm leading-relaxed text-gl-ink-soft">{insight.action}</p>}
        </div>
      </div>
    </article>
  )
}
