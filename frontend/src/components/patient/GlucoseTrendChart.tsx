import { CartesianGrid, Line, LineChart, ReferenceArea, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { GLUCOSE_CONTEXT_LABELS, formatMmol } from "@/lib/format"
import type { GlucoseContext, Meal } from "@/lib/types"
import { AXIS_TICK, CHART, tickDay, tickDayTime } from "./chartTheme"
import { GLUCOSE_TARGET_LOW, READING_STATUS, readingStatus } from "./glucoseStatus"

export interface GlucosePoint {
  t: number
  value: number
  context?: GlucoseContext
}

const TONE_HEX = { green: CHART.green, amber: CHART.amber, red: CHART.red } as const
const AFTER_MEAL_HIGH = 10

interface DotProps {
  cx?: number
  cy?: number
  payload?: GlucosePoint
}

function StatusDot({ cx, cy, payload }: DotProps) {
  if (cx == null || cy == null || !payload) return null
  const tone = READING_STATUS[readingStatus(payload.value, payload.context)].tone
  return <circle cx={cx} cy={cy} r={4} fill={TONE_HEX[tone]} stroke={CHART.bgElev} strokeWidth={1.5} />
}

interface MarkProps {
  cx?: number
  cy?: number
}

/** Meal marker: a short vertical tick on the time axis (distinct from the round reading dots). */
function MealMark({ cx, cy }: MarkProps) {
  if (cx == null || cy == null) return <g />
  return <rect x={cx - 1.5} y={cy - 6} width={3} height={12} rx={1.5} fill={CHART.stone500} />
}

interface TipProps {
  active?: boolean
  payload?: Array<{ payload: GlucosePoint }>
}

function ReadingTooltip({ active, payload }: TipProps) {
  const p = active && payload?.[0]?.payload
  if (!p) return null
  const status = READING_STATUS[readingStatus(p.value, p.context)]
  return (
    <div className="rounded-md border border-gl-stone-100 bg-gl-bg-elev px-3 py-2 text-xs shadow-gl">
      <p className="font-semibold text-gl-ink">{tickDayTime(p.t)}</p>
      <p className="numeric mt-0.5 text-sm font-semibold text-gl-ink">{formatMmol(p.value)}</p>
      <p className="text-gl-stone-500">
        {p.context ? GLUCOSE_CONTEXT_LABELS[p.context] : "Reading"} · {status.label}
      </p>
    </div>
  )
}

export interface GlucoseTrendChartProps {
  points: GlucosePoint[]
  meals: Meal[]
  /** [start, end] in ms. */
  domain: [number, number]
}

/**
 * Glucose readings over time on a real time axis, with the MOH target band (4–10 mmol/L),
 * the fasting target line, dots coloured by status and small grey ticks where meals were logged.
 * Inline hex values are recharts SVG attributes (DESIGN.md exception).
 */
export function GlucoseTrendChart({ points, meals, domain }: GlucoseTrendChartProps) {
  const max = Math.max(13, ...points.map((p) => p.value))
  const yMax = Math.ceil(max + 1)
  const yMin = 2
  const mealTimes = meals
    .map((m) => new Date(m.timestamp).getTime())
    .filter((t) => Number.isFinite(t) && t >= domain[0] && t <= domain[1])

  return (
    <div className="h-64 w-full sm:h-72" aria-hidden="true">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={points} margin={{ top: 8, right: 12, bottom: 0, left: -18 }}>
          <CartesianGrid vertical={false} stroke={CHART.stone100} />
          <ReferenceArea y1={GLUCOSE_TARGET_LOW} y2={AFTER_MEAL_HIGH} fill={CHART.greenSoft} fillOpacity={0.55} stroke="none" ifOverflow="extendDomain" />
          <ReferenceLine y={7} stroke={CHART.green} strokeDasharray="4 4" strokeOpacity={0.6} />
          <XAxis
            dataKey="t"
            type="number"
            scale="time"
            domain={domain}
            tickFormatter={tickDay}
            tick={AXIS_TICK}
            tickLine={false}
            axisLine={{ stroke: CHART.stone200 }}
            minTickGap={24}
          />
          <YAxis domain={[yMin, yMax]} ticks={[4, 7, 10, yMax]} tick={AXIS_TICK} tickLine={false} axisLine={false} width={44} />
          <Tooltip content={<ReadingTooltip />} cursor={{ stroke: CHART.stone200 }} />
          {mealTimes.map((t) => (
            <ReferenceDot key={t} x={t} y={yMin + 0.6} shape={<MealMark />} ifOverflow="hidden" />
          ))}
          <Line
            type="linear"
            dataKey="value"
            stroke={CHART.ink}
            strokeOpacity={0.55}
            strokeWidth={1.75}
            dot={<StatusDot />}
            activeDot={{ r: 6, fill: CHART.saffron, stroke: CHART.bgElev, strokeWidth: 2 }}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}
