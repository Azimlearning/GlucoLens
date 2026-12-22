import { useId, useState } from "react"
import clsx from "clsx"
import { ChevronDown } from "lucide-react"
import { getAgent } from "@/constants/agents"
import { summarizeSteps, totalDuration, type PipelineStep } from "@/lib/agentTrace"
import { formatDuration } from "@/lib/format"
import { useAgentPipeline } from "@/hooks/useAgentPipeline"
import type { AgentId, AgentVisualState } from "@/lib/types"
import { AgentIcon } from "./AgentIcon"

export interface AgentPipelineProps {
  /** Expected agents in order, e.g. PIPELINES.meal_upload. */
  agents: readonly AgentId[]
  /** True while the request is in flight → optimistic sequential progress. */
  running?: boolean
  /** Backend `agent_trace` ([{agent,status,duration_ms,note}]); reconciled when running is false. */
  trace?: unknown
  /** vertical = checklist with details · horizontal = compact chain · receipt = collapsible "analysed by N agents" footer */
  variant?: "vertical" | "horizontal" | "receipt"
  title?: string
  /** Show the orchestrator as the conductor in the header. */
  showOrchestrator?: boolean
  surface?: "light" | "ink"
  className?: string
}

const STATUS_TEXT: Record<AgentVisualState, string> = {
  resting: "Ready",
  idle: "Waiting",
  pending: "Waiting",
  running: "Working…",
  done: "Done",
  fallback: "Fallback used",
  error: "Failed",
  skipped: "Skipped",
}

const STATUS_CLASS: Record<AgentVisualState, string> = {
  resting: "text-gl-stone-500",
  idle: "text-gl-stone-500",
  pending: "text-gl-stone-500",
  running: "text-gl-ink",
  done: "text-gl-green-ink",
  fallback: "text-gl-amber-ink",
  error: "text-gl-red-ink",
  skipped: "text-gl-stone-500",
}

const STATUS_CLASS_INK: Record<AgentVisualState, string> = {
  resting: "text-gl-stone-300",
  idle: "text-gl-stone-300",
  pending: "text-gl-stone-300",
  running: "text-gl-bg",
  done: "text-[#9CCBA8]",
  fallback: "text-brand-300",
  error: "text-[#F0A493]",
  skipped: "text-gl-stone-300",
}

function statusLine(step: PipelineStep): string {
  const base = STATUS_TEXT[step.state]
  if ((step.state === "done" || step.state === "fallback") && step.durationMs !== undefined) {
    return `${base} · ${formatDuration(step.durationMs)}`
  }
  return base
}

/** "1 agent" / "3 agents". */
const agentsWord = (n: number) => (n === 1 ? "agent" : "agents")

/**
 * Live view of the multi-agent pipeline. Before the response arrives it shows
 * optimistic sequential progress; once `trace` arrives it shows what really ran
 * (status, timing, fallback notes).
 *
 *   <AgentPipeline agents={PIPELINES.meal_upload} running={loading} trace={result?.agent_trace} />
 */
