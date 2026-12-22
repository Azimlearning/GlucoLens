/**
 * Pure helpers that turn the backend `agent_trace` into UI pipeline steps.
 */
import { getAgent, isAgentId } from "@/constants/agents"
import type { AgentId, AgentTraceEntry, AgentTraceStatus, AgentVisualState } from "./types"

export interface PipelineStep {
  agent: AgentId
  state: AgentVisualState
  durationMs?: number
  note?: string
}

export function traceStatusToVisual(status: AgentTraceStatus | string): AgentVisualState {
  switch (status) {
    case "ok": return "done"
    case "fallback": return "fallback"
    case "error": return "error"
    case "skipped": return "skipped"
    default: return "done"
  }
}

/** Keep only well-formed trace entries for known agents. */
export function sanitizeTrace(trace: unknown): AgentTraceEntry[] {
  if (!Array.isArray(trace)) return []
  return trace.filter((t): t is AgentTraceEntry => {
    const r = t as Partial<AgentTraceEntry> | null
    return !!r && typeof r.agent === "string" && isAgentId(r.agent)
  })
}

/**
 * Merge the expected agent order with the real trace.
 *  - agents in the trace use its real status/duration (last entry wins on repeats; error is sticky)
 *  - expected agents missing from the trace become "skipped"
 *  - trace agents not in the expected list are appended in trace order
 */
export function reconcileTrace(expected: readonly AgentId[], trace: unknown): PipelineStep[] {
  const clean = sanitizeTrace(trace)
  // Later entries win, except that an error is sticky: once an agent has
  // errored in this run it stays "error" even if a retry later reports ok.
  const byAgent = new Map<string, AgentTraceEntry>()
  for (const entry of clean) {
    const prev = byAgent.get(entry.agent)
    if (prev?.status === "error") continue
    byAgent.set(entry.agent, entry)
  }

  const order: AgentId[] = [...expected]
  for (const entry of clean) {
    if (!order.includes(entry.agent as AgentId)) order.push(entry.agent as AgentId)
  }

  return order.map((agent) => {
    const entry = byAgent.get(agent)
    if (!entry) return { agent, state: "skipped" as const }
    return {
      agent,
      state: traceStatusToVisual(entry.status),
      durationMs: typeof entry.duration_ms === "number" ? entry.duration_ms : undefined,
      note: entry.note,
    }
  })
}

/**
 * Optimistic progress while waiting for a response: given elapsed ms, mark
 * agents done/running/idle using their typical durations. The LAST agent never
 * completes optimistically — it keeps "running" until the real trace arrives.
 */
export function optimisticSteps(expected: readonly AgentId[], elapsedMs: number): PipelineStep[] {
  let cursor = 0
  return expected.map((agent, i) => {
    const span = getAgent(agent).typicalMs
    const start = cursor
    cursor += span
    const isLast = i === expected.length - 1
    if (elapsedMs >= cursor && !isLast) return { agent, state: "done" as const }
    if (elapsedMs >= start) return { agent, state: "running" as const }
    return { agent, state: "pending" as const }
  })
}

export function totalDuration(steps: PipelineStep[]): number {
  return steps.reduce((sum, s) => sum + (s.durationMs ?? 0), 0)
}

export function summarizeSteps(steps: PipelineStep[]): { done: number; fallback: number; error: number; skipped: number } {
  return steps.reduce(
    (acc, s) => {
      if (s.state === "done") acc.done++
      else if (s.state === "fallback") acc.fallback++
      else if (s.state === "error") acc.error++
      else if (s.state === "skipped") acc.skipped++
      return acc
    },
    { done: 0, fallback: 0, error: 0, skipped: 0 },
  )
}
