import clsx from "clsx"
import { getAgent } from "@/constants/agents"
import type { AgentId } from "@/lib/types"
import { AgentIcon } from "./AgentIcon"

export interface AgentChipProps {
  agent: AgentId
  /** Override the role text (defaults to the registry role, e.g. "Clinical review"). */
  label?: string
  /** Append "· Agent N". */
  showNumber?: boolean
  /** "inline" = subtle attribution line · "pill" = bordered chip */
  variant?: "inline" | "pill"
  className?: string
}

/**
 * Attribution: which agent produced this output. Replaces the old AgentTag.
 *   <AgentChip agent="alert" />  →  [bell] Risk monitoring · Alert agent
 */
export function AgentChip({ agent, label, showNumber = false, variant = "inline", className }: AgentChipProps) {
  const def = getAgent(agent)
  return (
    <span
      className={clsx(
        "inline-flex max-w-full items-center gap-1.5 text-2xs font-semibold uppercase tracking-[0.08em] text-gl-stone-500",
        variant === "pill" && "rounded-pill border border-gl-stone-100 bg-gl-bg-elev py-0.5 pl-0.5 pr-2.5",
        className,
      )}
    >
      <AgentIcon agent={agent} size="xs" decorative />
      <span className="truncate">
        {label ?? def.role}
        <span className="font-medium text-gl-stone-400"> · {def.name} agent{showNumber && def.number ? ` ${def.number}` : ""}</span>
      </span>
    </span>
  )
}
