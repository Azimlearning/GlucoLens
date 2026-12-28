import Link from "next/link"
import clsx from "clsx"
import { BellRing, MessageCircleQuestion, ShieldAlert, Users } from "lucide-react"
import type { ReactNode } from "react"
import { Skeleton } from "@/components/shared/Skeleton"

export interface CaseloadStatsProps {
  patients: number | null | undefined
  highRisk: number | null | undefined
  unseenAlerts: number | null | undefined
  /** null while loading; undefined when it couldn't be loaded. */
  undiscussedClaims: number | null | undefined
  /** Agent-written one-liner about the caseload. */
  summary?: string
}

interface TileProps {
  label: string
  /** null = loading (skeleton) · undefined = unavailable (—). */
  value: number | null | undefined
  icon: ReactNode
  caption: string
  /** Highlight when the value needs action. */
  alert?: boolean
  href?: string
}

function Tile({ label, value, icon, caption, alert, href }: TileProps) {
  const active = alert && !!value
  const body = (
    <>
      <div className="flex items-center justify-between gap-2">
        <p className="eyebrow !text-gl-stone-300">{label}</p>
        <span className={clsx("[&_svg]:h-4 [&_svg]:w-4", active ? "text-brand-300" : "text-gl-stone-400")}>{icon}</span>
      </div>
      {value === null ? (
        <Skeleton className="mt-3 h-8 w-14 !bg-none !bg-white/10" />
      ) : (
        <p className={clsx("numeric mt-2 font-display text-metric font-semibold", active ? "text-brand-300" : "text-gl-bg")}>{value ?? "—"}</p>
      )}
      <p className="mt-1.5 text-xs text-gl-stone-300">{caption}</p>
    </>
  )
  const cls = "relative block rounded-md border border-gl-ink-line bg-gl-ink-soft/60 p-4"
  if (href) {
    return (
      <Link
        href={href}
        className={clsx(cls, "transition-colors hover:border-gl-stone-500 hover:bg-gl-ink-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300")}
      >
        {body}
      </Link>
    )
  }
  return <div className={cls}>{body}</div>
}

/** Ink triage strip at the top of the caseload: the four numbers that decide who to look at first. */
export function CaseloadStats({ patients, highRisk, unseenAlerts, undiscussedClaims, summary }: CaseloadStatsProps) {
  return (
    <section aria-label="Caseload summary" data-tour={patients === null ? undefined : "caseload-stats"} className="gl-grain-ink relative overflow-hidden rounded-lg bg-gl-ink p-4 text-gl-bg shadow-gl-ink sm:p-5">
      <div className="relative grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="Patients" value={patients} icon={<Users aria-hidden="true" />} caption="Assigned to you" />
        <Tile
          label="High risk"
          value={highRisk}
          icon={<ShieldAlert aria-hidden="true" />}
          caption="By weekly meal risk"
          alert
        />
        <Tile
          label="Unseen alerts"
          value={unseenAlerts}
          icon={<BellRing aria-hidden="true" />}
          caption="Across all patients"
          alert
          href="/dietitian/inbox"
        />
        <Tile
          label="Claims to discuss"
          value={undiscussedClaims}
          icon={<MessageCircleQuestion aria-hidden="true" />}
          caption="Health claims checked"
          alert
          href="/dietitian/inbox#claims"
        />
      </div>
      {summary && <p className="relative mt-4 border-t border-gl-ink-line pt-3 text-sm text-gl-stone-200">{summary}</p>}
    </section>
  )
}
