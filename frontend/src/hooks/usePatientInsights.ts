import { api } from "@/lib/api"
import type { GlucoseInsight } from "@/lib/types"
import { useApiQuery } from "./useApiQuery"

export interface PatientInsightsPayload {
  /** Glucose agent insights ({kind, headline, subheadline, severity, action, ...}). */
  glucose_insights: GlucoseInsight[]
  /** Short AI summary of the patient's day (may be empty). */
  summary: string
}

/**
 * The signed-in patient's dashboard payload from GET /dashboard/ (glucose agent + dashboard agent,
 * cached server-side). Exposes only what patient screens read: glucose insights and the summary line.
 */
export function usePatientInsights(uid: string) {
  const q = useApiQuery<PatientInsightsPayload>(
    async () => {
      const res = await api.getDashboard()
      const p = (res.dashboard_payload ?? {}) as Record<string, unknown>
      return {
        glucose_insights: Array.isArray(p.glucose_insights) ? (p.glucose_insights as GlucoseInsight[]) : [],
        summary: typeof p.summary === "string" ? p.summary : "",
      }
    },
    [uid],
    { enabled: !!uid, cacheKey: `insights/${uid}` },
  )
  return { insights: q.data?.glucose_insights ?? [], summary: q.data?.summary ?? "", loading: q.loading, error: q.error, refetch: q.refetch }
}
