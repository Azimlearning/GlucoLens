import { useRouter } from "next/router"
import { Camera, Droplet } from "lucide-react"
import { PageHeader } from "@/components/shared/PageHeader"
import { SegmentedControl } from "@/components/shared/SegmentedControl"
import { GlucoseEntryForm } from "@/components/patient/GlucoseEntryForm"
import { MealLogFlow } from "@/components/patient/MealLogFlow"
import { PatientShell } from "@/components/patient/PatientShell"

type Mode = "meal" | "glucose"

/** /patient/log — log a meal photo (default) or a glucose reading (?type=glucose). */
export default function PatientLogPage() {
  const router = useRouter()
  const mode: Mode = router.query.type === "glucose" ? "glucose" : "meal"

  const setMode = (m: Mode) => {
    void router.replace({ pathname: "/patient/log", query: m === "glucose" ? { type: "glucose" } : {} }, undefined, { shallow: true, scroll: false })
  }

  return (
    <PatientShell active="log" pageTitle={mode === "meal" ? "Log a meal" : "Log glucose"} title="Log">
      <PageHeader
        eyebrow="Log"
        title={mode === "meal" ? "What are you eating?" : "How is your glucose?"}
        description={
          mode === "meal"
            ? "Take a photo of your plate. GlucoLens checks it against your targets before anything is saved."
            : "Add a reading from your meter. You'll get a plain-language read-out straight away."
        }
      >
        <SegmentedControl<Mode>
          label="What to log"
          value={mode}
          onChange={setMode}
          options={[
            { value: "meal", label: "Meal photo", icon: <Camera />, tour: "log-mode-meal" },
            { value: "glucose", label: "Glucose reading", icon: <Droplet />, tour: "log-mode" },
          ]}
        />
      </PageHeader>
      {mode === "meal" ? <MealLogFlow /> : <GlucoseEntryForm />}
    </PatientShell>
  )
}
