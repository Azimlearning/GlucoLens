import { useCallback, useState } from "react"
import { api, getErrorMessage } from "@/lib/api"
import { useToast } from "./useToast"

/**
 * Dietitian mutations with pending state + toasts:
 *  - markSeen(alertIds)                 → POST /alerts/seen
 *  - markDiscussed(patientId, queryId)  → POST /patients/{id}/misinfo/{qid}/discussed
 * Each resolves true on success; callers patch their cached lists optimistically and refetch.
 */
export function useDietitianActions() {
  const toast = useToast()
  const [pendingAlerts, setPendingAlerts] = useState<Set<string>>(() => new Set())
  const [pendingClaims, setPendingClaims] = useState<Set<string>>(() => new Set())

  const markSeen = useCallback(
    async (ids: string[]): Promise<boolean> => {
      const list = ids.filter(Boolean)
      if (!list.length) return false
      setPendingAlerts((s) => new Set([...Array.from(s), ...list]))
      try {
        await api.markAlertsSeen(list)
        toast.success(list.length === 1 ? "Alert marked as seen" : `${list.length} alerts marked as seen`)
        return true
      } catch (err) {
        toast.error("Couldn't mark alerts as seen", getErrorMessage(err))
        return false
      } finally {
        setPendingAlerts((s) => {
          const next = new Set(s)
          list.forEach((id) => next.delete(id))
          return next
        })
      }
    },
    [toast],
  )

  const markDiscussed = useCallback(
    async (patientId: string, queryId: string): Promise<boolean> => {
      setPendingClaims((s) => new Set(s).add(queryId))
      try {
        await api.markMisinfoDiscussed(patientId, queryId)
        toast.success("Marked as discussed")
        return true
      } catch (err) {
        toast.error("Couldn't update the claim", getErrorMessage(err))
        return false
      } finally {
        setPendingClaims((s) => {
          const next = new Set(s)
          next.delete(queryId)
          return next
        })
      }
    },
    [toast],
  )

  return { markSeen, markDiscussed, pendingAlerts, pendingClaims }
}
