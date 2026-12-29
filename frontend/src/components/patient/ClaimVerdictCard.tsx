import clsx from "clsx"
import { CircleHelp, ExternalLink, Info, Scale, ShieldAlert, ShieldCheck, ShieldX } from "lucide-react"
import { AgentChip } from "@/components/shared/AgentChip"
import { Badge } from "@/components/shared/Badge"
import { MISINFO_DISCLAIMER, VERDICT_LABELS, VERDICT_TONE } from "@/lib/constants"
import { riskDetailLine } from "@/lib/normalize"
import type { EvidenceSource, MisinfoVerdict, PatientRisk } from "@/lib/types"

export type ClaimRisk = PatientRisk

export interface ClaimView {
  claim: string
  verdict: MisinfoVerdict
  explanation: string
  /** 0–1 or 0–100; null when unknown. */
  confidence: number | null
  sources: EvidenceSource[]
  risk?: ClaimRisk | null
  disclaimer?: string
}

const VERDICT_ICON: Record<MisinfoVerdict, typeof ShieldCheck> = {
  supported: ShieldCheck,
  safe: ShieldCheck,
  mixed: Scale,
  caution: Scale,
  contradicted: ShieldX,
  harmful_for_you: ShieldAlert,
  insufficient_evidence: CircleHelp,
  error: CircleHelp,
}

const TONE_STYLES = {
  green: { band: "bg-gl-green-soft text-gl-green-ink", icon: "bg-gl-green text-white" },
  amber: { band: "bg-gl-amber-soft text-gl-amber-ink", icon: "bg-gl-amber text-white" },
  red: { band: "bg-gl-red-soft text-gl-red-ink", icon: "bg-gl-red text-white" },
  neutral: { band: "bg-gl-bg-sunk text-gl-stone-600", icon: "bg-gl-stone-500 text-white" },
} as const

const VERDICT_SUMMARY: Record<MisinfoVerdict, string> = {
  supported: "Good evidence backs this up.",
  safe: "This looks safe for you.",
  mixed: "The evidence is mixed — it may help some people, not others.",
  caution: "Be careful with this one.",
  contradicted: "Good evidence says this is not true.",
  harmful_for_you: "This could be harmful for you.",
  insufficient_evidence: "There isn't enough good evidence either way.",
  error: "We couldn't check this claim right now.",
}

/** Remove the trailing disclaimer from the explanation body — it is always rendered in its own block. */
export function stripDisclaimer(text: string, disclaimer: string): string {
  let out = (text ?? "").trim()
  for (const d of [disclaimer, MISINFO_DISCLAIMER]) if (d && out.endsWith(d)) out = out.slice(0, -d.length).trim()
  return out
}

function confidencePct(c: number | null): number | null {
  if (c == null || !Number.isFinite(c)) return null
  return Math.round(c <= 1 ? c * 100 : c)
}

function hostOf(url?: string): string {
  if (!url) return ""
  try {
    return new URL(url).hostname.replace(/^www\./, "")
  } catch {
    return ""
  }
}

function riskLines(risk: ClaimRisk): string[] {
  const details = (risk.risk_details ?? []).map(riskDetailLine).filter(Boolean)
  if (details.length) return details
  if (risk.reasons?.length) return risk.reasons
  return risk.reason ? [risk.reason] : []
}

