/**
 * Normalizers: turn raw Firestore / RTDB / API objects (which mix legacy and
 * new shapes) into the canonical types in `lib/types.ts`.
 *
 * Rules mirror backend/tools/profile_tools.py:
 *  - traffic_light string → { overall: s }; dict keeps keys and gains `overall` (worst band)
 *  - risk = risk_score ?? meal_risk_score
 *  - alert seen = seen ?? read; severity medium→moderate, high→critical, low→minor
 *  - profile: legacy gender/hba1c_percent/diagnosis_year/allergies/dietitian_id → canonical keys
 * Normalizers never throw; missing values become null / [] / sensible defaults.
 */
import type {
  Alert,
  AlertSeverity,
  CaseloadItem,
  ClinicalTargets,
  DrugInteraction,
  EvidenceSource,
  GlucoseContext,
  GlucoseReading,
  Meal,
  MealItem,
  MealType,
  Medication,
  MeetingPlan,
  MeetingPlanTarget,
  MisinfoQuery,
  MisinfoVerdict,
  NutritionTotals,
  PatientOverview,
  PatientRisk,
  PatientRiskDetail,
  Profile,
  RiskBand,
  TrafficLightBand,
  TrafficLightInput,
  TrafficLightMap,
  UserDoc,
} from "./types"
import { RISK_BAND_HIGH, RISK_BAND_MODERATE } from "./constants"

type Raw = Record<string, unknown>

// ─── Primitive coercion helpers ──────────────────────────────────────────────

export function asRecord(v: unknown): Raw {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Raw) : {}
}

export function num(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v)
  return null
}

function numOr(v: unknown, fallback: number): number {
  return num(v) ?? fallback
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() !== "" ? v : null
}

function strArray(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []
}

/** Accept ISO strings, epoch ms/s, Firestore Timestamp-like objects. Returns ISO or "". */
export function toIso(v: unknown): string {
  if (!v) return ""
  if (typeof v === "string") {
    const d = new Date(v)
    return Number.isNaN(d.getTime()) ? "" : d.toISOString()
  }
  if (typeof v === "number") {
    const ms = v < 1e12 ? v * 1000 : v
    return new Date(ms).toISOString()
  }
  const rec = asRecord(v)
  if (typeof rec.toDate === "function") {
    try {
      return (rec.toDate as () => Date)().toISOString()
    } catch {
      return ""
    }
  }
  const seconds = num(rec.seconds ?? rec._seconds)
  return seconds !== null ? new Date(seconds * 1000).toISOString() : ""
}

// ─── Traffic light ───────────────────────────────────────────────────────────

const BAND_RANK: Record<TrafficLightBand, number> = { green: 0, amber: 1, red: 2 }

export function toBand(v: unknown): TrafficLightBand | null {
  if (typeof v !== "string") return null
  const s = v.toLowerCase().trim()
  if (s === "green" || s === "amber" || s === "red") return s
  if (s === "yellow" || s === "orange" || s === "moderate") return "amber"
  if (s === "low") return "green"
  if (s === "high") return "red"
  return null
}

export function worstBand(bands: Array<TrafficLightBand | null | undefined>): TrafficLightBand | null {
  let worst: TrafficLightBand | null = null
  for (const b of bands) {
    if (b && (worst === null || BAND_RANK[b] > BAND_RANK[worst])) worst = b
  }
  return worst
}

export function normalizeTrafficLight(v: TrafficLightInput | unknown): TrafficLightMap {
  if (typeof v === "string") {
    const band = toBand(v)
    return band ? { overall: band } : {}
  }
  const rec = asRecord(v)
  const out: TrafficLightMap = {}
  for (const key of ["carbs", "gl", "sodium", "protein"] as const) {
    const band = toBand(rec[key])
    if (band) out[key] = band
  }
  const explicit = toBand(rec.overall)
  const overall = explicit ?? worstBand([out.carbs, out.gl, out.sodium, out.protein])
  if (overall) out.overall = overall
  return out
}

/** Single band for any traffic-light input (string or map). */
export function overallBand(v: TrafficLightInput | unknown): TrafficLightBand | null {
  return normalizeTrafficLight(v).overall ?? null
}

// ─── Risk ────────────────────────────────────────────────────────────────────

