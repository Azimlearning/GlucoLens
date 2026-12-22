import { createContext, useContext } from "react"
import type { Alert } from "@/lib/types"

export interface PatientShellValue {
  uid: string
  /** First name for friendly copy ("Rahman"). */
  firstName: string
  /** Alerts for the signed-in patient (polled every 30 s by the shell). */
  alerts: Alert[]
  alertsLoading: boolean
  alertsError: string | null
  refetchAlerts: () => Promise<void>
  setAlerts: React.Dispatch<React.SetStateAction<Alert[] | null>>
}

export const PatientShellContext = createContext<PatientShellValue | null>(null)

/** Data the patient shell already loaded (uid, alert feed). Only valid inside <PatientShell>. */
export function usePatientShell(): PatientShellValue {
  const ctx = useContext(PatientShellContext)
  if (!ctx) throw new Error("usePatientShell must be used inside <PatientShell>")
  return ctx
}
