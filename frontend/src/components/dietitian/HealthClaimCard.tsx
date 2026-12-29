import { useId, useState } from "react"
import Link from "next/link"
import clsx from "clsx"
import { CheckCheck, ChevronDown, ExternalLink, MessageSquareCheck, ShieldAlert } from "lucide-react"
import { Button } from "@/components/shared/Button"
import { MISINFO_DISCLAIMER, VERDICT_COLORS, VERDICT_LABELS } from "@/lib/constants"
import { formatDateTime, formatPct, formatRelative, titleCase } from "@/lib/format"
import type { MisinfoQuery } from "@/lib/types"

function hostOf(url?: string): string {
  if (!url) return ""
  try {
    return new URL(url).hostname.replace(/^www\./, "")
  } catch {
    return ""
  }
}

export interface HealthClaimCardProps {
  claim: MisinfoQuery & { patient_id?: string; patient_name?: string }
  pending: boolean
  onMarkDiscussed: () => void
  /** Show the patient's name (caseload inbox). */
  showPatient?: boolean
}

/** One health-claim check: claim, verdict, patient-specific risk, evidence sources, the disclaimer, and "mark discussed". */
export function HealthClaimCard({ claim, pending, onMarkDiscussed, showPatient }: HealthClaimCardProps) {
  const [showSources, setShowSources] = useState(false)
  const sourcesId = useId()
  // Shown to the patient with every verdict (CLAUDE.md clinical rule 1) — rendered verbatim, never truncated.
  const disclaimer = claim.disclaimer?.trim() || MISINFO_DISCLAIMER
  const explanation = [disclaimer, MISINFO_DISCLAIMER]
    .reduce((text, d) => text.replace(d, ""), claim.evidence_summary ?? "")
    .trim()
  const reasons = claim.patient_risk?.reasons ?? []
  const atRisk = claim.patient_risk?.has_risk === true || claim.verdict === "harmful_for_you"
  const confidence = claim.confidence !== null ? (claim.confidence <= 1 ? claim.confidence * 100 : claim.confidence) : null

  return (
    <article
      aria-label={`Health claim: ${claim.claim}`}
      className={clsx("rounded-md border bg-gl-bg-elev p-4 sm:p-5", claim.discussed ? "border-gl-stone-100" : "border-gl-stone-200 shadow-gl-sm")}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className={clsx("inline-flex items-center rounded-pill px-2.5 py-0.5 text-xs font-semibold", VERDICT_COLORS[claim.verdict])}>
          {VERDICT_LABELS[claim.verdict] ?? titleCase(claim.verdict)}
        </span>
        {confidence !== null && <span className="numeric text-xs text-gl-stone-500">{formatPct(confidence)} confidence</span>}
        {claim.claim_type && <span className="text-xs text-gl-stone-500">· {titleCase(claim.claim_type)}</span>}
        <span className="ml-auto flex items-center gap-2 text-xs text-gl-stone-500">
          {showPatient && claim.patient_id && (
            <Link
              href={`/dietitian/${encodeURIComponent(claim.patient_id)}`}
              className="rounded-sm font-semibold text-brand-700 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
            >
              {claim.patient_name || claim.patient_id}
            </Link>
          )}
          <time dateTime={claim.timestamp} title={formatDateTime(claim.timestamp)}>{formatRelative(claim.timestamp)}</time>
        </span>
      </div>

      <p className="mt-3 font-display text-lg font-semibold leading-snug text-gl-ink">&ldquo;{claim.claim || claim.raw_query}&rdquo;</p>
      {claim.raw_query && claim.claim && claim.raw_query.trim() !== claim.claim.trim() && (
        <p className="mt-1 text-sm text-gl-stone-500">Patient asked: {claim.raw_query}</p>
      )}

      {atRisk && (
        <div className="mt-3 flex gap-2 rounded-md border border-gl-red/25 bg-gl-red-soft/60 px-3 py-2 text-sm text-gl-red-ink">
          <ShieldAlert aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-semibold">Risk for this patient</p>
            {reasons.length > 0 && (
              <ul className="mt-0.5 list-disc pl-4">
                {reasons.map((r, i) => <li key={i}>{r}</li>)}
              </ul>
            )}
          </div>
        </div>
      )}

      {explanation && <p className="mt-3 whitespace-pre-line text-sm text-gl-stone-600">{explanation}</p>}

      <p className="mt-3 border-l-2 border-brand-300 pl-3 text-xs italic text-gl-stone-600">
        <span className="not-italic font-semibold text-gl-stone-500">Shown to the patient: </span>
        {disclaimer}
      </p>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-gl-stone-100 pt-3">
        {claim.sources.length > 0 ? (
          <button
            type="button"
            aria-expanded={showSources}
            aria-controls={sourcesId}
            onClick={() => setShowSources((v) => !v)}
            className="inline-flex items-center gap-1 rounded-pill text-sm font-semibold text-gl-stone-600 hover:text-gl-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
          >
            {claim.sources.length} {claim.sources.length === 1 ? "source" : "sources"}
            <ChevronDown aria-hidden="true" className={clsx("h-4 w-4 transition-transform duration-fast", showSources && "rotate-180")} />
          </button>
        ) : (
          <span className="text-sm text-gl-stone-500">No sources recorded</span>
        )}
        {claim.discussed ? (
          <span className="inline-flex items-center gap-1 text-sm font-semibold text-gl-green-ink">
            <CheckCheck aria-hidden="true" className="h-4 w-4" />
            Discussed
          </span>
        ) : (
          <Button size="sm" variant="secondary" leftIcon={<MessageSquareCheck />} loading={pending} onClick={onMarkDiscussed}>
            Mark discussed
          </Button>
        )}
      </div>

      {showSources && claim.sources.length > 0 && (
        <ol id={sourcesId} className="mt-3 space-y-2 motion-safe:animate-fade-in">
          {claim.sources.map((s, i) => {
            const host = hostOf(s.url)
            const title = s.title || host || s.source || `Source ${i + 1}`
            return (
              <li key={i} className="rounded-sm bg-gl-bg-sunk px-3 py-2 text-sm [overflow-wrap:anywhere]">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  {s.url ? (
                    <a
                      href={s.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-gl-ink underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                    >
                      {title}
                      <ExternalLink aria-hidden="true" className="h-3.5 w-3.5 text-gl-stone-500" />
                      <span className="sr-only">(opens in a new tab)</span>
                    </a>
                  ) : (
                    <span className="font-semibold text-gl-ink">{title}</span>
                  )}
                  <span className="text-xs text-gl-stone-500">
                    {[s.source && (s.source.length <= 4 ? s.source.toUpperCase() : titleCase(s.source)), host && host !== title ? host : null, s.tier !== undefined ? `Tier ${s.tier}` : null].filter(Boolean).join(" · ")}
                  </span>
                </div>
                {s.snippet && <p className="mt-1 line-clamp-2 text-xs text-gl-stone-600">{s.snippet}</p>}
              </li>
            )
          })}
        </ol>
      )}
    </article>
  )
}
