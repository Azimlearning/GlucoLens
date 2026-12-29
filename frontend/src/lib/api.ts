/**
 * Typed backend client. Every endpoint in the API contract has one function here;
 * components and hooks never build URLs themselves.
 *
 *  - Attaches the Firebase ID token to every request.
 *  - On 401: force-refreshes the token and retries ONCE; if still 401, signs the
 *    user out (AuthContext + ProtectedRoute then route to "/"). No hard redirects,
 *    so there are no redirect loops.
 *  - Pipeline endpoints get long timeouts (GPT-4o / Tavily can take 30–60 s).
 *  - Functions return the response BODY (already typed / normalized), not the
 *    axios response.
 *  - Use `getErrorMessage(err)` for any user-facing error text.
 */
import axios, { AxiosError, type AxiosRequestConfig, type InternalAxiosRequestConfig } from "axios"
import { auth } from "./firebase"
import { API_URL, TIMEOUTS } from "./constants"
import { queryCache } from "./queryCache"
import {
  normalizeAlert,
  normalizeCaseloadItem,
  normalizeGlucose,
  normalizeMeal,
  normalizeMeetingPlan,
  normalizeOverview,
  normalizeProfile,
  normalizeUserDoc,
} from "./normalize"
import type {
  AlertsRecentResponse,
  AlertsSeenResponse,
  CaseloadItem,
  DashboardResponse,
  GlucoseContext,
  GlucoseEntryResponse,
  GlucoseReading,
  HealthResponse,
  Meal,
  MealConfirmRequest,
  MealConfirmResponse,
  MealType,
  MealUploadResponse,
  MeetingPlanResponse,
  MeetingPlanResult,
  MisinfoCheckResponse,
  PatientAlertsResponse,
  PatientDetailResponse,
  PatientOverview,
  WeeklyReportResponse,
  Alert,
} from "./types"

// ─── Client & interceptors ───────────────────────────────────────────────────

const apiClient = axios.create({ baseURL: API_URL, timeout: TIMEOUTS.default })

type RetriableConfig = InternalAxiosRequestConfig & { _retried?: boolean }

apiClient.interceptors.request.use(async (config) => {
  const user = auth.currentUser
  if (user) {
    const token = await user.getIdToken()
    config.headers.set("Authorization", `Bearer ${token}`)
  }
  return config
})

let signingOut = false

apiClient.interceptors.response.use(
  (response) => {
    // A write can change any list, so no page may open with what it showed before it.
    if (response.config.method !== "get") queryCache.clear()
    return response
  },
  async (error: AxiosError) => {
    const config = error.config as RetriableConfig | undefined
    if (error.response?.status === 401 && config && !config._retried && auth.currentUser) {
      config._retried = true
      try {
        const token = await auth.currentUser.getIdToken(true)
        config.headers.set("Authorization", `Bearer ${token}`)
        return apiClient.request(config)
      } catch {
        /* fall through to sign-out */
      }
    }
    if (error.response?.status === 401 && auth.currentUser && !signingOut) {
      signingOut = true
      auth.signOut().finally(() => {
        signingOut = false
      })
    }
    return Promise.reject(error)
  },
)

// ─── Error helpers ───────────────────────────────────────────────────────────

/** Best human-readable message for any thrown value (axios, Error, string). */
export function getErrorMessage(err: unknown, fallback = "Something went wrong. Please try again."): string {
  if (axios.isAxiosError(err)) {
    const data = err.response?.data as Record<string, unknown> | undefined
    const detail = data?.detail
    if (typeof detail === "string" && detail) return detail
    if (Array.isArray(detail) && detail.length) {
      // FastAPI 422 validation errors: [{loc, msg, type}]
      const first = detail[0] as { msg?: string; loc?: unknown[] }
      const field = Array.isArray(first?.loc) ? String(first.loc[first.loc.length - 1]) : ""
      return first?.msg ? `${field ? `${field}: ` : ""}${first.msg}` : fallback
    }
    if (typeof data?.error === "string" && data.error) return data.error
    if (err.code === "ECONNABORTED") return "The request took too long. Please try again."
    if (!err.response) return "Can't reach the GlucoLens server. Check your connection and try again."
    if (err.response.status === 401) return "Your session has expired. Please sign in again."
    if (err.response.status === 403) return "You don't have access to this."
    if (err.response.status === 404) return "We couldn't find that."
    if (err.response.status >= 500) return "The server hit a problem. Please try again in a moment."
    return fallback
  }
  if (err instanceof Error && err.message) return err.message
  if (typeof err === "string" && err) return err
  return fallback
}

