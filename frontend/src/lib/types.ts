/**
 * Canonical frontend types for GlucoLens.
 *
 * These mirror the backend API contract (see scratch BRIEF / docs PRD §8) and
 * are deliberately TOLERANT of legacy Firestore shapes: every raw document read
 * straight from Firestore/RTDB should go through a normalizer in
 * `lib/normalize.ts` before it reaches a component.
 */

// ─── Users & auth ─────────────────────────────────────────────────────────────

export type UserRole = "patient" | "dietitian"

/** The signed-in user, as exposed by AuthContext. */
export interface AppUser {
  uid: string
  name: string
  role: UserRole
  email: string
}

/** @deprecated alias kept for older call sites — use AppUser. */
export type User = AppUser

// ─── Patient profile ──────────────────────────────────────────────────────────

export interface Medication {
  name: string
  dose?: string
}

export interface ClinicalTargets {
  carbs_g_per_meal: number
  glycemic_load_per_meal: number
  sodium_mg_per_meal: number
  protein_g_per_meal_min: number
  calories_kcal_daily?: number
  carbs_g_daily?: number
}

/** Canonical (normalized) patient profile. */
export interface Profile {
  uid: string
  name: string
  age: number | null
  sex: string | null
  hba1c: number | null
  /** Year of diagnosis. */
  diagnosed: number | null
  bmi: number | null
  weight_kg: number | null
  height_cm: number | null
  medications: Medication[]
  allergens: string[]
  targets: ClinicalTargets
  dietitian_id: string | null
  language_preference?: string

  // Legacy keys still present on raw Firestore docs (read-only, prefer canonical keys).
  gender?: string
  hba1c_percent?: number
  daily_calorie_target?: number
  daily_carb_target_g?: number
}

/** @deprecated alias — use Profile. */
export type PatientProfile = Profile

// ─── Meals ────────────────────────────────────────────────────────────────────

export type TrafficLightBand = "green" | "amber" | "red"
/** @deprecated alias — use TrafficLightBand. */
export type TrafficLight = TrafficLightBand

export type NutrientKey = "carbs" | "gl" | "sodium" | "protein"

/** Per-nutrient bands, plus `overall` (worst band, or the legacy single-string value). */
export type TrafficLightMap = Partial<Record<NutrientKey | "overall", TrafficLightBand>>

/** Anything the API/Firestore may hand us for a traffic light. */
export type TrafficLightInput = TrafficLightBand | TrafficLightMap | string | null | undefined

export type MealType = "breakfast" | "lunch" | "dinner" | "snack" | "unspecified"

export interface NutritionTotals {
  calories_kcal: number
  carbs_g: number
  protein_g: number
  fat_g: number
  sodium_mg: number
  glycemic_load: number
  fiber_g?: number
}

export interface NutritionPer100g {
  calories_kcal: number
  carbs_g: number
  protein_g: number
  fat_g: number
  fiber_g: number
  sodium_mg: number
}

/** Nutrition for an item's actual portion (not per 100 g). */
export interface ItemNutrition {
  calories_kcal?: number
  carbs_g?: number
  protein_g?: number
  fat_g?: number
  fiber_g?: number
  sodium_mg?: number
}

/** How a recognised item was matched to the nutrition database. */
export interface ItemMatch {
  source?: string
  matched_name?: string
  method?: string
}

export interface MealItem {
  name: string
  portion_g?: number
  components?: string[]
  /** Nutrition for this portion. */
  nutrition?: ItemNutrition
  nutrition_per_100g?: NutritionPer100g
  match?: ItemMatch
  gi?: number
  gl?: number
  confidence?: number
  allergens_triggered?: string[]
  category?: string
  /** The vision agent is unsure (e.g. a sauce or side) and wants the patient to confirm. */
  needs_user_confirmation?: boolean
  prompt_to_user?: string
  /** Set on components split out of a composite dish (e.g. nasi lemak → sambal). */
  parent_dish?: string
  /** The name the vision model used, before database matching. */
  llm_name?: string
}

