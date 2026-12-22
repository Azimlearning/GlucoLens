import type { MisinfoVerdict, TrafficLightBand } from "./types"

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000/api/v1"

/** Request timeouts (ms). Pipeline calls hit GPT-4o / Tavily and can take 30–60 s. */
export const TIMEOUTS = {
  default: 20_000,
  pipeline: 90_000,
  download: 120_000,
} as const

// ─── Traffic light ───────────────────────────────────────────────────────────

/** Chip classes: AA-contrast text on soft background. */
export const TRAFFIC_LIGHT_COLORS: Record<TrafficLightBand, string> = {
  green: "text-gl-green-ink bg-gl-green-soft border-transparent",
  amber: "text-gl-amber-ink bg-gl-amber-soft border-transparent",
  red:   "text-gl-red-ink bg-gl-red-soft border-transparent",
}

/** Solid fill classes for dots, bars and gauges. */
export const TRAFFIC_LIGHT_FILL: Record<TrafficLightBand, string> = {
  green: "bg-gl-green",
  amber: "bg-gl-amber",
  red:   "bg-gl-red",
}

export const TRAFFIC_LIGHT_LABELS: Record<TrafficLightBand, string> = {
  green: "On target",
  amber: "Watch",
  red:   "Over target",
}

export const NUTRIENT_LABELS: Record<"carbs" | "gl" | "sodium" | "protein", string> = {
  carbs: "Carbs",
  gl: "Glycaemic load",
  sodium: "Sodium",
  protein: "Protein",
}

// ─── Risk bands ──────────────────────────────────────────────────────────────

/**
 * 0–100 meal / weekly risk score cut-offs. Must match backend/tools/patient_data.py
 * (RISK_BAND_MODERATE / RISK_BAND_HIGH): moderate ≥ 35, high ≥ 65.
 */
export const RISK_BAND_MODERATE = 35
export const RISK_BAND_HIGH = 65

// ─── Misinformation verdicts ─────────────────────────────────────────────────

/**
 * Shown with every misinformation verdict (CLAUDE.md clinical rule 1), verbatim.
 * The backend appends it too (misinfo_agent.append_disclaimer); prefer the response's
 * `disclaimer` field when present and fall back to this.
 */
export const MISINFO_DISCLAIMER =
  "This is my suggestion based on available evidence — please refer to your dietitian or doctor before changing your diet, supplements, or medications."

export const VERDICT_TONE: Record<MisinfoVerdict, "green" | "amber" | "red" | "neutral"> = {
  supported:             "green",
  safe:                  "green",
  mixed:                 "amber",
  caution:               "amber",
  contradicted:          "red",
  harmful_for_you:       "red",
  insufficient_evidence: "neutral",
  error:                 "neutral",
}

export const VERDICT_COLORS: Record<MisinfoVerdict, string> = {
  supported:             "text-gl-green-ink bg-gl-green-soft",
  safe:                  "text-gl-green-ink bg-gl-green-soft",
  mixed:                 "text-gl-amber-ink bg-gl-amber-soft",
  caution:               "text-gl-amber-ink bg-gl-amber-soft",
  contradicted:          "text-gl-red-ink bg-gl-red-soft",
  harmful_for_you:       "text-gl-red-ink bg-gl-red-soft",
  insufficient_evidence: "text-gl-stone-600 bg-gl-stone-50",
  error:                 "text-gl-stone-600 bg-gl-stone-50",
}

export const VERDICT_LABELS: Record<MisinfoVerdict, string> = {
  supported:             "Supported by evidence",
  safe:                  "Safe",
  mixed:                 "Mixed evidence",
  caution:               "Use caution",
  contradicted:          "Not supported",
  harmful_for_you:       "Harmful for you",
  insufficient_evidence: "Insufficient evidence",
  error:                 "Couldn't verify",
}

// ─── Demo accounts ───────────────────────────────────────────────────────────

export const DEMO_USERS = {
  patient: {
    email: "rahman@demo.com",
    password: "demo123",
    name: "Rahman",
    fullName: "Rahman bin Abdullah",
    role: "patient" as const,
    blurb: "Patient · Type 2 diabetes",
  },
  dietitian: {
    email: "aisyah@demo.com",
    password: "demo123",
    name: "Dr. Aisyah",
    fullName: "Dr. Aisyah Mohd Noor",
    role: "dietitian" as const,
    blurb: "Dietitian · Caseload review",
  },
}

/** Landing route for each role after sign-in. */
export const ROLE_HOME: Record<"patient" | "dietitian", string> = {
  patient: "/patient",
  dietitian: "/dietitian",
}
