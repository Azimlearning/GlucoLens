/**
 * Formatting helpers. All dates render in Malaysia time (Asia/Kuala_Lumpur)
 * regardless of the viewer's machine, and every helper is null-safe:
 * pass anything, get "—" back when there's nothing sensible to show.
 */
import type { AlertSeverity, GlucoseContext, RiskBand } from "./types"
import { riskBandFromScore } from "./normalize"

export const TIME_ZONE = "Asia/Kuala_Lumpur"
const LOCALE = "en-MY"
const DASH = "—"

function toDate(iso: string | number | Date | null | undefined): Date | null {
  if (iso === null || iso === undefined || iso === "") return null
  const d = iso instanceof Date ? iso : new Date(iso)
  return Number.isNaN(d.getTime()) ? null : d
}

/** Calendar key (YYYY-MM-DD) in Malaysia time — use for "same day" comparisons. */
export function dayKey(iso: string | number | Date | null | undefined): string {
  const d = toDate(iso)
  if (!d) return ""
  return new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(d)
}

export function isToday(iso: string | null | undefined): boolean {
  return !!iso && dayKey(iso) === dayKey(new Date())
}

/** 12 May 2026 */
export function formatDate(iso: string | null | undefined): string {
  const d = toDate(iso)
  return d ? d.toLocaleDateString(LOCALE, { timeZone: TIME_ZONE, day: "numeric", month: "short", year: "numeric" }) : DASH
}

/** Tue, 12 May */
export function formatShortDate(iso: string | null | undefined): string {
  const d = toDate(iso)
  return d ? d.toLocaleDateString(LOCALE, { timeZone: TIME_ZONE, weekday: "short", day: "numeric", month: "short" }) : DASH
}

/** 1:05 pm */
export function formatTime(iso: string | null | undefined): string {
  const d = toDate(iso)
  return d ? d.toLocaleTimeString(LOCALE, { timeZone: TIME_ZONE, hour: "numeric", minute: "2-digit", hour12: true }) : DASH
}

/** 12 May 2026, 1:05 pm */
export function formatDateTime(iso: string | null | undefined): string {
  const d = toDate(iso)
  return d ? `${formatDate(iso)}, ${formatTime(iso)}` : DASH
}

/** "Today" / "Yesterday" / "Tue, 12 May" — for grouping headers. */
export function formatDayLabel(iso: string | null | undefined): string {
  const key = dayKey(iso)
  if (!key) return DASH
  const today = dayKey(new Date())
  const yesterday = dayKey(new Date(Date.now() - 86_400_000))
  if (key === today) return "Today"
  if (key === yesterday) return "Yesterday"
  return formatShortDate(iso)
}

/** "just now", "5 min ago", "3 h ago", "2 days ago", else a date. */
export function formatRelative(iso: string | null | undefined, now: number = Date.now()): string {
  const d = toDate(iso)
  if (!d) return DASH
  const diff = Math.round((now - d.getTime()) / 1000)
  if (diff < 0) return formatDateTime(iso)
  if (diff < 45) return "just now"
  if (diff < 3600) return `${Math.round(diff / 60)} min ago`
  if (diff < 86_400) return `${Math.round(diff / 3600)} h ago`
  if (diff < 7 * 86_400) {
    const days = Math.round(diff / 86_400)
    return days === 1 ? "yesterday" : `${days} days ago`
  }
  return formatDate(iso)
}

/** Time-of-day greeting in Malaysia time. */
export function greeting(now: Date = new Date()): string {
  const h = Number(new Intl.DateTimeFormat("en-GB", { timeZone: TIME_ZONE, hour: "numeric", hour12: false }).format(now))
  if (h < 12) return "Good morning"
  if (h < 17) return "Good afternoon"
  return "Good evening"
}

// ─── Numbers & units ─────────────────────────────────────────────────────────

function isNum(v: number | null | undefined): v is number {
  return typeof v === "number" && Number.isFinite(v)
}

export function formatNumber(value: number | null | undefined, digits = 0): string {
  return isNum(value)
    ? value.toLocaleString(LOCALE, { minimumFractionDigits: digits, maximumFractionDigits: digits })
    : DASH
}

