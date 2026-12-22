import { useEffect, type ReactNode } from "react"
import { useRouter } from "next/router"
import { useAuth } from "@/contexts/AuthContext"
import { ROLE_HOME } from "@/lib/constants"
import type { UserRole } from "@/lib/types"
import { FullPageLoader } from "./FullPageLoader"

interface ProtectedRouteProps {
  children: ReactNode
  /** Only this role may view the page; the other role is sent to its own home. */
  requiredRole?: UserRole
}

/**
 * Guards a page: shows a branded loader (never a flash of protected content)
 * until auth resolves, sends signed-out users to "/" and wrong-role users home.
 */
export function ProtectedRoute({ children, requiredRole }: ProtectedRouteProps) {
  const { user, loading } = useAuth()
  const router = useRouter()
  const allowed = !!user && (!requiredRole || user.role === requiredRole)

  useEffect(() => {
    if (loading || !router.isReady) return
    if (!user) {
      void router.replace("/")
    } else if (requiredRole && user.role !== requiredRole) {
      void router.replace(ROLE_HOME[user.role])
    }
  }, [user, loading, requiredRole, router])

  if (loading || !allowed) return <FullPageLoader label={loading ? "Loading GlucoLens…" : "Redirecting…"} />
  return <>{children}</>
}
