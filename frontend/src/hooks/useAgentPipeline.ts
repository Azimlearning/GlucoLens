import { useEffect, useMemo, useRef, useState } from "react"
import { optimisticSteps, reconcileTrace, type PipelineStep } from "@/lib/agentTrace"
import type { AgentId } from "@/lib/types"

/**
 * Drives an AgentPipeline: while `running` it advances an optimistic,
 * sequential progress based on each agent's typical duration; once a `trace`
 * is supplied (and running is false) it reconciles to the real agent_trace.
 * With neither, every step is idle.
 */
export function useAgentPipeline(
  agents: readonly AgentId[],
  running: boolean,
  trace?: unknown,
): { steps: PipelineStep[]; elapsedMs: number } {
  const [elapsedMs, setElapsedMs] = useState(0)
  const startRef = useRef<number | null>(null)

  useEffect(() => {
    if (!running) {
      startRef.current = null
      return
    }
    startRef.current = Date.now()
    setElapsedMs(0)
    const id = window.setInterval(() => {
      if (startRef.current !== null) setElapsedMs(Date.now() - startRef.current)
    }, 250)
    return () => window.clearInterval(id)
  }, [running])

  const key = agents.join("|")
  const steps = useMemo<PipelineStep[]>(() => {
    if (running) return optimisticSteps(agents, elapsedMs)
    if (Array.isArray(trace)) return reconcileTrace(agents, trace)
    return agents.map((agent) => ({ agent, state: "pending" as const }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, running, elapsedMs, trace])

  return { steps, elapsedMs }
}
