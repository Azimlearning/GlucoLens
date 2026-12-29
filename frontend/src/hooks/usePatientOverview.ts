import { api } from "@/lib/api"
import type { PatientOverview } from "@/lib/types"
import { useApiQuery } from "./useApiQuery"

/**
 * Everything a dietitian (or the patient themself) needs for one patient, from
 * GET /patients/{id}/overview: user, profile, 14 days of meals + glucose,
 * recent alerts + misinfo, and summary stats. Call `refetch()` after mutations.
 */
export function usePatientOverview(patientId: string | null | undefined): {
  overview: PatientOverview | null
  loading: boolean
  error: string | null
  refetch: () => Promise<void>
  setOverview: React.Dispatch<React.SetStateAction<PatientOverview | null>>
} {
  const { data, loading, error, refetch, setData } = useApiQuery(
    () => api.getPatientOverview(patientId as string),
    [patientId],
    { enabled: !!patientId, cacheKey: `overview/${patientId}` },
  )
  return { overview: data, loading, error, refetch, setOverview: setData }
}
