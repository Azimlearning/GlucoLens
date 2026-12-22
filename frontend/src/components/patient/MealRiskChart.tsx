import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { RISK_BAND_HIGH, RISK_BAND_MODERATE } from "@/lib/constants"
import { riskBand, riskLabel } from "@/lib/format"
import { AXIS_TICK, CHART, tickDay } from "./chartTheme"

export interface DayRisk {
  /** Noon of the day in ms (stable x position). */
  t: number
  key: string
  avg: number
  meals: number
}

const BAND_HEX = { low: CHART.green, moderate: CHART.amber, high: CHART.red } as const

interface TipProps {
  active?: boolean
  payload?: Array<{ payload: DayRisk }>
}

function RiskTooltip({ active, payload }: TipProps) {
  const d = active && payload?.[0]?.payload
  if (!d) return null
  return (
    <div className="rounded-md border border-gl-stone-100 bg-gl-bg-elev px-3 py-2 text-xs shadow-gl">
      <p className="font-semibold text-gl-ink">{tickDay(d.t)}</p>
      <p className="numeric mt-0.5 text-sm font-semibold text-gl-ink">
        {Math.round(d.avg)} / 100 · {riskLabel(d.avg)}
      </p>
      <p className="text-gl-stone-500">
        Average of {d.meals} meal{d.meals === 1 ? "" : "s"}
      </p>
    </div>
  )
}

/** Average meal risk per day, bars coloured by band, with the moderate (35) and high (65) lines. */
export function MealRiskChart({ days }: { days: DayRisk[] }) {
  return (
    <div className="h-56 w-full" aria-hidden="true">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={days} margin={{ top: 8, right: 12, bottom: 0, left: -18 }}>
          <CartesianGrid vertical={false} stroke={CHART.stone100} />
          <XAxis dataKey="t" tickFormatter={tickDay} tick={AXIS_TICK} tickLine={false} axisLine={{ stroke: CHART.stone200 }} minTickGap={16} />
          <YAxis domain={[0, 100]} ticks={[0, RISK_BAND_MODERATE, RISK_BAND_HIGH, 100]} tick={AXIS_TICK} tickLine={false} axisLine={false} width={44} />
          <ReferenceLine y={RISK_BAND_HIGH} stroke={CHART.red} strokeDasharray="4 4" strokeOpacity={0.5} />
          <ReferenceLine y={RISK_BAND_MODERATE} stroke={CHART.amber} strokeDasharray="4 4" strokeOpacity={0.5} />
          <Tooltip content={<RiskTooltip />} cursor={{ fill: CHART.stone100, fillOpacity: 0.5 }} />
          <Bar dataKey="avg" radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false}>
            {days.map((d) => (
              <Cell key={d.key} fill={BAND_HEX[riskBand(d.avg) ?? "low"]} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