export function AgentPipeline({
  agents, running = false, trace, variant = "vertical", title = "Agent pipeline", showOrchestrator = true, surface = "light", className,
}: AgentPipelineProps) {
  const { steps } = useAgentPipeline(agents, running, trace)
  const ink = surface === "ink"
  const current = steps.find((s) => s.state === "running")
  const finished = steps.filter((s) => !["pending", "running", "idle", "resting"].includes(s.state)).length
  const progress = steps.length ? Math.round((finished / steps.length) * 100) : 0
  const summary = summarizeSteps(steps)
  const total = totalDuration(steps)
  const ranCount = summary.done + summary.fallback + summary.error

  const live = (
    <p className="sr-only" aria-live="polite">
      {running && current ? `${getAgent(current.agent).name} agent: ${getAgent(current.agent).runningLabel}` : ""}
      {!running && Array.isArray(trace) ? `Analysis complete. ${ranCount} ${agentsWord(ranCount)} ran.` : ""}
    </p>
  )

  if (variant === "receipt") return <PipelineReceipt steps={steps} total={total} ranCount={ranCount} summary={summary} ink={ink} className={className} />

  if (variant === "horizontal") {
    return (
      <div className={clsx("min-w-0", className)}>
        {live}
        <ol className="flex items-start gap-1 overflow-x-auto pb-1" aria-label={title}>
          {steps.map((step, i) => {
            const def = getAgent(step.agent)
            return (
              <li key={step.agent} className="flex shrink-0 items-start">
                <div className="flex w-[4.5rem] flex-col items-center gap-1.5 text-center">
                  <AgentIcon agent={step.agent} state={step.state} size="md" surface={surface} />
                  <span className={clsx("text-2xs font-semibold leading-tight", ink ? "text-gl-stone-200" : "text-gl-stone-600")}>{def.name}</span>
                  <span className={clsx("text-2xs leading-tight", ink ? STATUS_CLASS_INK[step.state] : STATUS_CLASS[step.state])}>
                    {STATUS_TEXT[step.state]}
                  </span>
                </div>
                {i < steps.length - 1 && (
                  <span
                    aria-hidden="true"
                    className={clsx(
                      "mt-5 h-0.5 w-4 shrink-0 rounded-full transition-colors duration-slow",
                      step.state === "done" || step.state === "fallback" ? "bg-gl-green" : ink ? "bg-white/15" : "bg-gl-stone-200",
                    )}
                  />
                )}
              </li>
            )
          })}
        </ol>
      </div>
    )
  }

  // vertical
  return (
    <section aria-label={title} className={clsx("min-w-0", className)}>
      {live}
      <div className="mb-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          {showOrchestrator && <AgentIcon agent="orchestrator" size="sm" state={running ? "running" : "resting"} surface={surface} decorative />}
          <div>
            <p className={clsx("text-sm font-semibold", ink ? "text-gl-bg" : "text-gl-ink")}>{title}</p>
            <p className={clsx("text-xs", ink ? "text-gl-stone-300" : "text-gl-stone-500")}>
              {running
                ? current ? getAgent(current.agent).runningLabel : "Starting…"
                : Array.isArray(trace)
                  ? `${ranCount} of ${steps.length} ${agentsWord(steps.length)} ran${total ? ` · ${formatDuration(total)}` : ""}`
                  : `${steps.length} ${agentsWord(steps.length)}, routed by the orchestrator`}
            </p>
          </div>
        </div>
        {running && <span className={clsx("numeric text-xs font-semibold", ink ? "text-gl-stone-200" : "text-gl-stone-500")}>{progress}%</span>}
      </div>

      {running && (
        <div className={clsx("mb-4 h-1 overflow-hidden rounded-full", ink ? "bg-white/10" : "bg-gl-stone-100")} aria-hidden="true">
          <div className="h-full rounded-full bg-brand-500 transition-[width] duration-slow ease-gl" style={{ width: `${Math.max(progress, 6)}%` }} />
        </div>
      )}

      <ol className="relative">
        {steps.map((step, i) => {
          const def = getAgent(step.agent)
          const last = i === steps.length - 1
          return (
            <li key={step.agent} className="relative flex gap-3 pb-4 last:pb-0">
              {!last && (
                <span
                  aria-hidden="true"
                  className={clsx(
                    "absolute left-5 top-11 -ml-px h-[calc(100%-2.75rem+0.25rem)] w-0.5 rounded-full transition-colors duration-slow",
                    step.state === "done" || step.state === "fallback" ? "bg-gl-green/40" : ink ? "bg-white/10" : "bg-gl-stone-100",
                  )}
                />
              )}
              <AgentIcon agent={step.agent} state={step.state} size="md" surface={surface} decorative />
              <div className="min-w-0 flex-1 pt-0.5">
                <div className="flex items-baseline justify-between gap-3">
                  <p className={clsx("truncate text-sm font-semibold", ink ? "text-gl-bg" : "text-gl-ink", step.state === "pending" && "opacity-60")}>
                    {def.role}
                    <span className={clsx("ml-1.5 text-xs font-medium", ink ? "text-gl-stone-300" : "text-gl-stone-500")}>{def.name} agent</span>
                  </p>
                  <span className={clsx("numeric shrink-0 text-xs font-semibold", ink ? STATUS_CLASS_INK[step.state] : STATUS_CLASS[step.state])}>
                    {statusLine(step)}
                  </span>
                </div>
                <p className={clsx("mt-0.5 text-xs", ink ? "text-gl-stone-300" : "text-gl-stone-500", step.state === "pending" && "opacity-70")}>
                  {step.state === "running" ? def.runningLabel : step.note || def.description}
                </p>
              </div>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

function PipelineReceipt({
  steps, total, ranCount, summary, ink, className,
}: {
  steps: PipelineStep[]
  total: number
  ranCount: number
  summary: ReturnType<typeof summarizeSteps>
  ink: boolean
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const panelId = useId()
  const ran = steps.filter((s) => s.state !== "skipped" && s.state !== "pending")
  return (
    <div className={clsx("rounded-md border", ink ? "border-gl-ink-line" : "border-gl-stone-100 bg-gl-bg-sunk/60", className)}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
      >
        <span className="flex -space-x-1.5">
          {ran.slice(0, 6).map((s) => (
            <AgentIcon key={s.agent} agent={s.agent} size="xs" decorative className={clsx("rounded-full ring-2", ink ? "ring-gl-ink" : "ring-gl-bg-sunk")} />
          ))}
        </span>
        <span className={clsx("min-w-0 flex-1 text-xs", ink ? "text-gl-stone-200" : "text-gl-stone-600")}>
          Analysed by <strong className="font-semibold">{ranCount} {agentsWord(ranCount)}</strong>
          {total ? ` in ${formatDuration(total)}` : ""}
          {summary.fallback > 0 && <span className={ink ? "text-brand-300" : "text-gl-amber-ink"}> · {summary.fallback} fallback</span>}
          {summary.error > 0 && <span className={ink ? "text-[#F0A493]" : "text-gl-red-ink"}> · {summary.error} failed</span>}
        </span>
        <ChevronDown aria-hidden="true" className={clsx("h-4 w-4 shrink-0 transition-transform duration-fast", open && "rotate-180", ink ? "text-gl-stone-300" : "text-gl-stone-500")} />
      </button>
      {open && (
        <ul id={panelId} className={clsx("space-y-2 border-t px-3 py-3 animate-fade-in", ink ? "border-gl-ink-line" : "border-gl-stone-100")}>
          {steps.map((s) => {
            const def = getAgent(s.agent)
            return (
              <li key={s.agent} className="flex items-center gap-2.5">
                <AgentIcon agent={s.agent} size="sm" state={s.state} surface={ink ? "ink" : "light"} decorative />
                <span className={clsx("min-w-0 flex-1 truncate text-xs", ink ? "text-gl-stone-200" : "text-gl-stone-600")}>
                  <span className="font-semibold">{def.role}</span>
                  {s.note ? ` — ${s.note}` : ""}
                </span>
                <span className={clsx("numeric shrink-0 text-2xs font-semibold", ink ? STATUS_CLASS_INK[s.state] : STATUS_CLASS[s.state])}>
                  {statusLine(s)}
                </span>
              </li>
            )
          })}
          <li className={clsx("pt-1 text-2xs uppercase tracking-wider", ink ? "text-gl-stone-400" : "text-gl-stone-500")}>
            MOH CPG T2DM 2020 · GlucoLens multi-agent system
          </li>
        </ul>
      )}
    </div>
  )
}
