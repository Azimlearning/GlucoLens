import { useMemo, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/router"
import clsx from "clsx"
import { BellRing, ChevronRight, Search, SearchX } from "lucide-react"
import { Input } from "@/components/shared/Input"
import { SegmentedControl } from "@/components/shared/SegmentedControl"
import { EmptyState } from "@/components/shared/EmptyState"
import { Button } from "@/components/shared/Button"
import { formatRelative, titleCase } from "@/lib/format"
import type { CaseloadItem, RiskBand } from "@/lib/types"
import { RiskBandBadge } from "./RiskBandBadge"
import { PatientAvatar } from "./PatientAvatar"

type Filter = "all" | RiskBand

const BAR: Record<RiskBand, string> = { high: "bg-gl-red", moderate: "bg-gl-amber", low: "bg-gl-green" }
const RANK: Record<RiskBand, number> = { high: 2, moderate: 1, low: 0 }

function hrefFor(p: CaseloadItem) {
  return `/dietitian/${encodeURIComponent(p.patient_id)}`
}

function demographics(p: CaseloadItem): string {
  const parts = [p.age !== null ? `${p.age} y` : null, p.sex ? titleCase(p.sex) : null, p.diagnosed ? `T2DM since ${p.diagnosed}` : null]
  return parts.filter(Boolean).join(" · ") || "No profile details"
}

function hba1cTone(v: number | null): string {
  if (v === null) return "text-gl-stone-500"
  if (v >= 8) return "text-gl-red-ink"
  if (v >= 7) return "text-gl-amber-ink"
  return "text-gl-green-ink"
}

/** Thin 0–100 bar under the score; decorative (the number and band carry the meaning). */
function ScoreBar({ score, band }: { score: number | null; band: RiskBand }) {
  const pct = score === null ? 0 : Math.max(0, Math.min(100, score))
  const width = pct >= 95 ? "w-full" : pct >= 80 ? "w-5/6" : pct >= 65 ? "w-2/3" : pct >= 45 ? "w-1/2" : pct >= 30 ? "w-1/3" : pct >= 15 ? "w-1/6" : pct > 0 ? "w-1/12" : "w-0"
  return (
    <span aria-hidden="true" className="mt-1.5 block h-1 w-24 overflow-hidden rounded-full bg-gl-stone-100">
      <span className={clsx("block h-full rounded-full", BAR[band], width)} />
    </span>
  )
}

function AlertCount({ n }: { n: number }) {
  if (!n) return <span className="text-sm text-gl-stone-500">None</span>
  return (
    <span className="inline-flex items-center gap-1 rounded-pill bg-gl-red-soft px-2 py-0.5 text-xs font-bold text-gl-red-ink">
      <BellRing aria-hidden="true" className="h-3.5 w-3.5" />
      <span className="numeric">{n}</span>
      <span className="sr-only">unseen</span>
    </span>
  )
}

export interface CaseloadTableProps {
  caseload: CaseloadItem[]
}

/**
 * Triage table: patients sorted by risk (band, then weekly score), with search and a band filter.
 * Desktop/tablet: a table whose rows open the patient (the name is a real link for keyboards).
 * Phones: stacked cards.
 */
export function CaseloadTable({ caseload }: CaseloadTableProps) {
  const router = useRouter()
  const [query, setQuery] = useState("")
  const [filter, setFilter] = useState<Filter>("all")

  const counts = useMemo(() => {
    const c = { all: caseload.length, high: 0, moderate: 0, low: 0 }
    caseload.forEach((p) => c[p.risk_band]++)
    return c
  }, [caseload])

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase()
    return caseload
      .filter((p) => (filter === "all" || p.risk_band === filter) && (!q || p.name.toLowerCase().includes(q)))
      .sort((a, b) => RANK[b.risk_band] - RANK[a.risk_band] || (b.weekly_risk_score ?? -1) - (a.weekly_risk_score ?? -1))
  }, [caseload, query, filter])

  const options = (["all", "high", "moderate", "low"] as const).map((v) => ({
    value: v,
    label: (
      <>
        {v === "all" ? "All" : titleCase(v)}
        <span className="numeric text-gl-stone-500">{counts[v]}</span>
      </>
    ),
  }))

  return (
    <div>
      <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <Input
          label="Search patients"
          type="search"
          placeholder="Name"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          leftIcon={<Search />}
          containerClassName="md:w-72"
        />
        <div className="overflow-x-auto">
          <SegmentedControl label="Filter by risk band" size="sm" options={options} value={filter} onChange={setFilter} />
        </div>
      </div>

      <p className="sr-only" aria-live="polite">
        {rows.length} of {caseload.length} patients shown
      </p>

      {rows.length === 0 ? (
        <div className="rounded-lg border border-dashed border-gl-stone-200">
          <EmptyState
            size="compact"
            icon={<SearchX />}
            title="No patients match"
            description="Try a different name or risk band."
            action={
              <Button variant="secondary" size="sm" onClick={() => { setQuery(""); setFilter("all") }}>
                Clear filters
              </Button>
            }
          />
        </div>
      ) : (
        <>
          {/* Table (md+) */}
          <div data-tour="caseload-table" className="hidden overflow-x-auto rounded-lg border border-gl-stone-100 bg-gl-bg-elev shadow-gl-sm md:block">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Caseload sorted by risk, highest first</caption>
              <thead className="bg-gl-bg-sunk">
                <tr className="text-2xs font-semibold uppercase tracking-wider text-gl-stone-500">
                  <th scope="col" className="py-3 pl-6 pr-3">Patient</th>
                  <th scope="col" className="px-3 py-3">Weekly risk</th>
                  <th scope="col" className="px-3 py-3 text-right">HbA1c</th>
                  <th scope="col" className="hidden px-3 py-3 text-right xl:table-cell">Meals · 7 d</th>
                  <th scope="col" className="hidden px-3 py-3 xl:table-cell">Last meal</th>
                  <th scope="col" className="px-3 py-3">Alerts</th>
                  <th scope="col" className="w-10 py-3 pr-4"><span className="sr-only">Open</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gl-stone-100">
                {rows.map((p) => (
                  <tr
                    key={p.patient_id}
                    onClick={() => void router.push(hrefFor(p))}
                    className="group relative cursor-pointer transition-colors duration-fast hover:bg-gl-bg-sunk/70 focus-within:bg-gl-bg-sunk/70"
                  >
                    <td className="relative py-3.5 pl-6 pr-3">
                      <span aria-hidden="true" className={clsx("absolute inset-y-2 left-0 w-1 rounded-r-full", BAR[p.risk_band])} />
                      <div className="flex items-center gap-3">
                        <PatientAvatar name={p.name} size="sm" />
                        <div className="min-w-0">
                          <Link
                            href={hrefFor(p)}
                            onClick={(e) => e.stopPropagation()}
                            className="rounded-sm font-semibold text-gl-ink underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                          >
                            {p.name}
                          </Link>
                          <p className="truncate text-xs text-gl-stone-500">{demographics(p)}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-3.5">
                      <RiskBandBadge band={p.risk_band} score={p.weekly_risk_score} />
                      <ScoreBar score={p.weekly_risk_score} band={p.risk_band} />
                    </td>
                    <td className={clsx("numeric px-3 py-3.5 text-right font-semibold", hba1cTone(p.hba1c))}>
                      {p.hba1c !== null ? `${p.hba1c.toFixed(1)}%` : "—"}
                    </td>
                    <td className="numeric hidden px-3 py-3.5 text-right text-gl-ink xl:table-cell">{p.meals_logged_recent}</td>
                    <td className="hidden px-3 py-3.5 text-gl-stone-600 xl:table-cell">
                      {p.last_meal_at ? formatRelative(p.last_meal_at) : <span className="text-gl-stone-500">No meals yet</span>}
                    </td>
                    <td className="px-3 py-3.5"><AlertCount n={p.unseen_alerts} /></td>
                    <td className="py-3.5 pr-4 text-gl-stone-400 transition-colors group-hover:text-gl-ink">
                      <ChevronRight aria-hidden="true" className="h-4 w-4" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Cards (< md) */}
          <ul className="space-y-3 md:hidden" data-tour="caseload-table">
            {rows.map((p) => (
              <li key={p.patient_id}>
                <Link
                  href={hrefFor(p)}
                  className="relative block overflow-hidden rounded-lg border border-gl-stone-100 bg-gl-bg-elev p-4 pl-5 shadow-gl-sm transition-shadow hover:shadow-gl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                >
                  <span aria-hidden="true" className={clsx("absolute inset-y-0 left-0 w-1", BAR[p.risk_band])} />
                  <div className="flex items-start gap-3">
                    <PatientAvatar name={p.name} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold text-gl-ink">{p.name}</p>
                      <p className="truncate text-xs text-gl-stone-500">{demographics(p)}</p>
                    </div>
                    <ChevronRight aria-hidden="true" className="mt-1 h-4 w-4 shrink-0 text-gl-stone-400" />
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <RiskBandBadge band={p.risk_band} score={p.weekly_risk_score} />
                    <AlertCount n={p.unseen_alerts} />
                  </div>
                  <dl className="mt-3 grid grid-cols-3 gap-2 border-t border-gl-stone-100 pt-3 text-xs">
                    <div>
                      <dt className="text-gl-stone-500">HbA1c</dt>
                      <dd className={clsx("numeric font-semibold", hba1cTone(p.hba1c))}>{p.hba1c !== null ? `${p.hba1c.toFixed(1)}%` : "—"}</dd>
                    </div>
                    <div>
                      <dt className="text-gl-stone-500">Meals · 7 d</dt>
                      <dd className="numeric font-semibold text-gl-ink">{p.meals_logged_recent}</dd>
                    </div>
                    <div>
                      <dt className="text-gl-stone-500">Last meal</dt>
                      <dd className="font-semibold text-gl-ink">{p.last_meal_at ? formatRelative(p.last_meal_at) : "—"}</dd>
                    </div>
                  </dl>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