/** 0–100 meal risk → band. ≥65 high, ≥35 moderate (same cut-offs as the backend). */
export function riskBandFromScore(score: number | null | undefined): RiskBand | null {
  if (score === null || score === undefined || !Number.isFinite(score)) return null
  if (score >= RISK_BAND_HIGH) return "high"
  if (score >= RISK_BAND_MODERATE) return "moderate"
  return "low"
}

// ─── Profile ─────────────────────────────────────────────────────────────────

export const DEFAULT_TARGETS: ClinicalTargets = {
  carbs_g_per_meal: 45,
  glycemic_load_per_meal: 15,
  sodium_mg_per_meal: 600,
  protein_g_per_meal_min: 15,
}

function normalizeMedications(v: unknown): Medication[] {
  if (!Array.isArray(v)) return []
  return v
    .map((m): Medication | null => {
      if (typeof m === "string") return m.trim() ? { name: m.trim() } : null
      const r = asRecord(m)
      const name = str(r.name)
      return name ? { name, dose: str(r.dose) ?? undefined } : null
    })
    .filter((m): m is Medication => m !== null)
}

export function normalizeProfile(raw: unknown, uid = ""): Profile {
  const r = asRecord(raw)
  const t = asRecord(r.targets)
  const allergens = Array.from(new Set([...strArray(r.allergens), ...strArray(r.allergies)]))
  const targets: ClinicalTargets = {
    carbs_g_per_meal: numOr(t.carbs_g_per_meal, DEFAULT_TARGETS.carbs_g_per_meal),
    glycemic_load_per_meal: numOr(t.glycemic_load_per_meal, DEFAULT_TARGETS.glycemic_load_per_meal),
    sodium_mg_per_meal: numOr(t.sodium_mg_per_meal, DEFAULT_TARGETS.sodium_mg_per_meal),
    protein_g_per_meal_min: numOr(t.protein_g_per_meal_min, DEFAULT_TARGETS.protein_g_per_meal_min),
    calories_kcal_daily: num(t.calories_kcal_daily) ?? num(r.daily_calorie_target) ?? undefined,
    carbs_g_daily: num(t.carbs_g_daily) ?? num(r.daily_carb_target_g) ?? undefined,
  }
  return {
    uid: str(r.uid) ?? uid,
    name: str(r.name) ?? str(r.displayName) ?? "",
    age: num(r.age),
    sex: str(r.sex) ?? str(r.gender),
    hba1c: num(r.hba1c) ?? num(r.hba1c_percent),
    diagnosed: num(r.diagnosed) ?? num(r.diagnosis_year),
    bmi: num(r.bmi),
    weight_kg: num(r.weight_kg),
    height_cm: num(r.height_cm),
    medications: normalizeMedications(r.medications),
    allergens,
    targets,
    dietitian_id: str(r.dietitian_id) ?? str(r.assigned_dietitian),
    language_preference: str(r.language_preference) ?? undefined,
    gender: str(r.gender) ?? undefined,
    hba1c_percent: num(r.hba1c_percent) ?? undefined,
    daily_calorie_target: num(r.daily_calorie_target) ?? undefined,
    daily_carb_target_g: num(r.daily_carb_target_g) ?? undefined,
  }
}

export function normalizeUserDoc(raw: unknown, uid = ""): UserDoc {
  const r = asRecord(raw)
  const role = r.role === "patient" || r.role === "dietitian" ? r.role : undefined
  return {
    uid: str(r.uid) ?? uid,
    name: str(r.name) ?? str(r.displayName) ?? "",
    role,
    email: str(r.email) ?? undefined,
    dietitian_id: str(r.dietitian_id) ?? undefined,
  }
}

// ─── Meals ───────────────────────────────────────────────────────────────────

const MEAL_TYPES: MealType[] = ["breakfast", "lunch", "dinner", "snack", "unspecified"]

function normalizeTotals(r: Raw): NutritionTotals {
  const t = asRecord(r.nutrition_totals)
  return {
    calories_kcal: num(t.calories_kcal) ?? num(r.calories) ?? 0,
    carbs_g: num(t.carbs_g) ?? num(r.carbs_g) ?? 0,
    protein_g: num(t.protein_g) ?? num(r.protein_g) ?? 0,
    fat_g: num(t.fat_g) ?? num(r.fat_g) ?? 0,
    sodium_mg: num(t.sodium_mg) ?? num(r.sodium_mg) ?? 0,
    glycemic_load: num(t.glycemic_load) ?? num(r.glycemic_load) ?? 0,
    fiber_g: num(t.fiber_g) ?? undefined,
  }
}