/** Per-nutrient contribution to the 0–100 meal risk score (backend clinical agent). */
export interface RiskBreakdownNutrient {
  value: number
  target: number
  delta_pct: number
  weight: number
  points: number
}

export interface RiskBreakdown {
  nutrients?: Partial<Record<NutrientKey, RiskBreakdownNutrient>>
  total?: number
  targets_source?: string
}

/** On-device Malaysian-dish classifier suggestion (confidence 0–1). */
export interface LocalCandidate {
  name: string
  confidence: number
}

export interface DrugInteraction {
  food: string
  medication: string
  severity: string
  note: string
}

export interface UnrecognizedItem {
  name?: string
  reason?: string
  [key: string]: unknown
}

/** Canonical (normalized) meal. */
export interface Meal {
  meal_id: string
  patient_id?: string
  name: string
  meal_type: MealType
  timestamp: string
  traffic_light: TrafficLightMap
  /** 0–100, higher = worse. null when unknown. */
  risk_score: number | null
  nutrition_totals: NutritionTotals
  /** Convenience copies of nutrition_totals.calories_kcal / carbs_g. */
  calories: number
  carbs_g: number
  meal_items: MealItem[]
  recommendations: string[]
  drug_interactions: DrugInteraction[]
  applied_swaps: string[]
  /** Legacy risk key (0–100) — prefer risk_score. */
  meal_risk_score?: number
  /** Legacy structured swaps on old seeded meals. */
  swap_suggestions?: SwapSuggestion[]
  seed?: boolean
}

/** @deprecated alias — use Meal. */
export type MealRecord = Meal

/** Legacy per-item breakdown shape still used by MealBreakdown. */
export interface NutritionItem {
  name: string
  calories: number
  carbs_g: number
  protein_g: number
  fat_g: number
  gi: number
  gl: number
}

export interface SwapSuggestion {
  original: string
  swap: string
  reason: string
}

// ─── Glucose ──────────────────────────────────────────────────────────────────

export type GlucoseContext = "pre_meal" | "post_meal" | "fasting" | "random"

export interface GlucoseReading {
  reading_id: string
  patient_id?: string
  value_mmol: number
  timestamp: string
  context?: GlucoseContext
  meal_id?: string
}

export interface GlucoseInsight {
  /** reading = about this reading, trend = recent pattern, trigger_food = a dish linked to spikes. */
  kind?: "reading" | "trend" | "trigger_food" | string
  /** Reading band, e.g. very_low | low | in_range | high | very_high. */
  status?: string
  value_mmol?: number
  target_low?: number
  target_high?: number
  headline: string
  subheadline?: string
  severity: "low" | "medium" | "high" | string
  action?: string
  dish?: string
  patient_avg_delta?: number
  population_avg_delta?: number
}

// ─── Alerts ───────────────────────────────────────────────────────────────────

export type AlertSeverity = "minor" | "moderate" | "critical"

/** Canonical (normalized) alert. */
export interface Alert {
  alert_id: string
  timestamp: string
  severity: AlertSeverity
  /** e.g. carbs_g, glycemic_load, sodium_mg, glucose_hypo, glucose_hyper */
  breach_type: string
  message: string
  seen: boolean
  actual?: number
  target?: number
  meal_id?: string
  patient_id?: string
  patient_name?: string
  dietitian_id?: string
}

// ─── Misinformation ───────────────────────────────────────────────────────────

export type MisinfoVerdict =
  | "supported"
  | "mixed"
  | "contradicted"
  | "harmful_for_you"
  | "error"
  // legacy values still present in old logs
  | "safe"
  | "caution"
  | "insufficient_evidence"

export interface EvidenceSource {
  tier?: number | string
  url?: string
  score?: number
  title?: string
  snippet?: string
  source?: string
}

/** One patient-specific risk found by the misinfo agent (drug-food interaction, allergen, …). */
export interface PatientRiskDetail {
  kind?: string
  entity?: string
  medication?: string
  severity?: string
  note?: string
}

export interface PatientRisk {
  has_risk?: boolean
  risk_type?: string
  reason?: string
  /** Plain-language lines (derived from `risk_details` by normalizeMisinfo when absent). */
  reasons?: string[]
  risk_details?: PatientRiskDetail[]
}

