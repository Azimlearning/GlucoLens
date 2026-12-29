import { useCallback, useEffect, useRef, useState } from "react"
import { getErrorMessage } from "@/lib/api"
import { queryCache } from "@/lib/queryCache"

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
 *  - `cacheKey` (must name the endpoint, the uid and every parameter): the last answer shows at once
 *    with loading=false while a fresh one loads in the background.
 *
 * Usage: useApiQuery(() => api.getCaseload(), [uid], { enabled: !!uid, cacheKey: `caseload/${uid}` })
 */
export function useApiQuery<T>(
  fetcher: () => Promise<T>,
  deps: React.DependencyList,
  options: { enabled?: boolean; cacheKey?: string } = {},
): ApiQueryState<T> {
  const enabled = options.enabled ?? true
  const cacheKey = enabled ? options.cacheKey ?? null : null
  const [data, setData] = useState<T | null>(() => queryCache.get<T>(cacheKey))
  const [loading, setLoading] = useState<boolean>(enabled && data === null)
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

  const run = useCallback(
    async (background: boolean) => {
      if (!enabled) {
        setLoading(false)
        return
      }
      const id = ++requestId.current
      const current = () => mounted.current && id === requestId.current
      setLoading(!background)
      setError(null)
      try {
        const result = await fetcherRef.current()
        if (current()) {
          queryCache.set(cacheKey, result)
          setData(result)
        }
      } catch (err) {
        if (current()) setError(getErrorMessage(err))
      } finally {
        if (current()) setLoading(false)
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [enabled, cacheKey, ...deps],
  )

  useEffect(() => {
    const known = queryCache.get<T>(cacheKey)
    if (known !== null) setData(known)
    void run(known !== null)
  }, [run, cacheKey])

  const refetch = useCallback(() => run(false), [run])

  return { data, loading, error, refetch, setData }
}
