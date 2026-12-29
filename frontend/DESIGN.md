# GlucoLens Design System (v2)

> "Clinical warmth, editorial confidence." Warm paper canvas, ink anchors, a turmeric-saffron accent,
> calibrated traffic-light colours, and a crew of agent avatars that make the multi-agent pipeline visible.

This is the contract for everyone building screens in `frontend/`. Tokens live in `tailwind.config.js`
(mirrored as CSS variables in `src/styles/globals.css`). Shared components live in `src/components/shared/`.
**Tailwind only** — no inline styles, no CSS modules (exceptions listed at the end).

---

## 1. Tokens

### Colour roles

| Role | Token | Use |
|---|---|---|
| Canvas | `bg-gl-bg` | App background |
| Card | `bg-gl-bg-elev` | Cards / sheets |
| Well | `bg-gl-bg-sunk` | Inputs on cards, table headers, inset areas |
| Ink | `text-gl-ink`, `bg-gl-ink` | Primary text; hero surfaces, sidebar, dark cards |
| Ink soft / line | `bg-gl-ink-soft`, `border-gl-ink-line` | Hover and hairlines **on ink surfaces** |
| Stone | `gl-stone-50…600` | Neutrals. Borders `gl-stone-100/200` |
| Brand | `brand-50…900` (= `gl-saffron-*`) | Accent, primary CTA, focus ring, active nav |
| Traffic light | `gl-green / gl-amber / gl-red` (+ `-soft`, `-ink`) | Clinical status only |
| Data viz | `gl-teal`, `gl-plum` (+ `-soft`) | Charts, secondary categories |
| Agents | `agent-<id>` | Agent accents only (see §5) |

### Contrast rules (WCAG AA — non-negotiable)

- Body/small text on light surfaces: **`text-gl-stone-500` or darker**. `gl-stone-400` is for large text, icons, or decoration only. `gl-stone-300` is never text.
- Status chips: `bg-gl-<colour>-soft` + **`text-gl-<colour>-ink`** (e.g. `bg-gl-amber-soft text-gl-amber-ink`). Never put `text-gl-amber` on `bg-gl-amber-soft`.
- Primary button = saffron background with **ink** text (white on saffron fails AA).
- Text on ink surfaces: `text-white`, `text-white/80` for secondary, `text-white/60` minimum.
- Colour is never the only signal: traffic lights carry an icon + label (`TrafficLightBadge`), dots carry `sr-only` text.

### Typography

| Family | Class | Use |
|---|---|---|
| General Sans | `font-display` | Headings, metrics, hero copy |
| Inter | `font-sans` (default) | Body/UI |
| JetBrains Mono | `font-mono` / `.font-mono-gl` | IDs, durations, code-ish data |

Scale: `text-display-xl/lg/display` (heroes) · `text-metric-lg/metric/metric-sm` (big numbers — add `.numeric` for tabular figures) · `text-h1…h4` · `text-body-lg/body/sm/xs/2xs`.
`.eyebrow` = 11px uppercase tracking label in stone-500 (section kickers).

### Shape, depth, motion

- Radius: `rounded-sm 6` · `rounded 10` · `rounded-md 14` · `rounded-lg 20` (cards) · `rounded-xl 28` · `rounded-pill`.
- Shadows: `shadow-gl-sm` (resting), `shadow-gl` (hover/elevated), `shadow-gl-lg` (modals), `shadow-gl-ink` (ink cards), `shadow-saffron` (primary CTA), `shadow-focus`.
- Animations: `animate-rise`, `animate-fade-in`, `animate-scale-in`, `animate-slide-up`, `animate-shimmer`, `animate-agent-pulse`, `animate-progress-indeterminate`. Default duration class is `duration` (260ms). Prefix entrance motion with `motion-safe:`. A global `prefers-reduced-motion` block in `globals.css` also neutralises animations/transitions.
- Texture: `.gl-grain` / `.gl-grain-ink` for subtle paper grain on hero surfaces.
- Layout helpers: `.pb-safe-nav` (bottom padding clearing the mobile tab bar + safe area), `.pb-safe`.

---

## 2. Component kit (`@/components/shared/*`)

All components are named exports, one per file, typed props exported alongside.