/** HTTP status of an API error, or null. */
export function getErrorStatus(err: unknown): number | null {
  return axios.isAxiosError(err) ? err.response?.status ?? null : null
}

// ─── Small helpers ───────────────────────────────────────────────────────────

const pipeline: AxiosRequestConfig = { timeout: TIMEOUTS.pipeline }

async function get<T>(url: string, config?: AxiosRequestConfig): Promise<T> {
  const { data } = await apiClient.get<T>(url, config)
  return data
}

async function post<T>(url: string, body?: unknown, config?: AxiosRequestConfig): Promise<T> {
  const { data } = await apiClient.post<T>(url, body ?? {}, config)
  return data
}

/** Blob downloads: parse a JSON error body so getErrorMessage can read `detail`. */
async function getBlob(url: string): Promise<Blob> {
  try {
    return await get<Blob>(url, { responseType: "blob", timeout: TIMEOUTS.download })
  } catch (err) {
    if (axios.isAxiosError(err) && err.response?.data instanceof Blob) {
      try {
        err.response.data = JSON.parse(await err.response.data.text())
      } catch {
        /* not JSON — leave as is */
      }
    }
    throw err
  }
}

function enc(id: string): string {
  return encodeURIComponent(id)
}

/** Trigger a browser download for a Blob. */
export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// ─── Endpoints ───────────────────────────────────────────────────────────────

/** Accepts either a bare array or an envelope like {meals: [...]} and returns the list. */
function listFrom(data: unknown, ...keys: string[]): unknown[] {
  if (Array.isArray(data)) return data
  if (data && typeof data === "object") {
    for (const k of keys) {
      const v = (data as Record<string, unknown>)[k]
      if (Array.isArray(v)) return v
    }
  }
  return []
}