/** Canonical (normalized) misinfo log entry. */
export interface MisinfoQuery {
  query_id: string
  raw_query: string
  claim: string
  claim_type?: string
  verdict: MisinfoVerdict
  confidence: number | null
  entities: string[]
  sources: EvidenceSource[]
  patient_risk?: PatientRisk
  seen: boolean
  discussed: boolean
  timestamp: string
  /** Legacy: older docs stored the text as claim_text. */
  claim_text?: string
  /** The verdict explanation (backend key `explanation`; legacy evidence_summary / verdict_explanation). */
  evidence_summary?: string
  /** Disclaimer text from the backend, when the record carries one. */
  disclaimer?: string
}

// ─── Agent pipeline ───────────────────────────────────────────────────────────

export type AgentId =
  | "vision"
  | "nutrition"
  | "clinical"
  | "glucose"
  | "alert"
  | "report"
  | "dashboard"
  | "misinfo"
  | "scheduling"
  | "orchestrator"

/** Status as reported by the backend in `agent_trace`. */
export type AgentTraceStatus = "ok" | "fallback" | "error" | "skipped"

export interface AgentTraceEntry {
  agent: AgentId | string
  status: AgentTraceStatus
  duration_ms: number
  note?: string
}

/**
 * Visual state of an AgentIcon / pipeline step.
 *  resting  = shown on its own (attribution, legend) — full colour, content face
 *  idle / pending = queued, not reached yet — muted, grey
 *  running  = working (bobbing) · done = finished OK · fallback = finished on a fallback (done + amber marker)
 *  error    = failed (sticky) · skipped = not part of this run (muted)
 */
export type AgentVisualState = "resting" | "idle" | "pending" | "running" | "done" | "fallback" | "error" | "skipped"

// ─── Dietitian ────────────────────────────────────────────────────────────────

export type RiskBand = "low" | "moderate" | "high"

export interface CaseloadItem {
  patient_id: string
  name: string
  age: number | null
  sex: string | null
  hba1c: number | null
  diagnosed: number | null
  weekly_risk_score: number | null
  meals_logged_recent: number
  last_meal_at: string | null
  unseen_alerts: number
  risk_band: RiskBand
}

export interface OverviewStats {
  avg_risk: number | null
  meals_count: number
  avg_glucose: number | null
  time_in_range_pct: number | null
  alerts_unseen: number
}

export interface UserDoc {
  uid: string
  name: string
  role?: UserRole
  email?: string
  dietitian_id?: string
}

/** The patient's assigned dietitian (name may be empty when the backend can't resolve it). */
export interface AssignedDietitian {
  uid: string
  name: string
}

export interface PatientOverview {
  user: UserDoc
  /** null when no dietitian is assigned. */
  dietitian: AssignedDietitian | null
  profile: Profile
  meals: Meal[]
  glucose: GlucoseReading[]
  alerts: Alert[]
  misinfo: MisinfoQuery[]
  stats: OverviewStats
}

export interface MeetingAgendaItem {
  order: number
  topic: string
  duration_min: number
  talking_points: string[]
  clinical_basis?: string
}

/** One row of the plan's "dietary targets to review" table. */
export interface MeetingPlanTarget {
  nutrient: string
  current_avg: number | null
  target: number | null
  unit: string
  status: "over" | "under" | "on_target"
}

export interface MeetingPlanDataWindow {
  meals: number
  glucose_readings: number
  alerts: number
  misinfo: number
}

export interface MeetingPlan {
  meeting_date_suggestion?: string
  priority?: "routine" | "soon" | "urgent" | string
  duration_min?: number
  agenda_items: MeetingAgendaItem[]
  key_concerns: string[]
  dietary_targets_to_review: MeetingPlanTarget[]
  recommended_actions: string[]
  follow_up_interval_weeks?: number
  patient_id?: string
  patient_name?: string
  generated_at?: string
  /** True when the Scheduling agent used its rule-based plan (LLM unavailable). */
  fallback?: boolean
  /** How much history the plan was built from. */
  data_window?: MeetingPlanDataWindow | null
}