### Actions
```tsx
<Button variant="primary|ink|secondary|ghost|danger" size="sm|md|lg"
        loading loadingText="Saving…" leftIcon={<Camera className="h-4 w-4" />} fullWidth>Log meal</Button>
<IconButton label="Close" variant="ghost|secondary|ink|on-ink" onClick={…}><X className="h-4 w-4" /></IconButton>
```
One `primary` per view. `ink` is the strong secondary (e.g. form submit on light panels).

### Surfaces
```tsx
<Card variant="default|elevated|ink|sunken|outline" padding="none|sm|md|lg" as="section">
  <CardHeader eyebrow="Today" title="Glucose" description="…" action={<Button size="sm">…</Button>} icon={…} />
  <CardSection divided>…</CardSection>
</Card>
```
On `variant="ink"` pass `inverted` to `CardHeader`/`CardSection`.

### Status & data
```tsx
<Badge variant="default|green|amber|red|teal|plum|brand|ink|outline" dot icon={…}>Watch</Badge>
<TrafficLightBadge value="amber" label="Carbs" />        // accepts green|amber|red|yellow|legacy strings
<TrafficLightDot value="red" />
<MetricTile label="Avg glucose" value="7.4" unit="mmol/L" caption="Last 14 days"
            tone="green|amber|red|neutral" status="amber" icon={…} size="sm|md|lg" variant="card|ink|plain" />
<ProgressRing value={62} max={100} label="Carb budget used" />   // role="meter"; label required
<RiskGauge score={72} size="sm|md|lg" inverted />        // 0–100 semicircle, band label (≥65 high, ≥35 moderate — RISK_BAND_* in lib/constants)
```

### Feedback
```tsx
<Spinner size="xs|sm|md|lg" tone="brand|current|light" />
<Skeleton className="h-20" />  <Skeleton lines={3} />  <Skeleton circle className="h-10 w-10" />
<EmptyState icon={<Utensils />} title="No meals yet" description="…" action={<Button>…</Button>} size="compact|default" />
<ErrorState message={error} onRetry={refetch} retrying={loading} variant="inline|block" />
const toast = useToast(); toast.success("Meal saved"); toast.error(getErrorMessage(e, "Couldn't save"));
```
Every data view must render **loading (Skeleton) → error (ErrorState with retry) → empty (EmptyState) → data**.

### Forms
```tsx
<Input label="Email" type="email" hint="…" error={errors.email} leftIcon={<Mail />} rightElement={…} size="md|lg" />
<TextArea label="Claim" rows={4} error={…} />
<Select label="Context" options={[{ value: "fasting", label: "Fasting" }]} placeholder="Choose…" />
<Field label="…" hint="…" error="…">{custom control}</Field>   // + fieldIds(), controlClasses()
```
Labels are always visible; errors are wired with `aria-describedby`/`aria-invalid` by the components.

### Navigation & structure
```tsx
<Tabs label="Patient sections" items={[{ id: "meals", label: "Meals" }]} value={tab} onChange={setTab} />
<TabPanel id="meals" active={tab === "meals"}>…</TabPanel>
<SegmentedControl label="Range" options={[{ value: "7d", label: "7 days" }]} value={range} onChange={setRange} />
<Modal open={open} onClose={close} title="Adjust portion" size="sm|md|lg" footer={…}>…</Modal>   // focus trap, Esc, bottom sheet on mobile
<PageHeader eyebrow="Patient" title="Good morning, Rahman" description="…" actions={…} back={{ href, label }} />
<SectionHeader title="Recent meals" action={…} />
<StaggeredCardList>{cards}</StaggeredCardList>         // CSS-only motion-safe stagger
```

### App frame
```tsx
<ProtectedRoute requiredRole="patient">                 // no flash; wrong role → ROLE_HOME redirect
  <AppShell
    navItems={[{ id: "home", label: "Home", icon: LayoutDashboard, badge: unseenCount }]}
    activeId={tab} onNavigate={setTab}                  // or give items an href
    title="Rahman" headerActions={…}
    primaryAction={{ label: "Log meal", icon: Camera, onClick: openUpload }}
    maxWidth="md|lg|xl|full">
    <PageHeader … />
    …
  </AppShell>
</ProtectedRoute>
```
AppShell gives: skip link, ink sidebar (lg+) with logo/CTA/nav/UserMenu, sticky top bar, `<main id="main">`,
mobile FAB + bottom tab bar (content gets `.pb-safe-nav` automatically). Pages render exactly one `h1` (via `PageHeader`).

