import { useMemo, useState } from "react"
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipProps,
} from "recharts"
import { Droplet } from "lucide-react"
import { Card, CardHeader, CardSection } from "@/components/shared/Card"
import { SegmentedControl } from "@/components/shared/SegmentedControl"
import { Skeleton } from "@/components/shared/Skeleton"
import { EmptyState } from "@/components/shared/EmptyState"
import { ErrorState } from "@/components/shared/ErrorState"
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion"
import { GLUCOSE_BAND_LABELS, GLUCOSE_CONTEXT_LABELS, formatDateTime, formatMmol, formatPct, glucoseBand } from "@/lib/format"
import type { GlucoseReading } from "@/lib/types"

/** Target range used for time-in-range (matches the backend's TIR window). */
const LOW = 3.9
const HIGH = 10

type Range = "7" | "14" | "30"
const RANGES: { value: Range; label: string }[] = [
  { value: "7", label: "7 d" },
  { value: "14", label: "14 d" },
  { value: "30", label: "30 d" },
]

interface Point {
  t: number
  v: number
  iso: string
  context?: GlucoseReading["context"]
}

const DOT_FILL = { low: "var(--gl-red)", in_range: "var(--gl-teal)", elevated: "var(--gl-amber)", high: "var(--gl-red)" } as const
const dayFmt = new Intl.DateTimeFormat("en-MY", { timeZone: "Asia/Kuala_Lumpur", day: "numeric", month: "short" })

function ChartTooltip({ active, payload }: TooltipProps<number, string>) {
  const p = active && payload?.[0] ? (payload[0].payload as Point) : null
  if (!p) return null
  const band = glucoseBand(p.v)
  return (
    <div className="rounded-md border border-gl-stone-100 bg-gl-bg-elev px-3 py-2 text-xs shadow-gl">
      <p className="numeric font-display text-base font-semibold text-gl-ink">{formatMmol(p.v)}</p>
      <p className="text-gl-stone-500">
        {band ? GLUCOSE_BAND_LABELS[band] : ""}
        {p.context ? ` · ${GLUCOSE_CONTEXT_LABELS[p.context]}` : ""}
      </p>
      <p className="mt-0.5 text-gl-stone-500">{formatDateTime(p.iso)}</p>
    </div>
  )
}

function Summary({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div>
      <dt className="text-2xs font-semibold uppercase tracking-wider text-gl-stone-500">{label}</dt>
      <dd className={`numeric mt-0.5 font-display text-lg font-semibold ${tone ?? "text-gl-ink"}`}>{value}</dd>
    </div>
  )
}

export interface GlucoseTrendCardProps {
  readings: GlucoseReading[]
  loading: boolean
  error: string | null
  onRetry: () => void
}

