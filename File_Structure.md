# GlucoLens — File Structure Specification
**Version:** 1.0 · **Date:** 15 May 2026

This is the **canonical file structure** for the GlucoLens build. Every file listed must exist with the described purpose. New files outside this tree should not be added without updating this document.

---

## Root Layout

```
glucolens/
├── backend/                    # FastAPI + LangGraph backend
├── frontend/                   # Next.js + Tailwind frontend
├── docs/                       # PRD, agent framework notes, brand assets, test pictures
├── scripts/                    # Seeding, smoke test, dev helpers
├── ml/                         # Training code for the local Malaysian-dish classifier (see "ML" below)
├── tests/                      # E2E (Playwright) and fixtures
├── firebase.json               # Points the Firebase CLI at the two rules files below (not auto-deployed)
├── firestore.rules             # Read-only least privilege: owner + assigned dietitian; no client writes
├── database.rules.json         # RTDB: /dashboard/$uid readable by $uid; no client writes
├── Dockerfile                  # Backend image for the alternative Cloud Run host (with .dockerignore, .gcloudignore)
├── pytest.ini                  # Backend test config (run from the repo root)
├── CLAUDE.md                   # Claude Code project instructions
├── File_Structure.md           # THIS FILE
├── .gitignore
└── README.md
```

The old flat copy of the backend (`GlucoLens Agent/`) was removed; `backend/` is the only backend.

---

## Backend Tree