Also: `Logo` / `LogoMark` (`tone="light|dark"`), `UserMenu`, `FullPageLoader`, `ErrorBoundary variant="page|section"`.

### Icons
General UI icons come from **lucide-react** (`h-4 w-4` inline, `h-5 w-5` nav, `strokeWidth` default). Decorative icons get `aria-hidden`; icon-only buttons use `IconButton` (required `label`).

---

## 3. Data layer

- **Types**: `@/lib/types` only. Shapes are tolerant of legacy seed data (optional legacy fields are marked deprecated).
- **Normalizers** (`@/lib/normalize`): every record returned by the API passes through `normalizeMeal/Glucose/Alert/Misinfo/Profile/CaseloadItem/Overview` (they tolerate legacy field names) — never read raw payloads in components.
- **API** (`@/lib/api`): `api.*` returns the **response body** (not the axios response). Pipeline calls use a 90 s timeout; 401 → one silent token refresh → sign-out (no redirect loop).
  `api.uploadMeal(base64, mealType)`, `api.confirmMeal(payload)`, `api.logGlucose(value, context)`, `api.checkMisinfo(claim)`,
  `api.generateReport()`, `api.downloadReport()` → Blob (`saveBlob(blob, name)`), `api.getDashboard()`, `api.markAlertsSeen(ids)`,
  `api.getRecentAlerts(n)`, `api.getCaseload()`, `api.getPatient(id)`, `api.getPatientOverview(id)`,
  `api.generateReportForPatient(id)`, `api.downloadReportForPatient(id)`, `api.markMisinfoDiscussed(pid, qid)`, `api.getMeetingPlan(id)`, `api.health()`.
- **Errors**: always `getErrorMessage(err, "Friendly fallback")` — handles FastAPI `detail` (string or 422 array), timeouts, network.
- **Formatting** (`@/lib/format`, Asia/Kuala_Lumpur): `formatDate/Time/DateTime/Relative/DayLabel`, `greeting()`, `formatMmol/Kcal/Grams/Mg/Pct/Duration`, `riskLabel/riskBand/riskColor` (0–100 scale), `glucoseBand`, `breachLabel`, label maps.
- **Hooks** (all return `loading` + `error`, all clean up listeners):

| Hook | Returns | Source |
|---|---|---|
| `useAuth()` | `{ user: {uid,name,role,email}, loading, error, login, logout }` | Firebase Auth + `GET /patients/{uid}` (role/name) |
| `usePatientOverview(id)` | `{ overview, loading, error, refetch, setOverview }` | `GET /patients/{id}/overview` (incl. `dietitian: {uid,name}`) |
| `usePatientMeals(id, {days,limit})` / `usePatientGlucose(id, days)` | `{ meals / readings, loading, error, refetch }` | `GET /patients/{id}/meals`, `/glucose` |
| `usePatientAlerts(id, {limit,pollMs})` | `{ alerts, unseen, loading, error, refetch, setAlerts }` | `GET /patients/{id}/alerts` (`unseen` = backend total) |
| `usePatientInsights(id)` | `{ insights, summary, loading, error, refetch }` | `GET /dashboard/` |
| `useCaseload()` | `{ caseload, loading, error, refetch }` | `GET /patients` (dietitian only) |
| `useDietitianDashboard()` / `useDietitianActions()` | caseload stats, alerts, claims / mark seen + discussed | `GET /dashboard/`, `POST /alerts/seen`, … |
| `useDietitianMeetingPlan(id)` | `{ result: {plan, agent_trace}, running, error, generate }` | `api.getMeetingPlan(id)` |
| `useApiQuery(fn, deps, {enabled})` | `{ data, loading, error, refetch, setData }` | generic, race-safe |
| `useAgentPipeline(agents, running, trace)` | `{ steps, elapsedMs }` | optimistic + reconciled trace |
| `usePrefersReducedMotion()` | `boolean` | media query |

> **Data access — backend only.** Firebase client rules deny all client reads (Firestore and RTDB), so the
> browser uses the Web SDK for **Auth only** (`lib/firebase.ts` exports `auth`). Every read goes through
> `api.*`, which enforces access (patient self or assigned dietitian). `AuthContext` loads the role/name from
> `GET /patients/{uid}`.

