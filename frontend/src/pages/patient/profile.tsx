import { useState, type ReactNode } from "react"
import { AlertTriangle, LogOut, Pill, Target, UserRound } from "lucide-react"
import { useRouter } from "next/router"
import { DietitianCard } from "@/components/patient/DietitianCard"
import { PatientShell } from "@/components/patient/PatientShell"
import { usePatientShell } from "@/components/patient/PatientShellContext"
import { Badge } from "@/components/shared/Badge"
import { Button } from "@/components/shared/Button"
import { Card, CardHeader, CardSection } from "@/components/shared/Card"
import { ErrorState } from "@/components/shared/ErrorState"
import { PageHeader } from "@/components/shared/PageHeader"
import { Skeleton } from "@/components/shared/Skeleton"
import { useAuth } from "@/contexts/AuthContext"
import { usePatientOverview } from "@/hooks/usePatientOverview"
import { useToast } from "@/hooks/useToast"
import { formatNumber, initials, titleCase } from "@/lib/format"
import { DEFAULT_TARGETS } from "@/lib/normalize"

function ProfileContent() {
  const { uid } = usePatientShell()
  const { user, logout } = useAuth()
  const router = useRouter()
  const toast = useToast()
  const { overview, loading, error, refetch } = usePatientOverview(uid)
  const [signingOut, setSigningOut] = useState(false)

  const profile = overview?.profile
  const t = profile?.targets ?? DEFAULT_TARGETS
  const name = profile?.name || overview?.user?.name || user?.name || "You"
  const pending = loading && !overview

  const signOut = async () => {
    setSigningOut(true)
    try {
      await logout()
      await router.replace("/")
    } catch {
      toast.error("Couldn't sign out", "Please try again.")
      setSigningOut(false)
    }
  }

  const details: Array<[string, ReactNode]> = [
    ["Age", profile?.age != null ? `${profile.age} years` : "—"],
    ["Sex", profile?.sex ? titleCase(profile.sex) : "—"],
    ["Diagnosed", profile?.diagnosed != null ? String(profile.diagnosed) : "—"],
    ["HbA1c", profile?.hba1c != null ? `${formatNumber(profile.hba1c, 1)}%` : "—"],
    ["BMI", profile?.bmi != null ? formatNumber(profile.bmi, 1) : "—"],
    ["Weight", profile?.weight_kg != null ? `${formatNumber(profile.weight_kg)} kg` : "—"],
    ["Height", profile?.height_cm != null ? `${formatNumber(profile.height_cm)} cm` : "—"],
  ]

  const perMeal: Array<[string, string]> = [
    ["Carbohydrates", `up to ${formatNumber(t.carbs_g_per_meal)} g`],
    ["Glycaemic load", `up to ${formatNumber(t.glycemic_load_per_meal)}`],
    ["Sodium", `up to ${formatNumber(t.sodium_mg_per_meal)} mg`],
    ["Protein", `at least ${formatNumber(t.protein_g_per_meal_min)} g`],
  ]
  const daily: Array<[string, string]> = [
    ...(t.calories_kcal_daily ? [["Energy", `about ${formatNumber(t.calories_kcal_daily)} kcal`] as [string, string]] : []),
    ...(t.carbs_g_daily ? [["Carbohydrates", `up to ${formatNumber(t.carbs_g_daily)} g`] as [string, string]] : []),
  ]

  return (
    <>
      <PageHeader eyebrow="Profile" title="About you" description="Your health details and targets, set by your care team. Ask your dietitian if anything needs changing." />

      {error && !overview && <ErrorState variant="inline" title="Couldn't load your profile" message={error} onRetry={() => void refetch()} retrying={loading} className="mb-6" />}

      <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
        <div className="space-y-6">
          <Card padding="none" as="section" aria-labelledby="profile-details">
            <div className="flex items-center gap-4 border-b border-gl-stone-100 px-5 py-5 sm:px-6">
              <span aria-hidden="true" className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-gl-ink font-display text-xl font-semibold text-white">
                {pending ? <UserRound className="h-6 w-6" /> : initials(name)}
              </span>
              <div className="min-w-0">
                {pending ? <Skeleton className="h-6 w-48" /> : <h2 id="profile-details" className="truncate font-display text-h3 font-semibold text-gl-ink">{name}</h2>}
                <p className="truncate text-sm text-gl-stone-500">{user?.email ?? ""}</p>
                <p className="mt-1 text-sm text-gl-stone-600">Type 2 diabetes</p>
              </div>
            </div>
            <CardSection>
              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {details.map(([label, value]) => (
                  <div key={label} className="rounded-md bg-gl-bg-sunk px-3 py-2.5">
                    <dt className="text-xs text-gl-stone-500">{label}</dt>
                    <dd className="numeric text-[15px] font-semibold text-gl-ink">{pending ? <Skeleton className="mt-1 h-4 w-12" /> : value}</dd>
                  </div>
                ))}
              </dl>
            </CardSection>
          </Card>

          <Card padding="none" as="section" data-tour={pending ? undefined : "profile-details"}>
            <CardHeader icon={<Pill />} eyebrow="Medicines" title="What you take" description="GlucoLens checks your meals and health claims against these." />
            <CardSection>
              {pending ? (
                <Skeleton lines={2} />
              ) : profile?.medications?.length ? (
                <ul className="divide-y divide-gl-stone-100">
                  {profile.medications.map((m) => (
                    <li key={m.name} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                      <span className="text-[15px] font-semibold text-gl-ink">{m.name}</span>
                      {m.dose && <span className="text-sm text-gl-stone-600">{m.dose}</span>}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-body text-gl-stone-600">No medicines on file.</p>
              )}
            </CardSection>
          </Card>

          <Card padding="none" as="section">
            <CardHeader icon={<AlertTriangle />} eyebrow="Allergies" title="Foods to avoid" />
            <CardSection>
              {pending ? (
                <Skeleton className="h-7 w-40" />
              ) : profile?.allergens?.length ? (
                <ul className="flex flex-wrap gap-2">
                  {profile.allergens.map((a) => (
                    <li key={a}>
                      <Badge variant="red" size="md">{titleCase(a)}</Badge>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-body text-gl-stone-600">No allergies on file.</p>
              )}
            </CardSection>
          </Card>
        </div>

        <div className="space-y-6">
          <Card padding="none" as="section" data-tour={pending ? undefined : "profile-targets"}>
            <CardHeader icon={<Target />} eyebrow="Targets" title="Your goals for each meal" description="Every meal you log is checked against these." />
            <CardSection>
              <TargetList rows={perMeal} pending={pending} />
              {daily.length > 0 && (
                <>
                  <h3 className="eyebrow mb-2 mt-6">For the whole day</h3>
                  <TargetList rows={daily} pending={pending} />
                </>
              )}
              <p className="mt-5 text-sm text-gl-stone-600">
                Glucose: <strong className="font-semibold text-gl-ink">4.0–7.0 mmol/L</strong> fasting or before meals, <strong className="font-semibold text-gl-ink">under 10.0</strong> two hours after.
              </p>
            </CardSection>
          </Card>

          <DietitianCard dietitian={overview?.dietitian} loading={loading} />

          <Card as="section" aria-label="Sign out">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-[15px] font-semibold text-gl-ink">Signed in as {user?.email ?? name}</p>
                <p className="text-sm text-gl-stone-600">Sign out on shared phones or computers.</p>
              </div>
              <Button variant="secondary" leftIcon={<LogOut />} onClick={() => void signOut()} loading={signingOut} loadingText="Signing out…">
                Sign out
              </Button>
            </div>
          </Card>
        </div>
      </div>
    </>
  )
}

function TargetList({ rows, pending }: { rows: Array<[string, string]>; pending: boolean }) {
  return (
    <dl className="divide-y divide-gl-stone-100">
      {rows.map(([label, value]) => (
        <div key={label} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
          <dt className="text-[15px] text-gl-ink">{label}</dt>
          <dd className="numeric text-[15px] font-semibold text-gl-ink">{pending ? <Skeleton className="h-4 w-20" /> : value}</dd>
        </div>
      ))}
    </dl>
  )
}

export default function PatientProfilePage() {
  return (
    <PatientShell active="profile" pageTitle="Profile" title="Profile">
      <ProfileContent />
    </PatientShell>
  )
}
