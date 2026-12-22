import { useState, type FormEvent } from "react"
import { Clock, Coffee, Droplet, Moon, Shuffle, Utensils } from "lucide-react"
import { AgentPipeline } from "@/components/shared/AgentPipeline"
import { Button } from "@/components/shared/Button"
import { Card, CardHeader, CardSection } from "@/components/shared/Card"
import { Input } from "@/components/shared/Input"
import { PIPELINES } from "@/constants/agents"
import { useToast } from "@/hooks/useToast"
import { api, getErrorMessage } from "@/lib/api"
import { GLUCOSE_BAND_LABELS, glucoseBand } from "@/lib/format"
import type { GlucoseContext, GlucoseEntryResponse } from "@/lib/types"
import { AlertList } from "./AlertList"
import { ChoiceCards } from "./ChoiceCards"
import { GlucoseInsightCard } from "./GlucoseInsightCard"

const CONTEXTS = [
  { value: "fasting" as const, label: "Fasting", hint: "On waking, before food", icon: <Moon /> },
  { value: "pre_meal" as const, label: "Before a meal", hint: "Just before eating", icon: <Coffee /> },
  { value: "post_meal" as const, label: "After a meal", hint: "About 2 hours after", icon: <Utensils /> },
  { value: "random" as const, label: "Any time", hint: "Not linked to a meal", icon: <Shuffle /> },
]

function nowLocalInput(): string {
  const d = new Date()
  d.setSeconds(0, 0)
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}

export interface GlucoseEntryFormProps {
  /** Called after a reading is saved (refresh charts / lists). */
  onLogged?: (res: GlucoseEntryResponse) => void
}