Seeded data is from May 2026 — design empty states for "no data in the last 7/14 days", and prefer "most recent" windows over strict calendar windows where it matters.

---

## 4. Clinical copy & safety

- Traffic-light labels: **On target / Watch / Over target** (`TRAFFIC_LIGHT_LABELS`). Verdict labels from `VERDICT_LABELS`.
- The misinformation disclaimer returned by the backend is rendered **verbatim, always** — never truncate, collapse, or hide it.
- Drug–food interaction results are shown before anything celebratory on the same screen.

---

## 5. The agent crew

The pipeline is shown with a generated crew of avatars. GlucoLens is about food, so every agent is a different Malaysian food.
They share the same face, ink outline, blush, motion states and prop position, so they read as one family; the food body and
the accent-coloured prop say which agent it is.

| Agent | Food | Prop | Why |
|---|---|---|---|
| Vision | Nasi lemak (bungkus) | camera | the dish most often photographed |
| Nutrition | Onde-onde | apple | small, sweet, carb-dense |
| Clinical | Bubur | heart | what you eat when you need care |
| Glucose | Teh tarik | droplet | the sweet drink that spikes sugar |
| Alert | Cili padi | bell | small but fiery |
| Report | Roti canai | report | flaky layers like pages |
| Dashboard | Kuih lapis | chart | layers like bars |
| Fact-check | Durian | warning | the one everyone argues about |
| Scheduling | Ketupat | calendar | the festive-date dish |
| Orchestrator | Mangkuk tingkat | nodes | the tiffin carrier holding every dish |

### Files (generated — do not hand-edit the art)

| Path | What |
|---|---|
| `docs/brand/make_crew.py` | Draws each food body and writes `crew.json` (edit food shapes here) |
| `docs/brand/crew.json` | **Source of truth** for the build (per-agent characters, colours, props) |
| `docs/brand/agents/svg/<id>-<state>.svg`, `<id>-badge.svg` | Rendered art; preview at `docs/brand/agents/preview.html` |
| `src/components/brand/AgentAvatar.tsx` | Generated React avatar (`agent`, `state: idle|running|done|error`, `size`, `decorative`, `className`) |
| `src/components/brand/crew.ts` | `CREW`, `AGENT_ORDER` |
| `src/components/brand/agent-avatar.css` | Avatar motion (includes its own reduced-motion rule) |
| `public/agents/<id>-badge.svg` | Flat badges for sizes < 32 px |

