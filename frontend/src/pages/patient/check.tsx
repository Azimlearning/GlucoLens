import { useId, useRef, useState, type FormEvent } from "react"
import clsx from "clsx"
import { ChevronDown, History, SearchCheck } from "lucide-react"
import { AgentPipeline } from "@/components/shared/AgentPipeline"
import { Badge } from "@/components/shared/Badge"
import { Button } from "@/components/shared/Button"
import { Card, CardHeader, CardSection } from "@/components/shared/Card"
import { EmptyState } from "@/components/shared/EmptyState"
import { ErrorState } from "@/components/shared/ErrorState"
import { PageHeader } from "@/components/shared/PageHeader"
import { Skeleton } from "@/components/shared/Skeleton"
import { TextArea } from "@/components/shared/TextArea"
import { ClaimVerdictCard, type ClaimView } from "@/components/patient/ClaimVerdictCard"
import { PatientShell } from "@/components/patient/PatientShell"
import { usePatientShell } from "@/components/patient/PatientShellContext"
import { PIPELINES } from "@/constants/agents"
import { usePatientOverview } from "@/hooks/usePatientOverview"
import { useToast } from "@/hooks/useToast"
import { api, getErrorMessage } from "@/lib/api"
import { VERDICT_LABELS, VERDICT_TONE } from "@/lib/constants"
import { formatRelative } from "@/lib/format"
import { byNewest } from "@/lib/normalize"
import type { MisinfoCheckResponse, MisinfoQuery } from "@/lib/types"

const EXAMPLES = [
  "Bitter gourd juice can cure diabetes",
  "Cinnamon can replace my metformin",
  "Brown rice is fine to eat as much as I like",
  "Durian is okay if I skip dinner",
]

const MAX_LEN = 500
const PAST_LIMIT = 5

function fromResult(claim: string, r: MisinfoCheckResponse): ClaimView {
  return {
    claim: r.claim || claim,
    verdict: r.verdict,
    explanation: r.verdict_explanation ?? "",
    confidence: r.verdict_confidence ?? null,
    sources: r.evidence_sources ?? [],
    risk: r.patient_risk ?? null,
    disclaimer: r.disclaimer,
  }
}

function fromLog(q: MisinfoQuery): ClaimView {
  return {
    claim: q.raw_query || q.claim,
    verdict: q.verdict,
    explanation: q.evidence_summary ?? "",
    confidence: q.confidence,
    sources: q.sources,
    risk: q.patient_risk ?? null,
    disclaimer: q.disclaimer,
  }
}

const TONE_BADGE = { green: "green", amber: "amber", red: "red", neutral: "default" } as const

