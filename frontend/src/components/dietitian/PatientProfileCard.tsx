import type { ReactNode } from "react"
import clsx from "clsx"
import { Pill, ShieldAlert, Target } from "lucide-react"
import { RiskGauge } from "@/components/shared/RiskGauge"
import { formatNumber } from "@/lib/format"
import type { Profile } from "@/lib/types"

function Fact({ label, value, unit, tone }: { label: string; value: ReactNode; unit?: string; tone?: "warn" | "bad" }) {
  return (
    <div className="min-w-0">
      <dt className="text-2xs font-semibold uppercase tracking-wider text-gl-stone-300">{label}</dt>
      <dd className="mt-1 flex items-baseline gap-1">
        <span className={clsx("numeric font-display text-metric-sm font-semibold", tone === "bad" ? "text-gl-red-soft" : tone === "warn" ? "text-brand-300" : "text-gl-bg")}>
          {value}
        </span>
        {unit && <span className="text-xs text-gl-stone-300">{unit}</span>}
      </dd>
    </div>
  )
}

function Group({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="mb-2 flex items-center gap-1.5 text-2xs font-semibold uppercase tracking-wider text-gl-stone-300 [&_svg]:h-3.5 [&_svg]:w-3.5">
        {icon}
        {title}
      </p>
      {children}
    </div>
  )
}

export interface PatientProfileCardProps {
  profile: Profile
  /** 14-day average meal risk (0–100). */
  avgRisk: number | null
}

/** Ink clinical summary: key measures, medications, allergens, per-meal targets and the 14-day risk dial. */
export function PatientProfileCard({ profile, avgRisk }: PatientProfileCardProps) {
  const t = profile.targets
  const hba1cTone = profile.hba1c === null ? undefined : profile.hba1c >= 8 ? "bad" : profile.hba1c >= 7 ? "warn" : undefined
  const bmiTone = profile.bmi === null ? undefined : profile.bmi >= 27.5 ? "bad" : profile.bmi >= 23 ? "warn" : undefined
  return (
    <section aria-label="Clinical profile" data-tour="patient-profile" className="gl-grain-ink relative overflow-hidden rounded-lg bg-gl-ink p-5 text-gl-bg shadow-gl-ink sm:p-6">
      <div className="relative grid gap-6 lg:grid-cols-[1fr_auto]">
        <div className="grid gap-6 md:grid-cols-3">
          <Group icon={<Target aria-hidden="true" />} title="Clinical measures">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
              <Fact label="HbA1c" value={profile.hba1c !== null ? profile.hba1c.toFixed(1) : "—"} unit={profile.hba1c !== null ? "%" : undefined} tone={hba1cTone} />
              <Fact label="BMI" value={profile.bmi !== null ? profile.bmi.toFixed(1) : "—"} tone={bmiTone} />
              <Fact label="Weight" value={formatNumber(profile.weight_kg)} unit={profile.weight_kg !== null ? "kg" : undefined} />
              <Fact label="Height" value={formatNumber(profile.height_cm)} unit={profile.height_cm !== null ? "cm" : undefined} />
            </dl>
          </Group>

          <Group icon={<Pill aria-hidden="true" />} title="Medications & allergens">
            {profile.medications.length ? (
              <ul className="flex flex-wrap gap-1.5" aria-label="Medications">
                {profile.medications.map((m) => (
                  <li key={m.name} className="rounded-pill border border-gl-ink-line bg-gl-ink-soft px-2.5 py-1 text-xs font-semibold capitalize text-gl-bg">
                    {m.name}
                    {m.dose && <span className="ml-1 font-normal normal-case text-gl-stone-300">{m.dose}</span>}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-gl-stone-300">No medications recorded</p>
            )}
            <div className="mt-3">
              {profile.allergens.length ? (
                <ul className="flex flex-wrap gap-1.5" aria-label="Allergens">
                  {profile.allergens.map((a) => (
                    <li key={a} className="inline-flex items-center gap-1 rounded-pill bg-gl-red-soft px-2.5 py-1 text-xs font-semibold capitalize text-gl-red-ink">
                      <ShieldAlert aria-hidden="true" className="h-3.5 w-3.5" />
                      {a}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-gl-stone-300">No known allergens</p>
              )}
            </div>
          </Group>

          <Group icon={<Target aria-hidden="true" />} title="Targets per meal">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
              <dt className="text-gl-stone-300">Carbs</dt>
              <dd className="numeric whitespace-nowrap text-right font-semibold">≤ {formatNumber(t.carbs_g_per_meal)} g</dd>
              <dt className="text-gl-stone-300">Glycaemic load</dt>
              <dd className="numeric whitespace-nowrap text-right font-semibold">≤ {formatNumber(t.glycemic_load_per_meal)}</dd>
              <dt className="text-gl-stone-300">Sodium</dt>
              <dd className="numeric whitespace-nowrap text-right font-semibold">≤ {formatNumber(t.sodium_mg_per_meal)} mg</dd>
              <dt className="text-gl-stone-300">Protein</dt>
              <dd className="numeric whitespace-nowrap text-right font-semibold">≥ {formatNumber(t.protein_g_per_meal_min)} g</dd>
              {t.calories_kcal_daily ? (
                <>
                  <dt className="text-gl-stone-300">Energy / day</dt>
                  <dd className="numeric whitespace-nowrap text-right font-semibold">{formatNumber(t.calories_kcal_daily)} kcal</dd>
                </>
              ) : null}
            </dl>
          </Group>
        </div>

        <div className="flex flex-col items-center justify-center border-t border-gl-ink-line pt-5 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
          <p className="mb-2 text-2xs font-semibold uppercase tracking-wider text-gl-stone-300">Avg meal risk · 14 d</p>
          <RiskGauge score={avgRisk} size="md" inverted />
        </div>
      </div>
    </section>
  )
}