function normalizeMealItems(v: unknown): MealItem[] {
  if (!Array.isArray(v)) return []
  return v
    .map((it): MealItem | null => {
      const r = asRecord(it)
      const name = str(r.name)
      return name ? ({ ...r, name } as MealItem) : null
    })
    .filter((it): it is MealItem => it !== null)
}

function normalizeDrugInteractions(v: unknown): DrugInteraction[] {
  if (!Array.isArray(v)) return []
  return v.map((d) => {
    const r = asRecord(d)
    return {
      food: str(r.food) ?? "",
      medication: str(r.medication) ?? "",
      severity: str(r.severity) ?? "moderate",
      note: str(r.note) ?? str(r.message) ?? "",
    }
  })
}

export function normalizeMeal(raw: unknown, id = ""): Meal {
  const r = asRecord(raw)
  const totals = normalizeTotals(r)
  const items = normalizeMealItems(r.meal_items)
  const mealType = MEAL_TYPES.includes(r.meal_type as MealType) ? (r.meal_type as MealType) : "unspecified"
  const legacyRisk = num(r.meal_risk_score)
  const name =
    str(r.name) ??
    str(r.meal_name) ??
    (items.length ? items.slice(0, 3).map((i) => i.name).join(", ") : "Meal")
  return {
    meal_id: str(r.meal_id) ?? id,
    patient_id: str(r.patient_id) ?? undefined,
    name,
    meal_type: mealType,
    timestamp: toIso(r.timestamp ?? r.created_at),
    traffic_light: normalizeTrafficLight(r.traffic_light),
    risk_score: num(r.risk_score) ?? legacyRisk,
    nutrition_totals: totals,
    calories: totals.calories_kcal,
    carbs_g: totals.carbs_g,
    meal_items: items,
    recommendations: strArray(r.recommendations),
    drug_interactions: normalizeDrugInteractions(r.drug_interactions),
    applied_swaps: strArray(r.applied_swaps),
    meal_risk_score: legacyRisk ?? undefined,
    swap_suggestions: Array.isArray(r.swap_suggestions) ? (r.swap_suggestions as Meal["swap_suggestions"]) : undefined,
    seed: r.seed === true ? true : undefined,
  }
}

// ─── Glucose ─────────────────────────────────────────────────────────────────

const GLUCOSE_CONTEXTS: GlucoseContext[] = ["pre_meal", "post_meal", "fasting", "random"]

export function normalizeGlucose(raw: unknown, id = ""): GlucoseReading {
  const r = asRecord(raw)
  return {
    reading_id: str(r.reading_id) ?? id,
    patient_id: str(r.patient_id) ?? undefined,
    value_mmol: num(r.value_mmol) ?? num(r.glucose_value) ?? num(r.value) ?? 0,
    timestamp: toIso(r.timestamp),
    context: GLUCOSE_CONTEXTS.includes(r.context as GlucoseContext) ? (r.context as GlucoseContext) : undefined,
    meal_id: str(r.meal_id) ?? undefined,
  }
}

// ─── Alerts ──────────────────────────────────────────────────────────────────

export function normalizeSeverity(v: unknown): AlertSeverity {
  const s = typeof v === "string" ? v.toLowerCase() : ""
  if (s === "critical" || s === "high" || s === "severe") return "critical"
  if (s === "moderate" || s === "medium") return "moderate"
  return "minor"
}

export function normalizeAlert(raw: unknown, id = ""): Alert {
  const r = asRecord(raw)
  const seen = typeof r.seen === "boolean" ? r.seen : typeof r.read === "boolean" ? r.read : false
  const breach = str(r.breach_type) ?? str(r.type) ?? str(r.nutrient) ?? "alert"
  return {
    alert_id: str(r.alert_id) ?? id,
    timestamp: toIso(r.timestamp),
    severity: normalizeSeverity(r.severity),
    breach_type: breach,
    message: str(r.message) ?? breach.replace(/_/g, " "),
    seen,
    actual: num(r.actual) ?? undefined,
    target: num(r.target) ?? undefined,
    meal_id: str(r.meal_id) ?? undefined,
    patient_id: str(r.patient_id) ?? undefined,
    patient_name: str(r.patient_name) ?? undefined,
    dietitian_id: str(r.dietitian_id) ?? undefined,
  }
}