```
backend/
├── main.py                          # FastAPI app: routers, CORS, request-id/session-id middleware,
│                                    #   JSON 500 handler (CORS-safe), version from config.APP_VERSION.
├── config.py                        # Pydantic Settings (loads backend/.env), APP_VERSION, CORS origins.
├── requirements.txt
├── .env.example                     # Source of truth for backend env vars.
│
├── agents/                          # One file per LangGraph agent. Each exports `node(state) -> dict`.
│   ├── __init__.py                  # Re-exports all agent modules.
│   ├── orchestrator.py              # Agent 9. Pipelines per event, per-node timeout + fallback,
│   │                                #   agent_trace, dashboard cache, safe public errors, audit log.
│   ├── vision_agent.py              # Agent 1. Food recognition: local ONNX dish classifier (hints +
│   │                                #   LLM-down fallback) + vision LLM.
│   ├── nutrition_agent.py           # Agent 2. Nutrition DB lookup, GI/GL, LLM estimate fallback.
│   ├── clinical_agent.py            # Agent 3. Targets, traffic light, risk score + breakdown, swaps.
│   ├── glucose_agent.py             # Agent 4. Reading insights, meal↔glucose correlation, triggers.
│   ├── alert_agent.py               # Agent 5. Threshold breaches → Firestore + RTDB (patient + dietitian).
│   ├── report_agent.py              # Agent 6. Weekly PDF brief (build_report_pdf for downloads).
│   ├── dashboard_agent.py           # Agent 7. Role-aware dashboard payload → RTDB live channel.
│   ├── misinfo_agent.py             # Agent 8. Claim extraction, evidence search, verdict + disclaimer.
│   └── scheduling_agent.py          # Meeting-plan agenda for patient/dietitian reviews.
│
├── tools/                           # Cross-agent utilities. Pure functions + thin clients.
│   ├── firebase_tools.py            # Admin SDK clients + normalized fetch_user / fetch_patient_profile, writes.
│   ├── profile_tools.py             # Normalizers: profile, user, meal, alert, glucose, misinfo (legacy-tolerant).
│   ├── patient_data.py              # Read helpers: recent meals/glucose/alerts/misinfo, caseload, overview.
│   ├── openai_tools.py              # chat_completion / chat_json / vision wrappers with retries.
│   ├── tavily_tools.py              # tavily_search wrapper.
│   ├── pdf_tools.py                 # ReportLab helpers.
│   ├── prompts.py                   # ALL LLM prompt templates + DISCLAIMER_TEXT.
│   ├── nutrition_db.json            # Malaysian dishes (per 100 g). Ground truth for Agent 2.
│   ├── food_classifier.py           # Local Malaysian-dish classifier: classify_image() via onnxruntime
│   │                                #   (lazy singleton, never raises) + DB-name helpers.
│   ├── food_model/                  # Committed model artefacts (built by ml/train_food_classifier.py):
│   │   ├── malaysian_food.onnx      #   EfficientNet-B0, logits over the classes in labels.json.
│   │   ├── labels.json              #   index -> nutrition_db.json dish name (+ "other").
│   │   └── model_meta.json          #   preprocessing, LLM-down fallback threshold, test metrics.
│   ├── gi_index.py                  # Curated glycaemic index lookups.
│   ├── drug_food_interactions.py    # Drug–food interaction matrix.
│   ├── moh_guidelines.py            # MOH CPG reference values.
│   ├── population_averages.py       # Population post-meal glucose averages for Agent 4.
│   └── normalize.py                 # Food-name / number / ISO-time helpers.
│
├── models/
│   ├── state.py                     # GlucoLensState TypedDict + EMPTY_STATE, EVENT_TYPES, merge_unique reducer.
│   ├── requests.py                  # API request models.
│   └── responses.py                 # API response models (all pipeline responses carry agent_trace).
│
├── routers/                         # Thin FastAPI routers (/api/v1/...).
│   ├── common.py                    # session id + pipeline response envelope (sanitized errors).
│   ├── meals.py                     # POST /meals/upload, POST /meals/confirm, GET|DELETE /meals/{id}
│   ├── glucose.py                   # POST /glucose/entry
│   ├── misinfo.py                   # POST /misinfo/check
│   ├── reports.py                   # POST /reports/weekly[/{pid}], GET /reports/download[/{pid}]
│   ├── dashboard.py                 # GET /dashboard/?patient_id=
│   ├── alerts.py                    # POST /alerts/seen, GET /alerts/recent
│   ├── patients.py                  # GET /patients, /patients/{pid}[/overview|/meals|/glucose|/alerts],
│   │                                #   POST /patients/{pid}/misinfo/{qid}/discussed
│   ├── scheduling.py                # POST /scheduling/meeting-plan/{pid}
│   └── health.py                    # GET /health  (no auth)
│
├── middleware/
│   └── auth.py                      # require_user, require_patient, require_dietitian,
│                                    #   require_patient_access, assert_can_access_patient.
│
├── utils/
│   ├── logging.py                   # agent_logger(name) → structlog logger.
│   ├── cache.py                     # Thread-safe TTL/LRU caches.
│   └── timeout.py                   # asyncio timeout wrapper.
│
└── tests/                           # Offline pytest suite (in-memory Firestore/RTDB fakes).
    ├── conftest.py                  # Fakes, demo users in their real legacy shapes, auth patching.
    ├── unit/                        # test_<agent>_agent.py, test_profile_tools, test_patient_data, test_read_cache,
    │                                #   test_auth, test_orchestrator, test_normalize, test_pdf_tools,
    │                                #   test_food_classifier, ...
    ├── fixtures/                    # nasi_lemak.jpg, satay.jpg (PD/CC0, see CREDITS.md) for real inference.
    └── api/
        └── test_routes.py           # HTTP contract: auth rules, status codes, side effects.
```

### Backend Dependencies (`requirements.txt`)

```
fastapi==0.111.0
uvicorn[standard]==0.29.0
pydantic==2.7.1
pydantic-settings==2.2.1
python-dotenv==1.0.1

# LangGraph / OpenAI
langgraph==0.2.16
langchain==0.2.6
langchain-openai==0.1.8
langchain-core==0.2.11
openai==1.30.5

# Firebase
firebase-admin==6.5.0

# Tavily
tavily-python==0.3.3

# HTTP + parsing
httpx==0.27.0
beautifulsoup4==4.12.3

# PDF
reportlab==4.2.0
matplotlib==3.9.0

# Local Malaysian-dish classifier (CPU inference only; training deps live in ml/requirements-train.txt)
onnxruntime
numpy

# Logging
structlog==24.1.0

# Testing
pytest==8.2.0
pytest-asyncio==0.23.6
```