/** Fast glucose entry: value in mmol/L, when it was taken, then the glucose agent's read-out. */
export function GlucoseEntryForm({ onLogged }: GlucoseEntryFormProps) {
  const toast = useToast()
  const [raw, setRaw] = useState("")
  const [context, setContext] = useState<GlucoseContext>("random")
  const [useNow, setUseNow] = useState(true)
  const [when, setWhen] = useState(nowLocalInput)
  const [touched, setTouched] = useState(false)
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState<GlucoseEntryResponse | null>(null)
  const [error, setError] = useState<string | null>(null)

  const value = Number(raw.replace(",", "."))
  const valid = raw.trim() !== "" && Number.isFinite(value) && value >= 1 && value <= 33.3
  const fieldError = touched && !valid
    ? raw.trim() === "" ? "Enter your reading, for example 6.8." : "Readings must be between 1.0 and 33.3 mmol/L."
    : undefined
  const whenError = !useNow && (!when || new Date(when).getTime() > Date.now() + 60_000) ? "Choose a time that isn't in the future." : undefined
  const band = valid ? glucoseBand(value) : null

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setTouched(true)
    if (!valid || whenError) return
    setRunning(true)
    setError(null)
    setResult(null)
    try {
      const timestamp = useNow ? undefined : new Date(when).toISOString()
      const res = await api.logGlucose(Math.round(value * 10) / 10, context, timestamp)
      setResult(res)
      toast.success("Reading saved", `${value.toFixed(1)} mmol/L added to your log.`)
      setRaw("")
      setTouched(false)
      setUseNow(true)
      setWhen(nowLocalInput())
      onLogged?.(res)
    } catch (err) {
      const msg = getErrorMessage(err, "Couldn't save your reading. Please try again.")
      setError(msg)
      toast.error("Reading not saved", msg)
    } finally {
      setRunning(false)
    }
  }

  const insights = result?.glucose_insights ?? []

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start">
      <Card as="section" padding="none">
        <CardHeader
          eyebrow="Blood glucose"
          title="Log a reading"
          description="Type the number from your glucose meter."
          icon={<span aria-hidden="true" className="flex h-10 w-10 items-center justify-center rounded-full bg-gl-red-soft text-gl-red-ink"><Droplet className="h-5 w-5" /></span>}
        />
        <CardSection>
          <form onSubmit={submit} noValidate className="space-y-6">
            <Input
              label="Reading"
              inputMode="decimal"
              autoComplete="off"
              placeholder="e.g. 6.8"
              size="lg"
              value={raw}
              onChange={(e) => setRaw(e.target.value.replace(/[^0-9.,]/g, ""))}
              onBlur={() => setTouched(true)}
              error={fieldError}
              hint={band ? `That's ${GLUCOSE_BAND_LABELS[band].toLowerCase()} for most readings.` : "Between 1.0 and 33.3 mmol/L."}
              rightElement={<span className="px-3 text-sm font-semibold text-gl-stone-500">mmol/L</span>}
              className="numeric font-display text-2xl font-semibold"
              disabled={running}
              required
            />
            <ChoiceCards<GlucoseContext>
              legend="When did you take it?"
              options={CONTEXTS}
              value={context}
              onChange={setContext}
              columns="grid-cols-1 xs:grid-cols-2"
              disabled={running}
            />
            <div className="space-y-3">
              <label className="flex min-h-[2.75rem] cursor-pointer items-center gap-3 text-[15px] font-semibold text-gl-ink">
                <input
                  type="checkbox"
                  checked={useNow}
                  onChange={(e) => setUseNow(e.target.checked)}
                  disabled={running}
                  className="h-5 w-5 rounded border-gl-stone-300 accent-gl-ink"
                />
                <Clock aria-hidden="true" className="h-4 w-4 text-gl-stone-500" />
                Taken just now
              </label>
              {!useNow && (
                <Input
                  label="Time of reading"
                  type="datetime-local"
                  value={when}
                  max={nowLocalInput()}
                  onChange={(e) => setWhen(e.target.value)}
                  error={whenError}
                  disabled={running}
                />
              )}
            </div>
            <Button type="submit" size="lg" fullWidth loading={running} loadingText="Checking your reading…" leftIcon={<Droplet />}>
              Save reading
            </Button>
          </form>
        </CardSection>
      </Card>

      <div className="space-y-4" aria-live="polite">
        {running && (
          <Card variant="ink">
            <AgentPipeline agents={PIPELINES.glucose_entry} running surface="ink" title="Checking your reading" className="relative" />
          </Card>
        )}
        {error && !running && (
          <p role="alert" className="rounded-md bg-gl-red-soft px-4 py-3 text-sm font-semibold text-gl-red-ink">{error}</p>
        )}
        {result && !running && (
          <>
            <div className="space-y-3">
              {insights.map((ins, i) => <GlucoseInsightCard key={`${ins.kind}-${i}`} insight={ins} />)}
              {insights.length === 0 && (
                <Card padding="sm"><p className="text-sm text-gl-ink-soft">Your reading is saved. No new insights this time.</p></Card>
              )}
            </div>
            {result.alerts.length > 0 && (
              <Card padding="none" as="section">
                <CardHeader eyebrow="Alerts" title="Sent to you and your dietitian" as="h3" />
                <CardSection><AlertList alerts={result.alerts} showUnseen={false} /></CardSection>
              </Card>
            )}
            <AgentPipeline agents={PIPELINES.glucose_entry} trace={result.agent_trace} variant="receipt" />
          </>
        )}
        {!result && !running && !error && (
          <Card variant="sunken" padding="md">
            <p className="font-display text-lg font-semibold text-gl-ink">Your targets</p>
            <ul className="mt-2 space-y-1.5 text-sm text-gl-ink-soft">
              <li><strong className="font-semibold">Fasting / before meals:</strong> 4.0–7.0 mmol/L</li>
              <li><strong className="font-semibold">2 hours after meals:</strong> under 10.0 mmol/L</li>
              <li><strong className="font-semibold">Below 4.0:</strong> treat a low straight away</li>
            </ul>
            <p className="mt-3 text-xs text-gl-stone-500">MOH Clinical Practice Guidelines, T2DM 2020. Your dietitian may set different targets.</p>
          </Card>
        )}
      </div>
    </div>
  )
}
