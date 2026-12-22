import type { ReactNode } from "react"
import { Inbox, Users } from "lucide-react"
import { AppShell, type NavItem } from "@/components/shared/AppShell"
import { ProtectedRoute } from "@/components/shared/ProtectedRoute"

export type DietitianNavId = "caseload" | "inbox"

export interface DietitianShellProps {
  active: DietitianNavId
  /** Unseen alerts + undiscussed claims across the caseload (shown on the Inbox item when known). */
  inboxCount?: number
  /** Top-bar title (not a heading; the page's PageHeader owns the h1). */
  title?: ReactNode
  headerActions?: ReactNode
  children: ReactNode
}

/** Dietitian app frame: role guard + AppShell with Caseload and Inbox. */
export function DietitianShell({ active, inboxCount, title, headerActions, children }: DietitianShellProps) {
  const nav: NavItem<DietitianNavId>[] = [
    { id: "caseload", label: "Caseload", icon: <Users aria-hidden="true" />, href: "/dietitian" },
    { id: "inbox", label: "Inbox", icon: <Inbox aria-hidden="true" />, href: "/dietitian/inbox", badge: inboxCount },
  ]
  return (
    <ProtectedRoute requiredRole="dietitian">
      <AppShell navItems={nav} activeId={active} title={title} headerActions={headerActions} maxWidth="full">
        <div className="mx-auto w-full max-w-[1320px]">{children}</div>
      </AppShell>
    </ProtectedRoute>
  )
}