---

## Frontend Tree

```
frontend/
├── vercel.json                 # Framework preset for the Vercel project (see docs/Deployment.md)
├── package.json
├── tsconfig.json
├── tailwind.config.js               # Design tokens (see DESIGN.md).
├── next.config.js
├── postcss.config.js
├── .env.local.example               # NEXT_PUBLIC_* vars (copy to .env.local).
├── DESIGN.md                        # Design system: tokens, components, agent crew, data layer.
│
├── public/
│   ├── favicon.svg
│   ├── logo-mark.svg
│   ├── glucolens.mp4                # 64-second explainer (also on YouTube, which the README links to).
│   ├── onboarding/ob-tour.{js,css}  # Guided-tour engine (loaded after sign-in, see DESIGN.md).
│   └── agents/<id>-badge.svg        # Small agent-crew badges (generated, see docs/brand/).
│
└── src/
    ├── pages/                       # Next.js Pages Router.
    │   ├── _app.tsx                 # AuthProvider + ToastProvider + global styles.
    │   ├── _document.tsx
    │   ├── index.tsx                # Sign-in + role-based redirect.
    │   ├── patient/
    │   │   ├── index.tsx            # Home: latest glucose, time in range, meals, alerts.
    │   │   ├── log.tsx              # Log a meal (photo → review → save) or a glucose reading.
    │   │   ├── history.tsx          # Meal history.
    │   │   ├── trends.tsx           # Glucose band + meal-risk charts, nutrient averages.
    │   │   ├── check.tsx            # Health-claim checker (misinfo agent).
    │   │   ├── misinfo.tsx          # Redirects to /patient/check (old link).
    │   │   ├── care.tsx             # Dietitian, weekly PDF, visit prep.
    │   │   └── profile.tsx
    │   └── dietitian/
    │       ├── index.tsx            # Caseload sorted by risk, search + filters.
    │       ├── [patient_id].tsx     # Patient record: ?tab=overview|meals|alerts|claims|consultation.
    │       └── inbox.tsx            # Caseload-wide alert inbox.
    │
    ├── components/
    │   ├── brand/                   # Agent crew (generated): AgentAvatar.tsx, crew.ts, agent-avatar.css.
    │   ├── patient/                 # PatientShell, MealLogFlow, MealPhotoPicker, MealItemCard, MealVerdictHero,
    │   │                            # RiskBreakdownCard, SwapSuggestions, GlucoseEntryForm, GlucoseTrendChart,
    │   │                            # ClaimVerdictCard, WeeklyReportCard, AppointmentPrepCard, … (+ pure helpers
    │   │                            # mealMath.ts, glucoseStatus.ts, chartTheme.ts, barWidth.ts).
    │   ├── dietitian/               # DietitianShell, CaseloadTable, CaseloadStats, NeedsAttentionCard, MealLog,
    │   │                            # AlertList, AlertHistory, HealthClaimLog, MeetingPlanCard, WeeklyPdfCard,
    │   │                            # PatientProfileCard, RiskBandBadge, …
    │   └── shared/                  # AppShell, Card, Button, IconButton, Badge, Input/Select/TextArea/Field,
    │                                # Modal, Tabs, SegmentedControl, Skeleton, Spinner, EmptyState, ErrorState,
    │                                # ErrorBoundary, ProtectedRoute, AgentPipeline, AgentChip, AgentIcon,
    │                                # RiskGauge, TrafficLight, MetricTile, ProgressRing, Logo, UserMenu, Onboarding, …
    │
    ├── hooks/                       # Data hooks — all reads go through the backend API.
    │   ├── useApiQuery.ts           # Generic fetch/loading/error/refetch.
    │   ├── usePatientOverview.ts    # GET /patients/{id}/overview.
    │   ├── usePatientRecords.ts     # Meals, glucose, alerts (cheap 60 s background check for new alerts).
    │   ├── usePatientInsights.ts
    │   ├── useCaseload.ts
    │   ├── useDietitianDashboard.ts
    │   ├── useDietitianMeetingPlan.ts
    │   ├── useDietitianActions.ts
    │   ├── useAgentPipeline.ts      # Animated agent progress while a pipeline call runs.
    │   ├── usePrefersReducedMotion.ts
    │   └── useToast.ts
    │
    ├── lib/
    │   ├── firebase.ts              # Firebase JS SDK — exports `auth` only.
    │   ├── api.ts                   # Axios client: JWT attach, 401 refresh, getErrorMessage().
    │   ├── queryCache.ts            # Last answer per query, in memory, so opened pages show at once.
    │   ├── normalize.ts             # Tolerant parsing of API payloads (legacy field names).
    │   ├── types.ts                 # All shared TypeScript types.
    │   ├── constants.ts             # Risk bands, disclaimer, labels.
    │   ├── onboarding.ts            # First-login intro and tour: words, chapters, targets.
    │   ├── agentTrace.ts            # agent_trace helpers.
    │   └── format.ts                # Date/number formatters.
    │
    ├── constants/agents.ts          # Agent ids, names, pipeline order.
    ├── contexts/                    # AuthContext (user + role), ToastContext.
    └── styles/globals.css
```

