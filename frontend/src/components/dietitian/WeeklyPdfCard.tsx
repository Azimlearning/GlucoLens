import { useEffect, useState } from "react"
import { Check, Download, ExternalLink, FileText } from "lucide-react"
import { Card, CardHeader, CardSection } from "@/components/shared/Card"
import { Button } from "@/components/shared/Button"
import { ErrorState } from "@/components/shared/ErrorState"
import { AgentPipeline } from "@/components/shared/AgentPipeline"
import { AgentChip } from "@/components/shared/AgentChip"
import { AgentIcon } from "@/components/shared/AgentIcon"
import { PIPELINES } from "@/constants/agents"
import { api, getErrorMessage, saveBlob } from "@/lib/api"
import { formatTime } from "@/lib/format"
import { useToast } from "@/hooks/useToast"
import type { WeeklyReportResponse } from "@/lib/types"

const CONTENTS = [
  "Meal log with traffic lights and risk",
  "Calorie, carb and glycaemic-load trends",
  "Glucose readings and time in range",
  "Alerts and drug–food interactions",
  "Swap suggestions and clinical notes",
]

type Stage = "idle" | "generating" | "downloading"

function fileName(name: string): string {
  const slug = name.trim().replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "") || "patient"
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kuala_Lumpur" }).format(new Date())
  return `GlucoLens_weekly_${slug}_${day}.pdf`
}

export interface WeeklyPdfCardProps {
  patientId: string
  patientName: string
}

/**
 * Weekly clinical PDF: runs the Report agent for this patient (POST /reports/weekly/{id}),
 * then downloads the rendered PDF (GET /reports/download/{id}). If generation fails the
 * PDF can still be downloaded, since the download renders from the current record.
 */
export function WeeklyPdfCard({ patientId, patientName }: WeeklyPdfCardProps) {
  const toast = useToast()
  const [stage, setStage] = useState<Stage>("idle")
  const [result, setResult] = useState<WeeklyReportResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [downloadedAt, setDownloadedAt] = useState<string | null>(null)

  useEffect(() => {
    setStage("idle")
    setResult(null)
    setError(null)
    setDownloadedAt(null)
  }, [patientId])

  const download = async (): Promise<void> => {
    setStage("downloading")
    try {
      const blob = await api.downloadReportForPatient(patientId)
      saveBlob(blob, fileName(patientName))
      setDownloadedAt(new Date().toISOString())
      setError(null)
      toast.success("Weekly report downloaded", fileName(patientName))
    } catch (err) {
      const msg = getErrorMessage(err, "Couldn't download the PDF.")
      setError(msg)
      toast.error("Couldn't download the PDF", msg)
    } finally {
      setStage("idle")
    }
  }

  const generate = async () => {
    setError(null)
    setStage("generating")
    try {
      const res = await api.generateReportForPatient(patientId)
      setResult(res)
      if (!res.success) toast.info("Report agent finished with warnings", "Downloading the PDF from the current record.")
    } catch (err) {
      const msg = getErrorMessage(err, "The report agent couldn't finish.")
      setError(msg)
      toast.error("Report generation failed", msg)
      setStage("idle")
      return
    }
    await download()
  }

  const busy = stage !== "idle"

  return (
    <Card padding="none" as="section" aria-labelledby="weekly-pdf-title" data-tour="patient-pdf" className="flex flex-col">
      <CardHeader
        as="h3"
        icon={<AgentIcon agent="report" size="md" state={stage === "generating" ? "running" : "resting"} decorative />}
        title={<span id="weekly-pdf-title">Weekly clinical report</span>}
        description="A PDF for the record or to share with the care team."
      />
      <CardSection className="flex-1 space-y-4">
        <ul className="space-y-1.5 text-sm text-gl-stone-600">
          {CONTENTS.map((c) => (
            <li key={c} className="flex gap-2">
              <Check aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-gl-green" />
              {c}
            </li>
          ))}
        </ul>

        {stage === "generating" && <AgentPipeline agents={PIPELINES.weekly_report} running title="Report pipeline" />}
        {stage !== "generating" && result?.agent_trace && (
          <AgentPipeline agents={PIPELINES.weekly_report} trace={result.agent_trace} variant="receipt" />
        )}

        {error && <ErrorState variant="inline" title="Something went wrong" message={error} />}

        {downloadedAt && !busy && (
          <p className="flex items-center gap-1.5 text-sm font-semibold text-gl-green-ink" role="status">
            <Check aria-hidden="true" className="h-4 w-4" />
            Downloaded at {formatTime(downloadedAt)}
          </p>
        )}
      </CardSection>
      <CardSection divided className="flex flex-wrap items-center gap-2">
        <Button
          variant="ink"
          leftIcon={<FileText />}
          loading={busy}
          loadingText={stage === "generating" ? "Running report agent…" : "Preparing PDF…"}
          onClick={() => void generate()}
        >
          {result ? "Regenerate & download" : "Generate & download"}
        </Button>
        {(result || error) && !busy && (
          <Button variant="secondary" leftIcon={<Download />} onClick={() => void download()}>
            Download PDF
          </Button>
        )}
        {result?.pdf_url && !busy && (
          <a
            href={result.pdf_url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded-pill px-2 text-sm font-semibold text-gl-stone-600 underline-offset-2 hover:text-gl-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
          >
            Stored copy
            <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        )}
      </CardSection>
      <CardSection divided className="!py-3">
        <AgentChip agent="report" />
      </CardSection>
    </Card>
  )
}