/** Glucose readings over 7/14/30 days against the 3.9–10 mmol/L target band, with range stats. */
export function GlucoseTrendCard({ readings, loading, error, onRetry }: GlucoseTrendCardProps) {
  const [range, setRange] = useState<Range>("14")
  const reduced = usePrefersReducedMotion()

  const { points, stats } = useMemo(() => {
    const since = Date.now() - Number(range) * 86_400_000
    const pts: Point[] = readings
      .map((r) => ({ t: new Date(r.timestamp).getTime(), v: r.value_mmol, iso: r.timestamp, context: r.context }))
      .filter((p) => Number.isFinite(p.t) && p.t >= since && p.v > 0)
      .sort((a, b) => a.t - b.t)
    const values = pts.map((p) => p.v)
    const inRange = values.filter((v) => v >= LOW && v <= HIGH).length
    return {
      points: pts,
      stats: {
        n: values.length,
        avg: values.length ? values.reduce((s, v) => s + v, 0) / values.length : null,
        tir: values.length ? (inRange / values.length) * 100 : null,
        lows: values.filter((v) => v < LOW).length,
        highs: values.filter((v) => v > HIGH).length,
        min: values.length ? Math.min(...values) : null,
        max: values.length ? Math.max(...values) : null,
      },
    }
  }, [readings, range])

  const yMax = Math.max(14, Math.ceil((stats.max ?? 0) + 1))
  const description =
    stats.n > 0
      ? `${stats.n} readings in the last ${range} days. Average ${formatMmol(stats.avg)}, ${formatPct(stats.tir)} in range, ${stats.lows} low and ${stats.highs} high.`
      : `No readings in the last ${range} days.`

  return (
    <Card padding="none" as="section" aria-labelledby="glucose-trend-title">
      <CardHeader
        as="h3"
        title={<span id="glucose-trend-title">Glucose trend</span>}
        description={`Target band ${LOW}–${HIGH} mmol/L`}
        action={<SegmentedControl label="Glucose range" size="sm" options={RANGES} value={range} onChange={setRange} />}
        className="flex-wrap"
      />
      <CardSection>
        {loading && readings.length === 0 ? (
          <Skeleton className="h-64 w-full" />
        ) : error && readings.length === 0 ? (
          <ErrorState variant="inline" title="Couldn't load glucose readings" message={error} onRetry={onRetry} retrying={loading} />
        ) : points.length === 0 ? (
          <EmptyState size="compact" icon={<Droplet />} title={`No readings in the last ${range} days`} description="Readings the patient logs will appear here." />
        ) : (
          <figure>
            <figcaption className="sr-only">{description}</figcaption>
            <div className="h-64 w-full" aria-hidden="true">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={points} margin={{ top: 8, right: 12, bottom: 0, left: -18 }}>
                  <CartesianGrid stroke="var(--gl-stone-100)" strokeDasharray="3 4" vertical={false} />
                  <ReferenceArea y1={LOW} y2={HIGH} fill="var(--gl-green-soft)" fillOpacity={0.55} stroke="none" ifOverflow="extendDomain" />
                  <ReferenceLine y={LOW} stroke="var(--gl-red)" strokeDasharray="4 4" strokeOpacity={0.6} />
                  <ReferenceLine y={HIGH} stroke="var(--gl-amber)" strokeDasharray="4 4" strokeOpacity={0.7} />
                  <XAxis
                    dataKey="t"
                    type="number"
                    scale="time"
                    domain={["dataMin", "dataMax"]}
                    tickFormatter={(t: number) => dayFmt.format(new Date(t))}
                    tick={{ fill: "var(--gl-stone-500)", fontSize: 11 }}
                    tickLine={false}
                    axisLine={{ stroke: "var(--gl-stone-200)" }}
                    minTickGap={28}
                  />
                  <YAxis
                    domain={[2, yMax]}
                    tick={{ fill: "var(--gl-stone-500)", fontSize: 11 }}
                    tickLine={false}
                    axisLine={false}
                    ticks={Array.from({ length: Math.floor(yMax / 2) }, (_, i) => (i + 1) * 2)}
                  />
                  <Tooltip content={<ChartTooltip />} cursor={{ stroke: "var(--gl-stone-300)", strokeDasharray: "3 3" }} />
                  <Line
                    type="linear"
                    dataKey="v"
                    stroke="var(--gl-teal)"
                    strokeWidth={2}
                    isAnimationActive={!reduced}
                    dot={(props: { cx?: number; cy?: number; payload?: Point; index?: number }) => {
                      const band = props.payload ? glucoseBand(props.payload.v) : null
                      return (
                        <circle
                          key={`dot-${props.index}`}
                          cx={props.cx}
                          cy={props.cy}
                          r={3.5}
                          fill={band ? DOT_FILL[band] : "var(--gl-teal)"}
                          stroke="var(--gl-bg-elev)"
                          strokeWidth={1.5}
                        />
                      )
                    }}
                    activeDot={{ r: 5, fill: "var(--gl-ink)", stroke: "var(--gl-bg-elev)", strokeWidth: 2 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
            <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gl-stone-500" aria-hidden="true">
              <li className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-gl-teal" />In range</li>
              <li className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-gl-amber" />Elevated (7.8–10)</li>
              <li className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-gl-red" />Low or high</li>
              <li className="flex items-center gap-1.5"><span className="h-2.5 w-4 rounded-sm bg-gl-green-soft" />Target band</li>
            </ul>
          </figure>
        )}
      </CardSection>
      {stats.n > 0 && (
        <CardSection divided>
          <dl className="grid grid-cols-3 gap-4 sm:grid-cols-6">
            <Summary label="Readings" value={String(stats.n)} />
            <Summary label="Average" value={formatMmol(stats.avg, false)} />
            <Summary label="In range" value={formatPct(stats.tir)} tone={stats.tir !== null && stats.tir < 70 ? "text-gl-amber-ink" : "text-gl-green-ink"} />
            <Summary label="Lows" value={String(stats.lows)} tone={stats.lows ? "text-gl-red-ink" : undefined} />
            <Summary label="Highs" value={String(stats.highs)} tone={stats.highs ? "text-gl-amber-ink" : undefined} />
            <Summary label="Range" value={`${formatMmol(stats.min, false)}–${formatMmol(stats.max, false)}`} />
          </dl>
        </CardSection>
      )}
    </Card>
  )
}