**Rebuild** (after editing a food in `make_crew.py`, or a colour/prop):
```bash
python -I docs/brand/make_crew.py docs/brand/crew.json
python -I "C:/Users/User/.claude/azimskill-marketplace/azimskill/skills/agenticons/scripts/build_crew.py" docs/brand/crew.json --out docs/brand/agents --ts --readme-dir docs/readme/agents
```
Then copy `AgentAvatar.tsx`, `crew.ts`, `agent-avatar.css` into `src/components/brand/` and the `svg/*-badge.svg` files into `public/agents/`, and **re-apply the one local edit**:
delete the line `import './agent-avatar.css';` from `AgentAvatar.tsx`. (Next's Pages Router only allows global CSS from `_app.tsx`, which already imports `@/components/brand/agent-avatar.css`.)

Accent hexes in `crew.json`, `constants/agents.ts` and `tailwind.config.js` (`agent.*`) must match. Orchestrator is olive `#8A8F2A`.

### Registry — `@/constants/agents`
`AGENTS[id]` → `{ number, name, role, description, runningLabel, typicalMs, accent: { hex, text, softBg, border, ring, solid } }`.
`PIPELINES.meal_upload | meal_confirm | glucose_entry | misinfo | weekly_report | meeting_plan | dashboard` mirror the backend orchestrator.
`getAgent(id)` is tolerant of unknown ids; `CORE_AGENTS` = the 8 user-facing agents.

### Components — always use these, never `AgentAvatar` directly in feature code
```tsx
<AgentIcon agent="clinical" size="xs|sm|md|lg|xl" state="running" surface="light|ink" decorative />
<AgentChip agent="clinical" label="Clinical review" />           // attribution line under a result
<AgentPipeline agents={PIPELINES.meal_upload} running />          // while the request is in flight
<AgentPipeline agents={PIPELINES.meal_upload} trace={res.agent_trace} variant="vertical|horizontal|receipt" />
```

**Sizes**: `xs` 20 · `sm` 28 render the flat **badge** (`/agents/<id>-badge.svg`) with a small status dot. `md` 40 · `lg` 56 · `xl` 88 render the full **avatar**. Under 32 px always use the badge (chips, receipts, ticker spots).

**State mapping** (`AgentVisualState` → avatar):

| UI state | Meaning | Avatar |
|---|---|---|
| `resting` (default) | Decorative, not part of a run | `done` pose (calm, full colour) |
| `idle` / `pending` | Queued | `idle` (greyed badge) |
| `running` | Working | `running` (motion; stops under reduced motion) |
| `done` (trace `ok`) | Finished | `done` |
| `fallback` | Finished with fallback output | `done` + small **amber** marker |
| `error` | Failed | `error` — **sticky**: once an agent errors in a run it stays `error` even if a later trace entry says ok (`reconcileTrace`) |
| `skipped` | Not run | `idle`, 60 % opacity |

**Rules**
- Pass `decorative` whenever the agent's name is written next to the icon (chips, pipeline rows). Otherwise the icon carries its own accessible label.
- The crew represents **agents only**. Don't use it for empty states, error pages, generic buttons or illustrations — use lucide icons there.
- Pipelines announce progress through an `aria-live` line; don't add a second live region for the same run.
- Motion: avatar animation is CSS and honours `prefers-reduced-motion`. Login's constellation cycle stops (all `resting`) under reduced motion.

---

## 6. Do / Don't

**Do**
- Compose screens from `AppShell` + `PageHeader` + `Card`s; keep one primary action per view.
- Use `-ink` tokens for status text and `.numeric` for numbers that update.
- Render every async state (skeleton / error + retry / empty / data).
- Use `formatX` helpers for every date, number and unit.

**Don't**
- Inline `style={}` (except the exceptions below), arbitrary hex colours in feature code, or emoji as icons.
- Read raw Firestore docs or `response.data` in components.
- Put two primary buttons side by side, or use colour alone to convey status.

### Inline-style exceptions (documented)
1. `AgentPipeline` progress bar width (`style={{ width: pct% }}`) — dynamic value.
2. Generated `AgentAvatar.tsx` (`style={{ overflow: 'visible' }}`) — generated file, not hand-edited.
3. Chart libraries' computed SVG attributes.

---

## 7. Onboarding (intro, tour, "Tour" launcher)

- **Who and when:** every signed-in user, on their first sign-in on a browser (stored per uid in `localStorage`, keys `glucolens.v1.*`). It starts only inside the app shell, never on `/`. Signing out removes it; signing in as someone else rebuilds it.
- **Replay:** the "Tour" pill (bottom-right; bottom-left above the tab bar below `lg`; hidden there on `/patient/log`) or **Show me around** in the account menu.
- **Patient chapters:** Home, Log a meal, Meals, Trends, Check, Care, Profile.
- **Dietitian chapters:** Caseload, Inbox, Patient record (first patient in the caseload; left out if there is none).
- **Where it lives:** words and targets in `src/lib/onboarding.ts`, mount in `components/shared/Onboarding.tsx`, engine in `public/onboarding/` (azimskill `onboardingv2`, plus `destroy()`, phone scrolling and brand CSS; keep these when updating it). Targets are `data-tour="..."` attributes; leave them off while a block is still loading. If the page shows an `ErrorState`, the step appears at once without a spotlight and says the part couldn't load.
- **Rule:** no step writes data, calls an AI model or opens a file picker. The only "press it" steps switch a view or fill the claim box.
- **Check:** run the backend on `:8000`, build with `NEXT_PUBLIC_API_URL=http://localhost:8000/api/v1`, `npx next start -p 3000`, then:

```bash
uv run --no-project --with playwright python <skill>/scripts/check_tour.py http://localhost:3000 --out <folder> --enter "Continue as Rahman"
uv run --no-project --with playwright python <skill>/scripts/check_tour.py http://localhost:3000 --out <folder> --enter "Continue as Dr. Aisyah" --skip-page /dietitian/uid_meiling   # same chapter as the first patient
```
In Git Bash prefix `MSYS_NO_PATHCONV=1`.
