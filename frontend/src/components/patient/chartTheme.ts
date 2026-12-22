/**
 * Raw hex values for recharts SVG attributes (DESIGN.md inline-style exception 3).
 * Mirrors tailwind.config.js tokens — keep in sync.
 */
export const CHART = {
  ink: "#1A1614",
  bgElev: "#FFFDF8",
  stone100: "#E8E2D5",
  stone200: "#D6CDBB",
  stone500: "#5E5849",
  saffron: "#C8893A",
  saffronDark: "#A8702A",
  green: "#2D5F3F",
  greenSoft: "#D8E4D6",
  amber: "#B7791F",
  red: "#A33B2A",
  teal: "#2D6A6A",
} as const

export const AXIS_TICK = { fontSize: 12, fill: CHART.stone500 }

const DAY_FMT = new Intl.DateTimeFormat("en-MY", { timeZone: "Asia/Kuala_Lumpur", day: "numeric", month: "short" })
const DAY_TIME_FMT = new Intl.DateTimeFormat("en-MY", {
  timeZone: "Asia/Kuala_Lumpur", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true,
})

export function tickDay(ms: number): string {
  return DAY_FMT.format(new Date(ms))
}

export function tickDayTime(ms: number): string {
  return DAY_TIME_FMT.format(new Date(ms))
}
