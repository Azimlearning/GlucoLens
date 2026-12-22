import type { GlucoseContext } from "@/lib/types"

export type ReadingStatus = "low" | "in_range" | "above" | "very_high"

/** MOH CPG T2DM 2020 targets (mmol/L): 4.0–7.0 fasting / before meals, < 10.0 after meals or random. */
export const GLUCOSE_TARGET_LOW = 4.0

export function targetHigh(context?: GlucoseContext): number {
  return context === "fasting" || context === "pre_meal" ? 7.0 : 10.0
}

export function readingStatus(value: number, context?: GlucoseContext): ReadingStatus {
  if (value < GLUCOSE_TARGET_LOW) return "low"
  if (value <= targetHigh(context)) return "in_range"
  if (value <= 15) return "above"
  return "very_high"
}

export const READING_STATUS: Record<ReadingStatus, { label: string; tone: "green" | "amber" | "red" }> = {
  low: { label: "Low", tone: "red" },
  in_range: { label: "In range", tone: "green" },
  above: { label: "Above target", tone: "amber" },
  very_high: { label: "Very high", tone: "red" },
}
