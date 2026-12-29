import { useCallback, useEffect, useRef, type Dispatch, type SetStateAction } from "react"
import { api } from "@/lib/api"
import type { Alert, GlucoseReading, Meal, PatientAlertsResponse } from "@/lib/types"
import { queryCache } from "@/lib/queryCache"
import { useApiQuery } from "./useApiQuery"

/**
 * Backend-backed record lists for one patient (patient self or assigned dietitian).
 * The browser never reads Firestore/RTDB directly — every read goes through the API,
 * which enforces access. Call `refetch()` after a mutation.
 */
const mealsKey = (patientId: string, days: number, limit: number) => `meals/${patientId}/${days}/${limit}`
const glucoseKey = (patientId: string, days: number) => `glucose/${patientId}/${days}`

/** What Meals and Trends open with. Both must ask for exactly this for `prefetchPatientRecords` to help. */
export const RECENT = { days: 30, limit: 300 } as const

/** Load the Meals and Trends data while the patient is still on Home, so those pages open at once. */
export async function prefetchPatientRecords(patientId: string): Promise<void> {
  const mKey = mealsKey(patientId, RECENT.days, RECENT.limit)
  const gKey = glucoseKey(patientId, RECENT.days)
  await Promise.allSettled([
    queryCache.get(mKey) ?? api.getPatientMeals(patientId, RECENT).then((v) => queryCache.set(mKey, v)),
    queryCache.get(gKey) ?? api.getPatientGlucose(patientId, RECENT.days).then((v) => queryCache.set(gKey, v)),
  ])
}

export function usePatientMeals(patientId: string | null | undefined, opts: { days?: number; limit?: number } = {}) {
  const { days = 90, limit = 200 } = opts
  const q = useApiQuery<Meal[]>(() => api.getPatientMeals(patientId as string, { days, limit }), [patientId, days, limit], {
    enabled: !!patientId,
    cacheKey: mealsKey(patientId ?? "", days, limit),
  })
  return { meals: q.data ?? [], loading: q.loading, error: q.error, refetch: q.refetch, setMeals: q.setData }
}

export function usePatientGlucose(patientId: string | null | undefined, days = 30) {
  const q = useApiQuery<GlucoseReading[]>(() => api.getPatientGlucose(patientId as string, days), [patientId, days], {
    enabled: !!patientId,
    cacheKey: glucoseKey(patientId ?? "", days),
  })
  return { readings: q.data ?? [], loading: q.loading, error: q.error, refetch: q.refetch, setReadings: q.setData }
}

const countUnseen = (list: Alert[] | null | undefined) => (list ?? []).filter((a) => !a.seen).length

/** Alerts fetched by each background check: enough to spot a new one. */
const POLL_PEEK = 5

/**
 * Alerts for one patient (newest `limit`), plus `unseen`: the backend's total unseen count,
 * which can exceed the loaded list. `setAlerts` patches the list locally and keeps `unseen`
 * in step. Every `pollMs` (default 60 s) a cheap check reads the newest few alerts and the
 * unseen count, and the full list is re-fetched only when either changed, so an open tab
 * costs a handful of database reads a minute. Polling pauses while the tab is hidden and
 * checks once when it becomes visible again.
 */
export function usePatientAlerts(patientId: string | null | undefined, opts: { limit?: number; pollMs?: number } = {}) {
  const { limit = 50, pollMs = 60_000 } = opts
  const q = useApiQuery<PatientAlertsResponse>(() => api.getPatientAlerts(patientId as string, limit), [patientId, limit], {
    enabled: !!patientId,
    cacheKey: `alerts/${patientId}/${limit}`,
  })
  const { refetch, setData } = q
  const latest = useRef<PatientAlertsResponse | null>(null)
  latest.current = q.data ?? null
  const setAlerts: Dispatch<SetStateAction<Alert[] | null>> = useCallback(
    (action) =>
      setData((prev) => {
        const before = prev?.alerts ?? null
        const after = (typeof action === "function" ? action(before) : action) ?? []
        const seenNow = countUnseen(before) - countUnseen(after)
        return { alerts: after, unseen: Math.max(countUnseen(after), (prev?.unseen ?? 0) - seenNow) }
      }),
    [setData],
  )
  useEffect(() => {
    if (!patientId || pollMs <= 0) return
    let busy = false
    const check = async () => {
      if (busy || document.visibilityState !== "visible") return
      busy = true
      try {
        const peek = await api.getPatientAlerts(patientId, POLL_PEEK)
        const current = latest.current
        const newestId = (list: Alert[] | undefined) => list?.[0]?.alert_id ?? null
        if (!current || peek.unseen !== current.unseen || newestId(peek.alerts) !== newestId(current.alerts)) {
          await refetch()
        }
      } catch {
        // Background check only: the visible list keeps its last good state.
      } finally {
        busy = false
      }
    }
    const id = window.setInterval(() => void check(), pollMs)
    const onVisible = () => { if (document.visibilityState === "visible") void check() }
    document.addEventListener("visibilitychange", onVisible)
    return () => {
      window.clearInterval(id)
      document.removeEventListener("visibilitychange", onVisible)
    }
  }, [patientId, pollMs, refetch])
  return {
    alerts: q.data?.alerts ?? [],
    unseen: q.data?.unseen ?? 0,
    loading: q.loading,
    error: q.error,
    refetch: q.refetch,
    setAlerts,
  }
}