### Frontend Dependencies (`package.json` — key entries)

```json
{
  "dependencies": {
    "next": "14.2.3",
    "react": "18.3.1",
    "react-dom": "18.3.1",
    "firebase": "10.12.2",
    "recharts": "2.12.7",
    "axios": "1.7.2",
    "lucide-react": "0.383.0",
    "react-dropzone": "14.2.3",
    "tailwindcss": "3.4.4"
  },
  "devDependencies": {
    "typescript": "5.4.5",
    "@types/react": "18.3.3",
    "@types/node": "20.14.2",
    "autoprefixer": "10.4.19",
    "postcss": "8.4.38"
  }
}
```

---

## Scripts

```
scripts/
├── seed_demo.py                # Recent 14-day seed-tagged history for Rahman + Mei Ling (non-destructive;
│                               #   --dry-run, --clean-seed). Also merges canonical profile fields + targets.
├── smoke_test.py               # Live check of every endpoint for both roles against a running backend.
├── vercel_api_bundle.py        # Builds the folder deployed as the Vercel project glucolens-api (docs/Deployment.md).
├── vercel_api_env.py           # Pushes backend/.env to that project (prints names only).
├── cloudrun_env.py             # Env file for the alternative Cloud Run host (not in use).
├── seed_firestore.py           # First-time setup: Auth users + legacy-shape profiles and May 2026 data.
├── create_demo_users.py        # Auth users only.
├── seed_storage.py             # Uploads sample meal images to Firebase Storage.
├── warmup.py                   # Pings OpenAI, Tavily, Firebase to warm cold starts.
├── generate_demo_pdf.py        # Pre-generates Rahman's weekly PDF as backup.
└── reset_demo.py               # DESTRUCTIVE: clears all meals/glucose/alerts/misinfo (seeded or not).
```

---

## ML (local Malaysian-dish classifier)

```
ml/
├── prepare_dataset.py          # Downloads -> ml/data/prepared/{train_pool,eval_myfood11}/<dish>/ + manifest.json
│                               #   (maps source classes to nutrition_db.json names; reads image bytes only).
├── train_food_classifier.py    # Seeded CPU transfer learning, test metrics, ONNX export + parity check;
│                               #   writes backend/tools/food_model/* and ml/results.md.
├── requirements-train.txt      # CPU torch/torchvision/onnx for ml/.venv-train (NOT the backend venv).
├── results.md                  # Held-out test report (top-1/top-3, per class, confusions, OOD check).
├── data/                       # gitignored: downloaded datasets + prepared images.
├── runs/                       # gitignored: checkpoints, training logs.
└── .venv-train/                # gitignored: training virtualenv.
```

---

## Docs

