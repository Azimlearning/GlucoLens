import { useMemo, useState } from "react"
import Link from "next/link"
import { Camera, UtensilsCrossed } from "lucide-react"
import { Button } from "@/components/shared/Button"
import { EmptyState } from "@/components/shared/EmptyState"
import { ErrorState } from "@/components/shared/ErrorState"
import { Modal } from "@/components/shared/Modal"
import { PageHeader } from "@/components/shared/PageHeader"
import { SegmentedControl } from "@/components/shared/SegmentedControl"
import { Skeleton } from "@/components/shared/Skeleton"
import { MealHistoryItem } from "@/components/patient/MealHistoryItem"
import { PatientShell } from "@/components/patient/PatientShell"
import { usePatientShell } from "@/components/patient/PatientShellContext"
import { RECENT, usePatientMeals } from "@/hooks/usePatientRecords"
import { useToast } from "@/hooks/useToast"
import { api, getErrorMessage } from "@/lib/api"
import { dayKey, formatDayLabel, formatKcal, formatTime } from "@/lib/format"
import { byNewest } from "@/lib/normalize"
import type { Meal } from "@/lib/types"

type Range = "14" | "30" | "90"

const primaryLink =
  "inline-flex min-h-[44px] items-center gap-2 rounded-pill bg-brand-500 px-5 py-2.5 text-sm font-semibold text-gl-ink shadow-saffron transition-colors hover:bg-brand-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2"

function HistoryContent() {
  const { uid } = usePatientShell()
  const toast = useToast()
  const [range, setRange] = useState<Range>("30")
  const { meals, loading, error, refetch, setMeals } = usePatientMeals(uid, { days: Number(range), limit: RECENT.limit })
  const [pending, setPending] = useState<Meal | null>(null)
  const [deleting, setDeleting] = useState(false)

  const groups = useMemo(() => {
    const map = new Map<string, Meal[]>()
    for (const m of [...meals].sort(byNewest)) {
      const k = dayKey(m.timestamp)
      map.set(k, [...(map.get(k) ?? []), m])
    }
    return [...map.entries()]
  }, [meals])

  const confirmDelete = async () => {
    if (!pending) return
    setDeleting(true)
    try {
      await api.deleteMeal(pending.meal_id)
      setMeals((prev) => (prev ?? []).filter((m) => m.meal_id !== pending.meal_id))
      toast.success("Meal deleted", `${pending.name} was removed from your history.`)
      setPending(null)
      void refetch()
    } catch (err) {
      toast.error("Couldn't delete this meal", getErrorMessage(err, "Please try again in a moment."))
    } finally {
      setDeleting(false)
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="Meals"
        title="Your meal history"
        description="Every meal you've saved, newest first. Tap a meal to see what was on the plate."
        actions={
          <Link href="/patient/log" className={primaryLink}>
            <Camera aria-hidden="true" className="h-4 w-4" />
            Log a meal
          </Link>
        }
      >
        <SegmentedControl<Range>
          label="Show meals from"
          tour="history-range"
          value={range}
          onChange={setRange}
          options={[
            { value: "14", label: "14 days" },
            { value: "30", label: "30 days" },
            { value: "90", label: "90 days" },
          ]}
        />
      </PageHeader>

      {loading && meals.length === 0 && !error ? (
        <div className="space-y-6" aria-busy="true" aria-label="Loading meals">
          {[0, 1].map((g) => (
            <div key={g} className="space-y-3">
              <Skeleton className="h-5 w-32" />
              <Skeleton className="h-[4.5rem]" />
              <Skeleton className="h-[4.5rem]" />
            </div>
          ))}
        </div>
      ) : error && meals.length === 0 ? (
        <ErrorState title="Couldn't load your meals" message={error} onRetry={() => void refetch()} retrying={loading} />
      ) : groups.length === 0 ? (
        <EmptyState
          icon={<UtensilsCrossed />}
          title={`No meals in the last ${range} days`}
          description="Snap a photo of your next plate. GlucoLens will check it and keep it here for you and your dietitian."
          action={
            <Link href="/patient/log" className={primaryLink}>
              <Camera aria-hidden="true" className="h-4 w-4" />
              Log a meal
            </Link>
          }
        />
      ) : (
        <div className="space-y-8">
          {groups.map(([key, dayMeals], i) => {
            const kcal = dayMeals.reduce((a, m) => a + (m.calories || 0), 0)
            return (
              <section key={key} aria-labelledby={`day-${key}`} data-tour={i === 0 ? "history-list" : undefined}>
                <div className="mb-3 flex items-baseline justify-between gap-3">
                  <h2 id={`day-${key}`} className="font-display text-h4 font-semibold text-gl-ink">
                    {formatDayLabel(dayMeals[0].timestamp)}
                  </h2>
                  <p className="numeric text-sm text-gl-stone-500">
                    {dayMeals.length} meal{dayMeals.length === 1 ? "" : "s"} · {formatKcal(kcal)}
                  </p>
                </div>
                <ul className="space-y-3">
                  {dayMeals.map((m) => (
                    <MealHistoryItem key={m.meal_id} meal={m} onDelete={setPending} />
                  ))}
                </ul>
              </section>
            )
          })}
        </div>
      )}

      <Modal
        open={!!pending}
        onClose={() => !deleting && setPending(null)}
        dismissible={!deleting}
        title="Delete this meal?"
        description={pending ? `${pending.name} · ${formatDayLabel(pending.timestamp)}, ${formatTime(pending.timestamp)}` : undefined}
        footer={
          <>
            <Button variant="secondary" onClick={() => setPending(null)} disabled={deleting}>
              Keep it
            </Button>
            <Button variant="danger" onClick={() => void confirmDelete()} loading={deleting} loadingText="Deleting…">
              Delete meal
            </Button>
          </>
        }
      >
        <p className="text-body text-gl-stone-600">It will be removed from your history, your trends and your dietitian&apos;s view. This can&apos;t be undone.</p>
      </Modal>
    </>
  )
}

export default function PatientHistoryPage() {
  return (
    <PatientShell active="meals" pageTitle="Meal history" title="Meals">
      <HistoryContent />
    </PatientShell>
  )
}
