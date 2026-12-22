import { useCallback, useEffect, useRef, useState } from "react"
import { getErrorMessage } from "@/lib/api"

export interface ApiQueryState<T> {
  data: T | null
  loading: boolean
  /** Human-readable error message (from getErrorMessage), or null. */
  error: string | null
  /** Re-run the fetcher. Resolves when done; never throws. */
  refetch: () => Promise<void>
  /** Locally patch cached data (optimistic updates). */
  setData: React.Dispatch<React.SetStateAction<T | null>>
}

/**
 * Minimal data-fetching hook for REST endpoints.
 *  - `enabled: false` (e.g. no uid yet) skips the request and keeps loading=false.
 *  - Stale responses (from an older key/refetch) are ignored; no state updates after unmount.
 *
 * Usage: const { data, loading, error, refetch } = useApiQuery(() => api.getCaseload(), [uid], { enabled: !!uid })
 */
export function useApiQuery<T>(
  fetcher: () => Promise<T>,
  deps: React.DependencyList,
  options: { enabled?: boolean } = {},
): ApiQueryState<T> {
  const enabled = options.enabled ?? true
  const [data, setData] = useState<T | null>(null)
  const [loading, setLoading] = useState<boolean>(enabled)
  const [error, setError] = useState<string | null>(null)
  const requestId = useRef(0)
  const mounted = useRef(true)
  const fetcherRef = useRef(fetcher)
  fetcherRef.current = fetcher

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const run = useCallback(async () => {
    if (!enabled) {
      setLoading(false)
      return
    }
    const id = ++requestId.current
    setLoading(true)
    setError(null)
    try {
      const result = await fetcherRef.current()
      if (mounted.current && id === requestId.current) setData(result)
    } catch (err) {
      if (mounted.current && id === requestId.current) setError(getErrorMessage(err))
    } finally {
      if (mounted.current && id === requestId.current) setLoading(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, ...deps])

  useEffect(() => {
    void run()
  }, [run])

  return { data, loading, error, refetch: run, setData }
}