/** Verdict (colour + icon + words), patient-specific risk, explanation, sources and the verbatim disclaimer. */
export function ClaimVerdictCard({ view, headingLevel = "h2", showClaim = true }: { view: ClaimView; headingLevel?: "h2" | "h3"; showClaim?: boolean }) {
  const tone = VERDICT_TONE[view.verdict] ?? "neutral"
  const styles = TONE_STYLES[tone]
  const Icon = VERDICT_ICON[view.verdict] ?? CircleHelp
  const H = headingLevel
  const disclaimer = view.disclaimer?.trim() || MISINFO_DISCLAIMER
  const explanation = stripDisclaimer(view.explanation, disclaimer)
  const conf = confidencePct(view.confidence)
  const risks = view.risk?.has_risk ? riskLines(view.risk) : []

  return (
    <article className="overflow-hidden rounded-lg border border-gl-stone-100 bg-gl-bg-elev shadow-gl-sm">
      <div className={clsx("flex items-start gap-4 px-5 py-5 sm:px-6", styles.band)}>
        <span aria-hidden="true" className={clsx("flex h-12 w-12 shrink-0 items-center justify-center rounded-full", styles.icon)}>
          <Icon className="h-6 w-6" />
        </span>
        <div className="min-w-0">
          <p className="eyebrow !text-current opacity-80">Verdict</p>
          <H className="font-display text-h3 font-semibold">{VERDICT_LABELS[view.verdict] ?? "Checked"}</H>
          <p className="mt-0.5 text-body">{VERDICT_SUMMARY[view.verdict]}</p>
          {conf != null && view.verdict !== "error" && <p className="numeric mt-1 text-sm opacity-90">How sure we are: {conf}%</p>}
        </div>
      </div>

      <div className="space-y-5 px-5 py-5 sm:px-6">
        {showClaim && (
          <div>
            <p className="eyebrow mb-1">You asked</p>
            <p className="text-body font-medium text-gl-ink">&ldquo;{view.claim}&rdquo;</p>
          </div>
        )}

        {risks.length > 0 && (
          <section aria-label="Why this matters for you" className="relative overflow-hidden rounded-md border border-gl-red/30 bg-gl-red-soft/60 py-4 pl-5 pr-4">
            <span aria-hidden="true" className="absolute inset-y-0 left-0 w-1.5 bg-gl-red" />
            <p className="flex items-center gap-2 text-[15px] font-semibold text-gl-red-ink">
              <ShieldAlert aria-hidden="true" className="h-5 w-5" />
              Why this matters for you
            </p>
            <ul className="mt-2 space-y-1.5 text-sm text-gl-ink">
              {risks.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
            <p className="mt-2 text-sm text-gl-stone-600">Keep taking your medicine as prescribed and talk to your doctor or dietitian first.</p>
          </section>
        )}

        {explanation && (
          <div>
            <p className="eyebrow mb-1">What the evidence says</p>
            <p className="whitespace-pre-line text-body text-gl-ink">{explanation}</p>
          </div>
        )}

        {view.sources.length > 0 && (
          <div>
            <p className="eyebrow mb-2">Sources we checked</p>
            <ul className="space-y-2">
              {view.sources.map((s, i) => {
                const host = hostOf(s.url)
                const title = s.title || host || `Source ${i + 1}`
                return (
                  <li key={`${s.url ?? title}-${i}`} className="rounded-md bg-gl-bg-sunk px-3.5 py-3 [overflow-wrap:anywhere]">
                    {s.url ? (
                      <a
                        href={s.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="group inline-flex items-start gap-1.5 text-[15px] font-semibold text-gl-ink underline decoration-gl-stone-300 underline-offset-2 hover:decoration-brand-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                      >
                        <span>{title}</span>
                        <ExternalLink aria-hidden="true" className="mt-1 h-3.5 w-3.5 shrink-0 text-gl-stone-500" />
                        <span className="sr-only">(opens in a new tab)</span>
                      </a>
                    ) : (
                      <p className="text-[15px] font-semibold text-gl-ink">{title}</p>
                    )}
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-gl-stone-500">
                      {host && <span>{host}</span>}
                      {s.tier != null && <Badge variant="outline" size="sm">Tier {String(s.tier)}</Badge>}
                    </div>
                    {s.snippet && <p className="mt-1.5 line-clamp-3 text-sm text-gl-stone-600">{s.snippet}</p>}
                  </li>
                )
              })}
            </ul>
          </div>
        )}

        <p className="flex gap-2.5 rounded-md border border-gl-stone-200 bg-gl-bg px-4 py-3 text-sm font-medium text-gl-ink">
          <Info aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-brand-700" />
          <span>{disclaimer}</span>
        </p>

        <AgentChip agent="misinfo" />
      </div>
    </article>
  )
}
