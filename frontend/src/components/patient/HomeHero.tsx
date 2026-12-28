import Link from "next/link"
import clsx from "clsx"
import { Camera, Droplet } from "lucide-react"
import { Card } from "@/components/shared/Card"
import { ProgressRing } from "@/components/shared/ProgressRing"
import { Skeleton } from "@/components/shared/Skeleton"
import { GLUCOSE_CONTEXT_LABELS, formatRelative, greeting } from "@/lib/format"
import type { GlucoseReading } from "@/lib/types"
import { READING_STATUS, readingStatus, targetHigh } from "./glucoseStatus"

const STATUS_TEXT = { green: "text-gl-green-soft", amber: "text-brand-300", red: "text-gl-red-soft" } as const
const STATUS_CHIP = {
  green: "bg-gl-green-soft text-gl-green-ink",
  amber: "bg-gl-amber-soft text-gl-amber-ink",
  red: "bg-gl-red-soft text-gl-red-ink",
} as const

export interface HomeHeroProps {
  firstName: string
  latest: GlucoseReading | null
  timeInRange: number | null
  mealsToday: number
  loading: boolean
  /** The summary failed to load — say so instead of "no readings". */
  unavailable?: boolean
}

const actionBase =
  "inline-flex h-12 items-center justify-center gap-2 rounded-pill px-5 text-[15px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300 focus-visible:ring-offset-2 focus-visible:ring-offset-gl-ink [&_svg]:h-[18px] [&_svg]:w-[18px]"

/** Ink hero: greeting, latest glucose with in-range status, time in range, and the two daily actions. */
export function HomeHero({ firstName, latest, timeInRange, mealsToday, loading, unavailable }: HomeHeroProps) {
  const status = latest ? READING_STATUS[readingStatus(latest.value_mmol, latest.context)] : null
  const tir = timeInRange === null ? null : Math.round(timeInRange)
  return (
    <Card variant="ink" padding="none" as="section" aria-labelledby="home-hero-title" data-tour={loading && !latest ? undefined : "home-hero"}>
      <div className="relative grid gap-8 p-6 sm:p-8 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:gap-10">
        <div className="min-w-0">
          <p className="eyebrow !text-gl-stone-300">{greeting()}</p>
          <h1 id="home-hero-title" className="mt-1 font-display text-h2 font-semibold text-gl-bg sm:text-h1">
            Hello, {firstName}
          </h1>
          <p className="mt-2 max-w-md text-body text-gl-stone-200">
            {mealsToday > 0
              ? `You've logged ${mealsToday} meal${mealsToday === 1 ? "" : "s"} today. Keep it going.`
              : "Log your meals and readings today. Every log helps your dietitian help you."}
          </p>
          <div className="mt-6 flex flex-col gap-3 xs:flex-row">
            <Link href="/patient/log" className={clsx(actionBase, "bg-brand-500 text-gl-ink shadow-saffron hover:bg-brand-400")}>
              <Camera aria-hidden="true" /> Log a meal
            </Link>
            <Link href="/patient/log?type=glucose" className={clsx(actionBase, "border border-white/20 text-gl-bg hover:bg-white/10")}>
              <Droplet aria-hidden="true" /> Log glucose
            </Link>
          </div>
        </div>

        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 rounded-lg border border-gl-ink-line bg-gl-ink-soft/60 p-5">
          <div className="min-w-0">
            <p className="eyebrow !text-gl-stone-300">Latest glucose</p>
            {loading && !latest ? (
              <Skeleton className="mt-3 h-12 w-32 opacity-20" />
            ) : latest ? (
              <>
                <p className="mt-2 flex items-baseline gap-1.5">
                  <span className={clsx("numeric font-display text-metric-lg font-semibold", status ? STATUS_TEXT[status.tone] : "text-gl-bg")}>
                    {latest.value_mmol.toFixed(1)}
                  </span>
                  <span className="text-sm font-medium text-gl-stone-300">mmol/L</span>
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  {status && <span className={clsx("rounded-pill px-2.5 py-0.5 text-xs font-semibold", STATUS_CHIP[status.tone])}>{status.label}</span>}
                  <span className="text-xs text-gl-stone-300">
                    {latest.context ? `${GLUCOSE_CONTEXT_LABELS[latest.context]} · ` : ""}
                    {formatRelative(latest.timestamp)}
                  </span>
                </div>
                <p className="mt-1 text-xs text-gl-stone-300">Target 4.0–{targetHigh(latest.context).toFixed(1)} mmol/L</p>
              </>
            ) : unavailable ? (
              <p className="mt-2 text-sm text-gl-stone-200">Couldn&apos;t load your latest reading.</p>
            ) : (
              <p className="mt-2 text-sm text-gl-stone-200">No readings yet. Add one from your meter.</p>
            )}
          </div>
          <div className="flex flex-col items-center">
            <ProgressRing
              value={tir ?? 0}
              size={104}
              strokeWidth={10}
              label="Time in range, last 14 days"
              trackClass="stroke-white/10"
              colorClass={tir === null ? "stroke-white/10" : tir >= 70 ? "stroke-gl-green-soft" : tir >= 50 ? "stroke-brand-300" : "stroke-gl-red-soft"}
            >
              <span className="numeric font-display text-metric-sm font-semibold text-gl-bg">{tir === null ? "—" : `${tir}%`}</span>
            </ProgressRing>
            <p className="mt-2 text-center text-xs text-gl-stone-300">In range<br />last 14 days</p>
          </div>
        </div>
      </div>
    </Card>
  )
}
