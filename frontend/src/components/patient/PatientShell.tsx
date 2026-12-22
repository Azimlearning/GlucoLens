import { useMemo, type ReactNode } from "react"
import Head from "next/head"
import { Activity, Camera, HeartHandshake, House, SearchCheck, User, UtensilsCrossed } from "lucide-react"
import { AppShell, type NavItem } from "@/components/shared/AppShell"
import { ProtectedRoute } from "@/components/shared/ProtectedRoute"
import { useAuth } from "@/contexts/AuthContext"
import { usePatientAlerts } from "@/hooks/usePatientRecords"
import { PatientShellContext, type PatientShellValue } from "./PatientShellContext"

export type PatientSection = "home" | "meals" | "trends" | "check" | "care" | "profile" | "log"

export const PATIENT_ROUTES: Record<PatientSection, string> = {
  home: "/patient",
  log: "/patient/log",
  meals: "/patient/history",
  trends: "/patient/trends",
  check: "/patient/check",
  care: "/patient/care",
  profile: "/patient/profile",
}

export interface PatientShellProps {
  active: PatientSection
  /** Browser tab title (prefixed to "· GlucoLens"). */
  pageTitle: string
  /** Top-bar title on small screens. */
  title?: string
  children: ReactNode
}

function ShellInner({ active, pageTitle, title, children }: PatientShellProps) {
  const { user } = useAuth()
  const uid = user?.uid ?? ""
  // `unseen` is the backend's total, so the badge stays right even beyond the 50 loaded alerts.
  const { alerts, unseen, loading, error, refetch, setAlerts } = usePatientAlerts(uid, { limit: 50 })

  const navItems: NavItem<PatientSection>[] = [
    { id: "home", label: "Home", icon: <House />, href: PATIENT_ROUTES.home, badge: unseen },
    { id: "meals", label: "Meals", icon: <UtensilsCrossed />, href: PATIENT_ROUTES.meals },
    { id: "trends", label: "Trends", icon: <Activity />, href: PATIENT_ROUTES.trends },
    { id: "check", label: "Check", icon: <SearchCheck />, href: PATIENT_ROUTES.check },
    { id: "care", label: "Care", icon: <HeartHandshake />, href: PATIENT_ROUTES.care },
    { id: "profile", label: "Profile", icon: <User />, href: PATIENT_ROUTES.profile },
  ]

  const value = useMemo<PatientShellValue>(
    () => ({
      uid,
      firstName: (user?.name ?? "").split(/\s+/)[0] || "there",
      alerts,
      alertsLoading: loading,
      alertsError: error,
      refetchAlerts: refetch,
      setAlerts,
    }),
    [uid, user?.name, alerts, loading, error, refetch, setAlerts],
  )

  return (
    <PatientShellContext.Provider value={value}>
      <Head>
        <title>{`${pageTitle} · GlucoLens`}</title>
      </Head>
      <AppShell
        navItems={navItems}
        activeId={active}
        title={title}
        maxWidth="xl"
        primaryAction={
          // Hidden on the log page itself: the floating button would cover the save bar.
          active === "log"
            ? undefined
            : { label: "Log meal", icon: <Camera />, href: PATIENT_ROUTES.log }
        }
      >
        {children}
      </AppShell>
    </PatientShellContext.Provider>
  )
}

/** Patient app frame: auth guard + AppShell (sidebar / bottom tabs) + shared alert feed. */
export function PatientShell(props: PatientShellProps) {
  return (
    <ProtectedRoute requiredRole="patient">
      <ShellInner {...props} />
    </ProtectedRoute>
  )
}
