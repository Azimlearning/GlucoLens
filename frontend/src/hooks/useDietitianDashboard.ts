import { api } from "@/lib/api"
import { asRecord, normalizeAlert, normalizeMisinfo, num } from "@/lib/normalize"
import type { Alert, MisinfoQuery } from "@/lib/types"
import { useAuth } from "@/contexts/AuthContext"
import { useApiQuery } from "./useApiQuery"

/** A health-claim check from one patient in the caseload (tagged by the backend). */
export type CaseloadClaim = MisinfoQuery & { patient_id: string; patient_name: string }

export interface DietitianDashboardStats {
  patients: number
  high_risk: number
  unseen_alerts: number
  undiscussed_misinfo: number
}

export interface DietitianDashboard {
  stats: DietitianDashboardStats
  /** Recent alerts across the caseload, newest first (each tagged with patient_id / patient_name). */
  alerts: Alert[]
  /** Recent health-claim checks across the caseload, newest first. */
  claims: CaseloadClaim[]
  /** One-line, agent-written summary of the caseload (may be empty). */
  summary: string
}

function parse(payload: unknown): DietitianDashboard {
  const p = asRecord(payload)
  // When the Dashboard agent fails or times out the orchestrator returns a fallback
  // ({ error: "dashboard_unavailable" }, no stats). Surface that as an error, not as zeros.
  if (typeof p.error === "string" || !p.stats) {
    throw new Error("The caseload dashboard is taking longer than usual. Please try again.")
  }
  const s = asRecord(p.stats)
  const alerts = (Array.isArray(p.recent_alerts) ? p.recent_alerts : []).map((a) => normalizeAlert(a))
  const claims = (Array.isArray(p.misinfo_log) ? p.misinfo_log : []).map((raw): CaseloadClaim => {
    const r = asRecord(raw)
    const pid = typeof r.patient_id === "string" ? r.patient_id : ""
    return {
      ...normalizeMisinfo(r),
      patient_id: pid,
      patient_name: typeof r.patient_name === "string" && r.patient_name ? r.patient_name : pid,
    }
  })
  return {
    stats: {
      patients: num(s.patients) ?? 0,
      high_risk: num(s.high_risk) ?? 0,
      unseen_alerts: num(s.unseen_alerts) ?? 0,
      undiscussed_misinfo: num(s.undiscussed_misinfo) ?? claims.filter((c) => !c.discussed).length,
    },
    alerts,
    claims,
    summary: typeof p.summary === "string" ? p.summary : "",
  }
}

/**
 * The dietitian's caseload dashboard from GET /dashboard/ (Dashboard agent):
 * caseload-wide stats, recent alerts and health-claim checks, and a summary line.
 * Call `refetch()` after marking alerts seen or claims discussed.
 */
export function useDietitianDashboard() {
  const { user } = useAuth()
  const enabled = user?.role === "dietitian"
  const q = useApiQuery(async () => parse((await api.getDashboard()).dashboard_payload), [user?.uid], {
    enabled,
    cacheKey: `dashboard/${user?.uid}`,
  })
  return { dashboard: q.data, loading: q.loading, error: q.error, refetch: q.refetch, setDashboard: q.setData }
}
