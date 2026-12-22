import { useId } from "react"
import clsx from "clsx"
import { Pill, ShieldAlert } from "lucide-react"
import { AgentChip } from "@/components/shared/AgentChip"
import { Badge, type BadgeVariant } from "@/components/shared/Badge"
import { titleCase } from "@/lib/format"
import type { DrugInteraction } from "@/lib/types"

export interface DrugInteractionsCardProps {
  interactions: DrugInteraction[]
  className?: string
}

function severityVariant(s: string): BadgeVariant {
  const v = s.toLowerCase()
  if (v === "high" || v === "critical" || v === "severe") return "red"
  if (v === "moderate" || v === "medium") return "amber"
  return "default"
}

/**
 * Medicine–food interaction warning. Shown first on a screen (before any good news),
 * firm but calm: what to watch, and to talk to the care team — never "stop your medicine".
 */
export function DrugInteractionsCard({ interactions, className }: DrugInteractionsCardProps) {
  const titleId = useId()
  if (!interactions.length) return null
  return (
    <section
      aria-labelledby={titleId}
      className={clsx("relative overflow-hidden rounded-lg border border-gl-red/25 bg-gl-red-soft/50 p-5 sm:p-6", className)}
    >
      <span aria-hidden="true" className="absolute inset-y-0 left-0 w-1.5 bg-gl-red" />
      <div className="flex items-start gap-3">
        <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gl-red text-white">
          <ShieldAlert className="h-6 w-6" />
        </span>
        <div className="min-w-0">
          <p className="eyebrow !text-gl-red-ink">Medicine check</p>
          <h2 id={titleId} className="font-display text-h4 font-semibold text-gl-ink">
            {interactions.length === 1 ? "This meal may affect your medicine" : `This meal may affect your medicines (${interactions.length})`}
          </h2>
          <p className="mt-1 text-sm text-gl-ink-soft">
            Keep taking your medicine as prescribed. Read the note below and mention it to your dietitian or doctor.
          </p>
        </div>
      </div>
      <ul className="mt-4 space-y-2.5">
        {interactions.map((d, i) => (
          <li key={`${d.food}-${d.medication}-${i}`} className="rounded-md border border-gl-red/15 bg-gl-bg-elev p-4">
            <div className="flex flex-wrap items-center gap-2">
              <Pill aria-hidden="true" className="h-4 w-4 text-gl-red-ink" />
              <p className="min-w-0 flex-1 text-[15px] font-semibold text-gl-ink">
                {titleCase(d.food) || "This food"} <span className="font-normal text-gl-stone-500">with</span> {titleCase(d.medication) || "your medicine"}
              </p>
              <Badge variant={severityVariant(d.severity)}>{titleCase(d.severity) || "Caution"}</Badge>
            </div>
            {d.note && <p className="mt-2 text-sm leading-relaxed text-gl-ink-soft">{d.note}</p>}
          </li>
        ))}
      </ul>
      <AgentChip agent="clinical" label="Medicine safety check" className="mt-4" />
    </section>
  )
}