/** getMeetingPlan result: the plan plus the agent trace of the run that built it. */
export interface MeetingPlanResult {
  plan: MeetingPlan
  agent_trace: AgentTraceEntry[]
}

// ─── API request / response shapes ───────────────────────────────────────────

export interface ApiError {
  agent?: string
  error?: string
  [key: string]: unknown
}

interface PipelineEnvelope {
  success: boolean
  session_id?: string
  errors?: ApiError[]
  agent_trace?: AgentTraceEntry[]
}

export interface MealUploadRequest {
  image_base64: string
  meal_type?: MealType
  dry_run?: boolean
}

export interface MealUploadResponse extends PipelineEnvelope {
  meal_items: MealItem[]
  nutrition_totals: NutritionTotals
  traffic_light: Partial<Record<NutrientKey, TrafficLightBand>>
  risk_score: number
  risk_breakdown?: RiskBreakdown
  recommendations: string[]
  drug_interactions: DrugInteraction[]
  alerts?: Alert[]
  dashboard_payload?: Record<string, unknown>
  unrecognized_items?: UnrecognizedItem[]
  data_source?: string
  recognition_method?: string
  /** On-device classifier top-3 (may be empty). */
  local_candidates?: LocalCandidate[]
  /** Set only when dry_run=false (meal persisted). */
  meal_id?: string
}

export interface MealConfirmRequest {
  meal_name: string
  meal_type: MealType | string
  nutrition_totals: Record<string, number>
  meal_items: MealItem[] | unknown[]
  traffic_light: Record<string, string>
  risk_score: number
  risk_breakdown?: RiskBreakdown
  recommendations: string[]
  drug_interactions: DrugInteraction[] | unknown[]
  applied_swaps: string[]
}

/**
 * The backend RECOMPUTES risk_score, risk_breakdown, nutrition_totals, traffic_light and
 * drug_interactions from the saved portions, so these can differ from the analysis.
 */
export interface MealConfirmResponse extends PipelineEnvelope {
  meal_id: string
  risk_score: number
  risk_breakdown?: RiskBreakdown
  nutrition_totals: NutritionTotals
  traffic_light: Partial<Record<NutrientKey, TrafficLightBand>>
  drug_interactions: DrugInteraction[]
  alerts: Alert[]
}

export interface GlucoseEntryRequest {
  glucose_value: number
  context?: GlucoseContext
  timestamp?: string
}

export interface GlucoseEntryResponse extends PipelineEnvelope {
  reading_id: string
  glucose_insights: GlucoseInsight[]
  alerts: Alert[]
}

export interface MisinfoCheckResponse extends PipelineEnvelope {
  verdict: MisinfoVerdict
  verdict_explanation: string
  /** 0–1. */
  verdict_confidence?: number
  patient_risk?: PatientRisk
  disclaimer: string
  evidence_sources: EvidenceSource[]
  claim?: string
  query_id?: string
  logged_for_dietitian?: boolean
}

export interface WeeklyReportResponse extends PipelineEnvelope {
  pdf_url: string
}

export interface DashboardResponse extends PipelineEnvelope {
  dashboard_payload: Record<string, unknown>
  view_role: UserRole | string
}

export interface AlertsSeenResponse {
  success: boolean
  updated?: number
}

export interface AlertsRecentResponse {
  alerts: Alert[]
}

/** GET /patients/{id}/alerts: the newest alerts plus the patient's total unseen count. */
export interface PatientAlertsResponse {
  alerts: Alert[]
  unseen: number
}

export interface CaseloadResponse {
  caseload: CaseloadItem[]
}

export interface PatientDetailResponse {
  user: UserDoc
  profile: Profile
}

export interface MeetingPlanResponse {
  success: boolean
  meeting_plan: MeetingPlan
  agent_trace?: AgentTraceEntry[]
}

export interface HealthResponse {
  status: string
  service?: string
  version?: string
}

/** Generic envelope kept for older call sites. */
export interface ApiResponse<T = unknown> {
  success: boolean
  data?: T
  error?: string
}
