import { useEffect, useState, type FormEvent } from "react"
import Head from "next/head"
import { useRouter } from "next/router"
import clsx from "clsx"
import { ArrowRight, CircleAlert, Eye, EyeOff, Lock, Mail } from "lucide-react"
import { useAuth } from "@/contexts/AuthContext"
import { Button } from "@/components/shared/Button"
import { Input } from "@/components/shared/Input"
import { IconButton } from "@/components/shared/IconButton"
import { Logo } from "@/components/shared/Logo"
import { AgentIcon } from "@/components/shared/AgentIcon"
import { FullPageLoader } from "@/components/shared/FullPageLoader"
import { CORE_AGENTS, getAgent } from "@/constants/agents"
import { api } from "@/lib/api"
import { DEMO_USERS, ROLE_HOME } from "@/lib/constants"
import { initials } from "@/lib/format"
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion"
import type { AgentVisualState } from "@/lib/types"

type DemoKey = keyof typeof DEMO_USERS

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// Positions on a ring (radius 40%) around the orchestrator, in pipeline order,
// starting at 12 o'clock. Written as literal classes so Tailwind generates them.
const RING_POSITIONS = [
  "left-[50%] top-[10%]",
  "left-[78.3%] top-[21.7%]",
  "left-[90%] top-[50%]",
  "left-[78.3%] top-[78.3%]",
  "left-[50%] top-[90%]",
  "left-[21.7%] top-[78.3%]",
  "left-[10%] top-[50%]",
  "left-[21.7%] top-[21.7%]",
]
const RING_POINTS: Array<[number, number]> = [
  [50, 10], [78.3, 21.7], [90, 50], [78.3, 78.3], [50, 90], [21.7, 78.3], [10, 50], [21.7, 21.7],
]

/** Cycles a "running" highlight around the crew; static under reduced motion. */
function useCrewCycle(count: number, enabled: boolean): number {
  const [step, setStep] = useState(0)
  useEffect(() => {
    if (!enabled) return
    const id = window.setInterval(() => setStep((s) => (s + 1) % (count + 2)), 1500)
    return () => window.clearInterval(id)
  }, [count, enabled])
  return step
}

function crewState(i: number, step: number, animate: boolean): AgentVisualState {
  // Hero: the whole crew stays in full colour; one agent at a time is shown working.
  // (steps past the last agent are a short pause where nobody runs.)
  if (animate && i === step) return "running"
  return "resting"
}

function CrewConstellation({ step, animate }: { step: number; animate: boolean }) {
  return (
    <div className="relative mx-auto aspect-square w-full max-w-[420px]" role="img" aria-label="The GlucoLens crew: eight specialist agents, routed by an orchestrator, analyse every meal">
      <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full" aria-hidden="true">
        <circle cx="50" cy="50" r="40" fill="none" stroke="rgba(255,253,248,0.08)" strokeWidth="0.4" strokeDasharray="1 1.6" />
        {RING_POINTS.map(([x, y], i) => {
          const hot = animate && i === step
          return (
            <line
              key={i}
              // Spokes run from the orchestrator's halo to just short of each avatar + label.
              x1={50 + (x - 50) * 0.36} y1={50 + (y - 50) * 0.36}
              x2={50 + (x - 50) * 0.7} y2={50 + (y - 50) * 0.7}
              stroke={hot ? "#C8893A" : "rgba(255,253,248,0.14)"}
              strokeWidth={hot ? 0.7 : 0.35}
              strokeLinecap="round"
              className="transition-[stroke] duration-slow"
            />
          )
        })}
      </svg>
      <div className="absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1">
        <span className="rounded-full bg-white/[0.06] p-2 ring-1 ring-white/10">
          <AgentIcon agent="orchestrator" size="xl" state={animate && step < CORE_AGENTS.length ? "running" : "resting"} surface="ink" decorative />
        </span>
        <span className="text-2xs font-semibold uppercase tracking-[0.14em] text-brand-300">Orchestrator</span>
      </div>
      {CORE_AGENTS.map((id, i) => (
        <div key={id} className={clsx("absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-0.5", RING_POSITIONS[i])}>
          <AgentIcon agent={id} size="lg" state={crewState(i, step, animate)} surface="ink" decorative />
          <span className={clsx("text-2xs font-semibold transition-colors duration", animate && i === step ? "text-gl-bg" : "text-gl-stone-300")}>
            {getAgent(id).name}
          </span>
        </div>
      ))}
    </div>
  )
}

