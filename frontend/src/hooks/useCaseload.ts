import { api } from "@/lib/api"
import type { CaseloadItem } from "@/lib/types"
import { useApiQuery } from "./useApiQuery"
import { useAuth } from "@/contexts/AuthContext"

/** Dietitian caseload from GET /patients (sorted by risk, highest first). */
export function useCaseload(): {
  caseload: CaseloadItem[]
  loading: boolean
  error: string | null
  refetch: () => Promise<void>
} {
  const { user } = useAuth()
  const enabled = user?.role === "dietitian"
  const { data, loading, error, refetch } = useApiQuery(() => api.getCaseload(), [user?.uid], {
    enabled,
    cacheKey: `caseload/${user?.uid}`,
  })
  return { caseload: data ?? [], loading, error, refetch }
}