export function formatMmol(value: number | null | undefined, withUnit = true): string {
  return isNum(value) ? `${value.toFixed(1)}${withUnit ? " mmol/L" : ""}` : DASH
}

export function formatKcal(value: number | null | undefined): string {
  return isNum(value) ? `${formatNumber(Math.round(value))} kcal` : DASH
}

export function formatGrams(value: number | null | undefined): string {
  return isNum(value) ? `${Math.round(value)}g` : DASH
}

export function formatMg(value: number | null | undefined): string {
  return isNum(value) ? `${formatNumber(Math.round(value))}mg` : DASH
}

export function formatPct(value: number | null | undefined): string {
  return isNum(value) ? `${Math.round(value)}%` : DASH
}

export function formatDuration(ms: number | null | undefined): string {
  if (!isNum(ms)) return DASH
  if (ms < 1000) return `${Math.round(ms)} ms`
  return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`
}

export function initials(name: string | null | undefined): string {
  if (!name) return "?"
  const parts = name.replace(/^(dr\.?|mr\.?|ms\.?|mrs\.?)\s+/i, "").split(/\s+/).filter(Boolean)
  return (parts[0]?.[0] ?? "?").toUpperCase() + (parts.length > 1 ? (parts[parts.length - 1][0] ?? "").toUpperCase() : "")
}

export function titleCase(s: string | null | undefined): string {
  if (!s) return ""
  return s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())
}

// ─── Clinical bands ──────────────────────────────────────────────────────────

/** Meal risk score is 0–100 (higher = worse). */
export function riskBand(score: number | null | undefined): RiskBand | null {
  return riskBandFromScore(score)
}

export const RISK_BAND_LABELS: Record<RiskBand, string> = {
  low: "Low risk",
  moderate: "Moderate risk",
  high: "High risk",
}

export function riskLabel(score: number | null | undefined): string {
  const band = riskBand(score)
  return band ? band === "low" ? "Low" : band === "moderate" ? "Moderate" : "High" : "Unscored"
}

/** Chip classes for a risk score (text + soft background, AA contrast). */
export function riskColor(score: number | null | undefined): string {
  const band = riskBand(score)
  if (band === "high") return "text-gl-red-ink bg-gl-red-soft border-transparent"
  if (band === "moderate") return "text-gl-amber-ink bg-gl-amber-soft border-transparent"
  if (band === "low") return "text-gl-green-ink bg-gl-green-soft border-transparent"
  return "text-gl-stone-500 bg-gl-stone-50 border-gl-stone-100"
}

export type GlucoseBand = "low" | "in_range" | "elevated" | "high"

/** Glucose reading band (mmol/L): <3.9 low · 3.9–7.8 in range · 7.8–10 elevated · >10 high. */
export function glucoseBand(value: number | null | undefined): GlucoseBand | null {
  if (!isNum(value)) return null
  if (value < 3.9) return "low"
  if (value <= 7.8) return "in_range"
  if (value <= 10) return "elevated"
  return "high"
}

export const GLUCOSE_BAND_LABELS: Record<GlucoseBand, string> = {
  low: "Low",
  in_range: "In range",
  elevated: "Elevated",
  high: "High",
}

export const GLUCOSE_CONTEXT_LABELS: Record<GlucoseContext, string> = {
  pre_meal: "Before meal",
  post_meal: "After meal",
  fasting: "Fasting",
  random: "Random",
}

export const ALERT_SEVERITY_LABELS: Record<AlertSeverity, string> = {
  minor: "Minor",
  moderate: "Moderate",
  critical: "Critical",
}

/** Human label for an alert breach type, e.g. glycemic_load → "Glycaemic load". */
export function breachLabel(breach: string | null | undefined): string {
  const map: Record<string, string> = {
    carbs_g: "Carbohydrates",
    glycemic_load: "Glycaemic load",
    sodium_mg: "Sodium",
    protein_g: "Protein",
    glucose_hypo: "Low glucose",
    glucose_hyper: "High glucose",
  }
  return breach ? map[breach] ?? titleCase(breach) : "Alert"
}