// ─── Misinfo ─────────────────────────────────────────────────────────────────

const VERDICTS: MisinfoVerdict[] = [
  "supported", "mixed", "contradicted", "harmful_for_you", "error",
  "safe", "caution", "insufficient_evidence",
]

/** One plain-language line for a patient-risk detail, e.g. "Bitter gourd with Metformin: may lower blood sugar too far". */
export function riskDetailLine(d: PatientRiskDetail): string {
  const what = d.entity && d.medication ? `${d.entity} with ${d.medication}` : d.entity ?? d.medication
  return [what, d.note].filter(Boolean).join(": ")
}

/** Canonical patient_risk: typed `risk_details`, and `reasons` derived from them when the doc has none. */
export function normalizePatientRisk(v: unknown): PatientRisk | undefined {
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined
  const r = asRecord(v)
  const details: PatientRiskDetail[] = (Array.isArray(r.risk_details) ? r.risk_details : [])
    .map((d) => {
      const x = asRecord(d)
      return {
        kind: str(x.kind) ?? undefined,
        entity: str(x.entity) ?? undefined,
        medication: str(x.medication) ?? undefined,
        severity: str(x.severity) ?? undefined,
        note: str(x.note) ?? undefined,
      }
    })
    .filter((d) => d.entity || d.medication || d.note)
  const explicit = strArray(r.reasons)
  const reason = str(r.reason) ?? undefined
  const derived = details.map(riskDetailLine).filter(Boolean)
  return {
    has_risk: typeof r.has_risk === "boolean" ? r.has_risk : details.length > 0,
    risk_type: str(r.risk_type) ?? undefined,
    reason,
    reasons: explicit.length ? explicit : derived.length ? derived : reason ? [reason] : [],
    risk_details: details,
  }
}

export function normalizeMisinfo(raw: unknown, id = ""): MisinfoQuery {
  const r = asRecord(raw)
  const verdict = VERDICTS.includes(r.verdict as MisinfoVerdict) ? (r.verdict as MisinfoVerdict) : "mixed"
  const sources = Array.isArray(r.sources)
    ? (r.sources as unknown[]).map((s) => asRecord(s) as EvidenceSource)
    : Array.isArray(r.evidence_sources)
      ? (r.evidence_sources as unknown[]).map((s) => asRecord(s) as EvidenceSource)
      : []
  const rawQuery = str(r.raw_query) ?? str(r.claim_text) ?? ""
  return {
    query_id: str(r.query_id) ?? str(r.id) ?? id,
    raw_query: rawQuery,
    claim: str(r.claim) ?? rawQuery,
    claim_type: str(r.claim_type) ?? undefined,
    verdict,
    confidence: num(r.confidence),
    entities: strArray(r.entities),
    sources,
    patient_risk: normalizePatientRisk(r.patient_risk),
    seen: r.seen === true,
    discussed: r.discussed === true,
    timestamp: toIso(r.timestamp),
    claim_text: str(r.claim_text) ?? undefined,
    // The backend stores the verdict text as `explanation`; older docs used evidence_summary / verdict_explanation.
    evidence_summary: str(r.explanation) ?? str(r.evidence_summary) ?? str(r.verdict_explanation) ?? undefined,
    disclaimer: str(r.disclaimer) ?? undefined,
  }
}

// ─── Dietitian ───────────────────────────────────────────────────────────────

export function normalizeCaseloadItem(raw: unknown): CaseloadItem {
  const r = asRecord(raw)
  const risk = num(r.weekly_risk_score)
  const band = r.risk_band === "low" || r.risk_band === "moderate" || r.risk_band === "high"
    ? (r.risk_band as RiskBand)
    : riskBandFromScore(risk) ?? "low"
  return {
    patient_id: str(r.patient_id) ?? str(r.uid) ?? "",
    name: str(r.name) ?? str(r.displayName) ?? "Unnamed patient",
    age: num(r.age),
    sex: str(r.sex) ?? str(r.gender),
    hba1c: num(r.hba1c) ?? num(r.hba1c_percent),
    diagnosed: num(r.diagnosed) ?? num(r.diagnosis_year),
    weekly_risk_score: risk,
    meals_logged_recent: num(r.meals_logged_recent) ?? 0,
    last_meal_at: toIso(r.last_meal_at) || null,
    unseen_alerts: num(r.unseen_alerts) ?? 0,
    risk_band: band,
  }
}