export default function LoginPage() {
  const { login, user, loading: authLoading, error: authError } = useAuth()
  const router = useRouter()
  const reducedMotion = usePrefersReducedMotion()
  const animate = !reducedMotion
  const step = useCrewCycle(CORE_AGENTS.length, animate)

  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [pending, setPending] = useState<"form" | DemoKey | null>(null)

  // Wake the API while the visitor is still reading, so sign-in doesn't wait for it to start.
  useEffect(() => {
    api.health().catch(() => undefined)
  }, [])

  // Already signed in (or just signed in) → go to the role's home.
  useEffect(() => {
    if (!authLoading && user) void router.replace(ROLE_HOME[user.role])
  }, [authLoading, user, router])

  useEffect(() => {
    if (authError) setFormError(authError)
  }, [authError])

  const signIn = async (e: string, p: string, source: "form" | DemoKey) => {
    setFormError(null)
    setPending(source)
    try {
      // The "signed in → role home" effect above performs the redirect once `user` is set;
      // navigating here too would race it and abort one of the two route changes.
      await login(e, p)
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Sign-in failed. Please try again.")
      setPending(null)
    }
  }

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    const errors: { email?: string; password?: string } = {}
    if (!email.trim()) errors.email = "Enter your email address."
    else if (!EMAIL_RE.test(email.trim())) errors.email = "That doesn't look like an email address."
    if (!password) errors.password = "Enter your password."
    setFieldErrors(errors)
    if (errors.email || errors.password) return
    void signIn(email, password, "form")
  }

  if (authLoading || (user && !pending)) return <FullPageLoader label={user ? "Opening your dashboard…" : "Loading GlucoLens…"} />

  const busy = pending !== null

  return (
    <>
      <Head>
        <title>Sign in · GlucoLens</title>
      </Head>
      <div className="min-h-screen bg-gl-bg lg:grid lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        {/* ── Brand panel ── */}
        <section className="gl-grain-ink relative overflow-hidden bg-gl-ink text-gl-bg lg:flex lg:min-h-screen lg:flex-col lg:justify-between lg:p-12 xl:p-16">
          <div aria-hidden="true" className="pointer-events-none absolute -right-32 -top-32 h-96 w-96 rounded-full bg-brand-500/20 blur-3xl" />
          <div aria-hidden="true" className="pointer-events-none absolute -bottom-40 -left-24 h-96 w-96 rounded-full bg-agent-clinical/30 blur-3xl" />

          <div className="relative px-6 pb-8 pt-8 sm:px-10 lg:p-0">
            <Logo tone="dark" size="md" />
            <p className="eyebrow mt-10 !text-brand-300 lg:mt-14">Clinical nutrition companion</p>
            <p className="mt-3 max-w-xl font-display text-h2 font-semibold leading-[1.05] text-gl-bg sm:text-h1 xl:text-display">
              Every plate, read the way your dietitian would.
            </p>
            <p className="mt-4 max-w-lg text-body text-gl-stone-200 lg:text-body-lg">
              Snap a meal. A crew of specialist agents turns it into carbs, glycaemic load and risk — checked against your own targets and
              medicines, and shared with your dietitian.
            </p>

            {/* Mobile: the crew as a compact row of badges */}
            <ul className="mt-6 flex flex-wrap gap-2 lg:hidden" aria-label="The GlucoLens agent crew">
              {CORE_AGENTS.map((id) => (
                <li key={id} className="flex items-center gap-1.5 rounded-pill bg-white/[0.06] py-1 pl-1 pr-2.5 ring-1 ring-white/10">
                  <AgentIcon agent={id} size="sm" decorative />
                  <span className="text-2xs font-semibold text-gl-stone-200">{getAgent(id).name}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Desktop: the crew constellation */}
          <div className="relative hidden px-4 lg:block">
            <CrewConstellation step={step} animate={animate} />
          </div>

          <p className="relative hidden text-xs text-gl-stone-300 lg:block">
            Aligned with MOH CPG T2DM 2020 · Malaysian food composition data · Decision support, not a diagnosis
          </p>
        </section>

        {/* ── Form panel ── */}
        <main className="flex items-start justify-center px-6 py-10 sm:px-10 lg:items-center lg:py-16">
          <div className="w-full max-w-md animate-fade-in">
            <h1 className="font-display text-h2 font-semibold text-gl-ink">Sign in</h1>
            <p className="mt-2 text-body text-gl-stone-500">Welcome back. Use your clinic account, or explore with a demo profile.</p>

            {/* Demo accounts — one click */}
            <div className="mt-8 grid gap-3">
              {(Object.keys(DEMO_USERS) as DemoKey[]).map((key) => {
                const demo = DEMO_USERS[key]
                const isPending = pending === key
                return (
                  <button
                    key={key}
                    type="button"
                    disabled={busy}
                    onClick={() => void signIn(demo.email, demo.password, key)}
                    aria-busy={isPending || undefined}
                    className={clsx(
                      "group flex w-full items-center gap-4 rounded-lg border bg-gl-bg-elev p-4 text-left shadow-gl-sm transition-all duration-fast ease-gl",
                      "hover:-translate-y-0.5 hover:border-gl-stone-300 hover:shadow-gl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 focus-visible:ring-offset-gl-bg",
                      "disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:translate-y-0",
                      isPending ? "border-brand-400" : "border-gl-stone-100",
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={clsx(
                        "flex h-12 w-12 shrink-0 items-center justify-center rounded-full font-display text-base font-semibold",
                        key === "patient" ? "bg-brand-100 text-brand-800" : "bg-gl-ink text-gl-bg",
                      )}
                    >
                      {initials(demo.fullName)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold text-gl-ink">
                        Continue as {demo.name} <span className="font-normal text-gl-stone-500 max-xs:sr-only">— {key}</span>
                      </span>
                      <span className="block text-sm text-gl-stone-500">{demo.blurb}</span>
                    </span>
                    {isPending ? (
                      <span className="h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-brand-500 border-t-transparent" aria-label="Signing in" role="status" />
                    ) : (
                      <ArrowRight aria-hidden="true" className="h-5 w-5 shrink-0 text-gl-stone-400 transition-transform group-hover:translate-x-0.5 group-hover:text-gl-ink" />
                    )}
                  </button>
                )
              })}
            </div>

            <div className="my-8 flex items-center gap-4" aria-hidden="true">
              <span className="h-px flex-1 bg-gl-stone-100" />
              <span className="text-xs font-semibold uppercase tracking-wider text-gl-stone-500">or sign in with email</span>
              <span className="h-px flex-1 bg-gl-stone-100" />
            </div>

            <form onSubmit={handleSubmit} noValidate className="space-y-5">
              <Input
                label="Email"
                type="email"
                autoComplete="email"
                inputMode="email"
                placeholder="you@clinic.my"
                leftIcon={<Mail />}
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value)
                  if (fieldErrors.email) setFieldErrors((f) => ({ ...f, email: undefined }))
                }}
                error={fieldErrors.email}
                disabled={busy}
              />
              <Input
                label="Password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                placeholder="Your password"
                leftIcon={<Lock />}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value)
                  if (fieldErrors.password) setFieldErrors((f) => ({ ...f, password: undefined }))
                }}
                error={fieldErrors.password}
                disabled={busy}
                rightElement={
                  <IconButton
                    label={showPassword ? "Hide password" : "Show password"}
                    icon={showPassword ? <EyeOff /> : <Eye />}
                    size="sm"
                    onClick={() => setShowPassword((v) => !v)}
                  />
                }
              />

              {formError && (
                <div role="alert" className="flex items-start gap-2.5 rounded-md border border-gl-red/20 bg-gl-red-soft/70 px-4 py-3">
                  <CircleAlert aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-gl-red-ink" />
                  <p className="text-sm font-medium text-gl-red-ink">{formError}</p>
                </div>
              )}

              <Button type="submit" variant="ink" size="lg" fullWidth loading={pending === "form"} loadingText="Signing in…" disabled={busy && pending !== "form"}>
                Sign in
              </Button>
            </form>

            <p className="mt-8 text-center text-xs text-gl-stone-500">
              Demo accounts use the password <span className="font-mono-gl font-medium text-gl-stone-600">demo123</span>.
              GlucoLens supports, and never replaces, advice from your care team.
            </p>
          </div>
        </main>
      </div>
    </>
  )
}
