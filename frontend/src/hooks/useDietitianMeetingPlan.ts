import { useCallback, useEffect, useRef, useState } from "react"
import { api, getErrorMessage } from "@/lib/api"
import type { MeetingPlanResult } from "@/lib/types"

/**
 * Consultation agenda from the Scheduling agent (`api.getMeetingPlan`), with the
 * run's `agent_trace` so the UI can show what really ran.
 * Results are kept per patient; switching patient clears them.
 */
export function useDietitianMeetingPlan(patientId: string | null | undefined) {
  const [result, setResult] = useState<MeetingPlanResult | null>(null)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const current = useRef(patientId)

  useEffect(() => {
    current.current = patientId
    setResult(null)
    setError(null)
    setRunning(false)
  }, [patientId])

  const generate = useCallback(async (): Promise<MeetingPlanResult | null> => {
    if (!patientId) return null
    const forPatient = patientId
    setRunning(true)
    setError(null)
    try {
      const parsed = await api.getMeetingPlan(forPatient)
      if (!parsed.plan.agenda_items.length) {
        // On failure the backend returns an empty plan; its trace note holds a safe, user-facing reason.
        const note = parsed.agent_trace.find((t) => t.agent === "scheduling" && typeof t.note === "string" && t.note)?.note
        throw new Error(note || "The scheduling agent couldn't build an agenda. Please try again.")
      }
      if (current.current === forPatient) setResult(parsed)
      return parsed
    } catch (err) {
      if (current.current === forPatient) setError(getErrorMessage(err, "Couldn't generate the consultation agenda."))
      return null
    } finally {
      if (current.current === forPatient) setRunning(false)
    }
  }, [patientId])

  return { result, running, error, generate }
}