```
docs/
├── readme/                     # Pictures for README.md (screens, team, event, agent crew).
├── GlucoLens_PRD_v2.md        # Product Requirements Document (this build).
├── Food_Model.md               # Local Malaysian-dish classifier: data, licences, training, results, retraining.
├── File_Structure.md           # THIS FILE.
├── Checklist.md                # 72-hour build checklist.
├── CLAUDE.md                   # Claude Code project instructions.
├── architecture.md             # (Optional) Deeper architecture diagrams.
└── api.md                      # (Optional) Auto-generated FastAPI OpenAPI export.
```

---

## Tests

```
tests/
├── e2e/
│   ├── meal_upload.e2e.ts      # Playwright: full meal upload flow.
│   ├── misinfo_check.e2e.ts    # Full misinformation flow.
│   └── dietitian_view.e2e.ts   # Caseload + drilldown + PDF download.
└── fixtures/
    ├── nasi_lemak.jpg
    ├── char_kuey_teow.jpg
    └── sample_misinfo_queries.json
```

---

## Naming Conventions

### Python (Backend)
- Files: `snake_case.py`
- Classes: `PascalCase`
- Functions: `snake_case`
- Constants: `UPPER_SNAKE_CASE`
- Private helpers: `_leading_underscore`
- Agent files always end with `_agent.py` (except `orchestrator.py`).
- Tool files always end with `_tools.py`.
- Each agent file exposes a single public `node(state) -> dict` function.

### TypeScript (Frontend)
- Files: `PascalCase.tsx` for components, `camelCase.ts` for hooks/utilities.
- Component files: one component per file, file named after the component.
- Hook files: prefix with `use`, e.g. `useAuth.ts`.
- Types: defined in `lib/types.ts`; import from there, never duplicate.
- Constants: `UPPER_SNAKE_CASE` in `lib/constants.ts`.

### Firebase
- Collection names: lowercase, plural (`users`, `patients`, `meals`).
- Document IDs: `uid_<role>` for users, UUIDv4 elsewhere.
- RTDB paths: lowercase, slash-separated.

---

## Module Dependency Rules

To keep the build clean across 72 hours, dependencies are **one-directional**:

```
routers/  →  agents/  →  tools/  →  models/
              ↓
         middleware/
              ↓
            utils/
```

- `tools/` may import from `models/` and `utils/` only.
- `agents/` may import from `tools/`, `models/`, `utils/`.
- `routers/` may import from `agents/`, `models/`, `middleware/`, `utils/`.
- `middleware/` may import from `utils/` and `models/` only.
- **No reverse imports.** No `agents/` importing from `routers/`.
- **No cross-agent imports.** Agents communicate via state. If an agent needs data another agent produced, it reads from state — not by calling the other agent directly. Orchestrator handles all sequencing.

---

## File Creation Order (for the 72h build)

This order minimizes blocking dependencies:

1. `backend/config.py` + `backend/models/state.py` + `backend/utils/logging.py`
2. `backend/tools/firebase_tools.py` + `backend/tools/openai_tools.py` + `backend/tools/tavily_tools.py`
3. `backend/tools/nutrition_db.json` + `backend/tools/prompts.py` + lookup dicts
4. `backend/agents/vision_agent.py` → `nutrition_agent.py` → `clinical_agent.py`
5. `backend/agents/alert_agent.py` + `dashboard_agent.py`
6. `backend/agents/misinfo_agent.py` + `glucose_agent.py` + `report_agent.py`
7. `backend/agents/orchestrator.py`
8. `backend/routers/*.py` + `backend/main.py`
9. `scripts/seed_firestore.py` + `scripts/seed_storage.py` (later: `scripts/seed_demo.py`)
10. Frontend: `lib/firebase.ts` → `lib/api.ts` → `lib/types.ts` → `contexts/AuthContext.tsx`
11. Frontend: `pages/index.tsx` (login) → `pages/patient/index.tsx` → `pages/dietitian/index.tsx`
12. Frontend components (in the order patient flow → dietitian flow)
13. End-to-end smoke tests
14. Polish + buffer

---

*This file structure is canonical. Deviations require an update to this document.*