export const api = {
  // Health
  // /health is mounted at the server root, not under /api/v1 (absolute URL overrides baseURL).
  health: () => get<HealthResponse>(new URL("/health", API_URL).toString()),

  // Meals (patient)
  /** Analyse a photo. dry_run=true (default) never saves or raises alerts. */
  uploadMeal: (imageBase64: string, mealType: MealType = "unspecified", dryRun = true) =>
    post<MealUploadResponse>("/meals/upload", { image_base64: imageBase64, meal_type: mealType, dry_run: dryRun }, pipeline),

  /** Save an analysed meal; the backend then runs the alert agent for it. */
  confirmMeal: async (payload: MealConfirmRequest): Promise<MealConfirmResponse> => {
    const data = await post<MealConfirmResponse>("/meals/confirm", payload, pipeline)
    return { ...data, alerts: (data.alerts ?? []).map((a) => normalizeAlert(a)) }
  },

  getMeal: async (mealId: string): Promise<Meal> => normalizeMeal(await get<unknown>(`/meals/${enc(mealId)}`), mealId),

  deleteMeal: async (mealId: string): Promise<void> => {
    await apiClient.delete(`/meals/${enc(mealId)}`)
  },

  // Glucose (patient)
  logGlucose: async (valueMmol: number, context: GlucoseContext = "random", timestamp?: string): Promise<GlucoseEntryResponse> => {
    const data = await post<GlucoseEntryResponse>("/glucose/entry", { glucose_value: valueMmol, context, timestamp }, pipeline)
    return { ...data, alerts: (data.alerts ?? []).map((a) => normalizeAlert(a)), glucose_insights: data.glucose_insights ?? [] }
  },

  // Misinformation (patient)
  checkMisinfo: (rawQuery: string) => post<MisinfoCheckResponse>("/misinfo/check", { raw_query: rawQuery }, pipeline),

  // Reports
  generateReport: () => post<WeeklyReportResponse>("/reports/weekly", {}, pipeline),
  downloadReport: () => getBlob("/reports/download"),
  generateReportForPatient: (patientId: string) =>
    post<WeeklyReportResponse>(`/reports/weekly/${enc(patientId)}`, {}, pipeline),
  downloadReportForPatient: (patientId: string) => getBlob(`/reports/download/${enc(patientId)}`),

  // Dashboard
  getDashboard: (patientId?: string) =>
    get<DashboardResponse>("/dashboard/", { params: patientId ? { patient_id: patientId } : {}, timeout: TIMEOUTS.pipeline }),

  // Alerts
  markAlertsSeen: (alertIds: string[]) => post<AlertsSeenResponse>("/alerts/seen", { alert_ids: alertIds }),
  getRecentAlerts: async (limit = 20): Promise<Alert[]> => {
    const data = await get<AlertsRecentResponse | Alert[]>("/alerts/recent", { params: { limit } })
    const list = Array.isArray(data) ? data : data.alerts ?? []
    return list.map((a) => normalizeAlert(a))
  },

  // Patients (dietitian, or patient self)
  getCaseload: async (): Promise<CaseloadItem[]> => {
    const data = await get<{ caseload?: unknown[] }>("/patients")
    return (data.caseload ?? []).map(normalizeCaseloadItem)
  },
  getPatient: async (patientId: string): Promise<PatientDetailResponse> => {
    const data = await get<{ user?: unknown; profile?: unknown }>(`/patients/${enc(patientId)}`)
    return { user: normalizeUserDoc(data.user, patientId), profile: normalizeProfile(data.profile ?? data, patientId) }
  },
  getPatientOverview: async (patientId: string): Promise<PatientOverview> =>
    normalizeOverview(await get<unknown>(`/patients/${enc(patientId)}/overview`, pipeline), patientId),
  /** Longer meal history for one patient (newest first). Patient self or assigned dietitian. */
  getPatientMeals: async (patientId: string, opts: { days?: number; limit?: number } = {}): Promise<Meal[]> => {
    const data = await get<unknown>(`/patients/${enc(patientId)}/meals`, { params: { days: opts.days ?? 90, limit: opts.limit ?? 200 } })
    return listFrom(data, "meals").map((m) => normalizeMeal(m))
  },
  /** Glucose readings for one patient (newest first). */
  getPatientGlucose: async (patientId: string, days = 30): Promise<GlucoseReading[]> => {
    const data = await get<unknown>(`/patients/${enc(patientId)}/glucose`, { params: { days } })
    return listFrom(data, "glucose", "readings").map((g) => normalizeGlucose(g))
  },
  /** Alerts for one patient (newest first), plus the patient's total unseen count. */
  getPatientAlerts: async (patientId: string, limit = 50): Promise<PatientAlertsResponse> => {
    const data = await get<unknown>(`/patients/${enc(patientId)}/alerts`, { params: { limit } })
    const alerts = listFrom(data, "alerts").map((a) => normalizeAlert(a))
    const unseen = data && typeof data === "object" && !Array.isArray(data) ? (data as { unseen?: unknown }).unseen : undefined
    return { alerts, unseen: typeof unseen === "number" ? unseen : alerts.filter((a) => !a.seen).length }
  },
  markMisinfoDiscussed: (patientId: string, queryId: string) =>
    post<{ success: boolean }>(`/patients/${enc(patientId)}/misinfo/${enc(queryId)}/discussed`),

  // Scheduling
  /** Consultation agenda from the Scheduling agent, with the trace of the run that built it. */
  getMeetingPlan: async (patientId: string): Promise<MeetingPlanResult> => {
    const data = await post<MeetingPlanResponse>(`/scheduling/meeting-plan/${enc(patientId)}`, {}, pipeline)
    return {
      plan: normalizeMeetingPlan(data?.meeting_plan),
      agent_trace: Array.isArray(data?.agent_trace) ? data.agent_trace : [],
    }
  },
}

export type Api = typeof api

/** Raw axios instance — prefer `api.*`. Exported for rare one-off calls. */
export default apiClient