function CheckContent() {
  const { uid } = usePatientShell()
  const toast = useToast()
  const { overview, loading, error, refetch } = usePatientOverview(uid)
  const [text, setText] = useState("")
  const [fieldError, setFieldError] = useState<string | null>(null)
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState<{ view: ClaimView; trace: unknown; queryId?: string; failed: boolean; claim: string } | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [showAll, setShowAll] = useState(false)
  const resultRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  const run = async (claim: string) => {
    setRunning(true)
    setFailure(null)
    setResult(null)
    try {
      const res = await api.checkMisinfo(claim)
      const failed = res.verdict === "error"
      setResult({ view: fromResult(claim, res), trace: res.agent_trace, queryId: res.query_id, failed, claim })
      if (failed) toast.error("We couldn't fully check this claim", res.errors?.[0]?.error ?? "Please try again in a moment.")
      else toast.success("Claim checked", "Your result is ready below.")
      void refetch()
      requestAnimationFrame(() => resultRef.current?.focus())
    } catch (err) {
      setFailure(getErrorMessage(err, "We couldn't check this claim right now. Please try again."))
    } finally {
      setRunning(false)
    }
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    const claim = text.trim()
    if (claim.length < 5) {
      setFieldError("Type the health tip you heard, for example “bitter gourd cures diabetes”.")
      inputRef.current?.focus()
      return
    }
    setFieldError(null)
    void run(claim)
  }

  const past = [...(overview?.misinfo ?? [])].sort(byNewest).filter((q) => q.query_id !== result?.queryId)

  return (
    <>
      <PageHeader
        eyebrow="Check a claim"
        title="Heard a health tip?"
        description="Friends, family and social media share lots of advice. Type it in and we'll check it against medical evidence and your own medicines."
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:items-start">
        <Card as="section" aria-label="Ask about a claim" data-tour="check-form">
          <form onSubmit={onSubmit} noValidate className="space-y-4">
            <TextArea
              ref={inputRef}
              label="What did you hear?"
              hint="Write it the way you heard it. English or simple Malay is fine."
              value={text}
              onChange={(e) => {
                setText(e.target.value.slice(0, MAX_LEN))
                if (fieldError) setFieldError(null)
              }}
              rows={4}
              maxLength={MAX_LEN}
              error={fieldError ?? undefined}
              placeholder="e.g. Drinking bitter gourd juice every morning cures diabetes"
              disabled={running}
            />
            <div>
              <p className="mb-2 text-sm font-semibold text-gl-stone-600" id="examples-label">
                Or try one of these
              </p>
              <ul aria-labelledby="examples-label" className="flex flex-wrap gap-2">
                {EXAMPLES.map((ex, i) => (
                  <li key={ex}>
                    <button
                      type="button"
                      data-tour={i === 0 ? "check-examples" : undefined}
                      disabled={running}
                      onClick={() => {
                        setText(ex)
                        setFieldError(null)
                        inputRef.current?.focus()
                      }}
                      className="min-h-[40px] rounded-pill border border-gl-stone-200 bg-gl-bg px-3.5 py-2 text-left text-sm font-medium text-gl-ink transition-colors hover:border-brand-400 hover:bg-brand-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-50"
                    >
                      {ex}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
            <Button type="submit" size="lg" fullWidth leftIcon={<SearchCheck />} loading={running} loadingText="Checking the evidence…">
              Check this claim
            </Button>
          </form>
        </Card>

        <div ref={resultRef} tabIndex={-1} className="min-w-0 space-y-4 focus:outline-none" aria-live="polite">
          {running ? (
            <Card variant="ink">
              <AgentPipeline agents={PIPELINES.misinfo} running surface="ink" title="Checking medical sources" className="relative" />
              <p className="relative mt-4 text-sm text-white/70">This usually takes 10–20 seconds while we search trusted health sources.</p>
            </Card>
          ) : failure ? (
            <>
              <ErrorState variant="block" title="We couldn't check that claim" message={failure} onRetry={() => void run(text.trim())} />
            </>
          ) : result ? (
            <>
              <ClaimVerdictCard view={result.view} />
              {result.failed && (
                <Button variant="secondary" fullWidth onClick={() => void run(result.claim)}>
                  Try again
                </Button>
              )}
              <AgentPipeline agents={PIPELINES.misinfo} trace={result.trace} variant="receipt" />
            </>
          ) : (
            <Card variant="sunken">
              <p className="font-display text-lg font-semibold text-gl-ink">How it works</p>
              <ol className="mt-3 list-decimal space-y-2 pl-5 text-body text-gl-stone-600">
                <li>We search trusted sources like the Ministry of Health and medical journals.</li>
                <li>We check the claim against your medicines and allergies.</li>
                <li>You get a clear answer: supported, mixed, not supported, or harmful for you.</li>
              </ol>
            </Card>
          )}
        </div>
      </div>

      <Card padding="none" as="section" className="mt-8" data-tour={loading && !overview ? undefined : "check-past"}>
        <CardHeader icon={<History />} eyebrow="Your history" title="Claims you've checked" description="Your dietitian can see these too, so you can talk them through together." />
        <CardSection>
          {loading && !overview ? (
            <div className="space-y-3">
              <Skeleton className="h-16" />
              <Skeleton className="h-16" />
            </div>
          ) : error && !overview ? (
            <ErrorState variant="inline" message={error} onRetry={() => void refetch()} retrying={loading} />
          ) : past.length === 0 ? (
            <EmptyState size="compact" icon={<SearchCheck />} title="Nothing checked yet" description="Claims you check will be saved here." />
          ) : (
            <>
              <ul className="space-y-3">
                {(showAll ? past : past.slice(0, PAST_LIMIT)).map((q) => (
                  <PastCheck key={q.query_id} q={q} />
                ))}
              </ul>
              {past.length > PAST_LIMIT && (
                <Button variant="ghost" className="mt-3" onClick={() => setShowAll((v) => !v)} aria-expanded={showAll}>
                  {showAll ? "Show fewer" : `Show all ${past.length} checks`}
                </Button>
              )}
            </>
          )}
        </CardSection>
      </Card>
    </>
  )
}

function PastCheck({ q }: { q: MisinfoQuery }) {
  const [open, setOpen] = useState(false)
  const panelId = useId()
  const tone = VERDICT_TONE[q.verdict] ?? "neutral"
  return (
    <li className="overflow-hidden rounded-md border border-gl-stone-100">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-gl-bg-sunk/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-medium text-gl-ink">&ldquo;{q.raw_query || q.claim}&rdquo;</span>
          <span className="mt-1 flex flex-wrap items-center gap-2 text-xs text-gl-stone-500">
            <Badge variant={TONE_BADGE[tone]} size="sm">
              {VERDICT_LABELS[q.verdict]}
            </Badge>
            {formatRelative(q.timestamp)}
          </span>
        </span>
        <ChevronDown aria-hidden="true" className={clsx("h-5 w-5 shrink-0 text-gl-stone-500 transition-transform motion-reduce:transition-none", open && "rotate-180")} />
        <span className="sr-only">{open ? "Hide answer" : "Show answer"}</span>
      </button>
      {open && (
        <div id={panelId} className="border-t border-gl-stone-100 bg-gl-bg p-3 sm:p-4">
          <ClaimVerdictCard view={fromLog(q)} headingLevel="h3" showClaim={false} />
        </div>
      )}
    </li>
  )
}

export default function PatientCheckPage() {
  return (
    <PatientShell active="check" pageTitle="Check a health claim" title="Check">
      <CheckContent />
    </PatientShell>
  )
}