export function normalizeOverview(raw: unknown, patientId = ""): PatientOverview {
  const r = asRecord(raw)
  const s = asRecord(r.stats)
  const list = (v: unknown) => (Array.isArray(v) ? v : [])
  const user = normalizeUserDoc(r.user, patientId)
  const profile = normalizeProfile(r.profile, patientId)
  const d = asRecord(r.dietitian)
  const dietitianId = str(d.uid) ?? profile.dietitian_id ?? user.dietitian_id ?? null
  return {
    user,
    profile,
    dietitian: dietitianId ? { uid: dietitianId, name: str(d.name) ?? "" } : null,
    meals: list(r.meals).map((m) => normalizeMeal(m)),
    glucose: list(r.glucose).map((g) => normalizeGlucose(g)),
    alerts: list(r.alerts).map((a) => normalizeAlert(a)),
    misinfo: list(r.misinfo).map((q) => normalizeMisinfo(q)),
    stats: {
      avg_risk: num(s.avg_risk),
      meals_count: num(s.meals_count) ?? 0,
      avg_glucose: num(s.avg_glucose),
      time_in_range_pct: num(s.time_in_range_pct),
      alerts_unseen: num(s.alerts_unseen) ?? 0,
    },
  }
}

// ─── Scheduling ──────────────────────────────────────────────────────────────

function normalizePlanTargets(v: unknown): MeetingPlanTarget[] {
  if (!Array.isArray(v)) return []
  return v
    .map((t): MeetingPlanTarget | null => {
      // Legacy plans sent plain strings.
      if (typeof t === "string") return t.trim() ? { nutrient: t, current_avg: null, target: null, unit: "", status: "on_target" } : null
      const r = asRecord(t)
      const nutrient = str(r.nutrient)
      if (!nutrient) return null
      const status = r.status === "over" || r.status === "under" ? r.status : "on_target"
      return { nutrient, current_avg: num(r.current_avg), target: num(r.target), unit: str(r.unit) ?? "", status }
    })
    .filter((t): t is MeetingPlanTarget => t !== null)
}

/** Canonical meeting plan from the Scheduling agent (`meeting_plan` of POST /scheduling/meeting-plan/{id}). */
export function normalizeMeetingPlan(raw: unknown): MeetingPlan {
  const r = asRecord(raw)
  const items = (Array.isArray(r.agenda_items) ? r.agenda_items : []).map((it, i) => {
    const x = asRecord(it)
    return {
      order: num(x.order) ?? i + 1,
      topic: str(x.topic) ?? `Item ${i + 1}`,
      duration_min: num(x.duration_min) ?? 0,
      talking_points: strArray(x.talking_points),
      clinical_basis: str(x.clinical_basis) ?? undefined,
    }
  })
  const dw = asRecord(r.data_window)
  return {
    meeting_date_suggestion: str(r.meeting_date_suggestion) ?? undefined,
    priority: str(r.priority) ?? undefined,
    duration_min: num(r.duration_min) ?? undefined,
    agenda_items: items,
    key_concerns: strArray(r.key_concerns),
    dietary_targets_to_review: normalizePlanTargets(r.dietary_targets_to_review),
    recommended_actions: strArray(r.recommended_actions),
    follow_up_interval_weeks: num(r.follow_up_interval_weeks) ?? undefined,
    patient_id: str(r.patient_id) ?? undefined,
    patient_name: str(r.patient_name) ?? undefined,
    generated_at: str(r.generated_at) ?? undefined,
    fallback: r.fallback === true,
    data_window: r.data_window
      ? { meals: num(dw.meals) ?? 0, glucose_readings: num(dw.glucose_readings) ?? 0, alerts: num(dw.alerts) ?? 0, misinfo: num(dw.misinfo) ?? 0 }
      : null,
  }
}

/** Sort helper: newest first by ISO timestamp (empty timestamps last). */
export function byNewest<T extends { timestamp: string }>(a: T, b: T): number {
  return (b.timestamp || "").localeCompare(a.timestamp || "")
}
