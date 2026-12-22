# GlucoLens — Agent Framework

How the backend's agents are wired together: the event pipelines, the orchestrator's guarantees, and how a
request travels from a router to the dashboard. For each agent's clinical logic see `docs/GlucoLens_PRD_v2.md`
Section 5; for conventions see `CLAUDE.md`.

## The agents

| # | Agent | File | What it does |
|---|---|---|---|
| 1 | Vision | `backend/agents/vision_agent.py` | Identifies each dish and its portion: an on-device Malaysian-dish model (`tools/food_classifier.py`) plus a multimodal LLM; MyDietCam stub kept |
| 2 | Nutrition | `nutrition_agent.py` | Fuzzy-matches dishes to `tools/nutrition_db.json` (43 Malaysian dishes) and totals carbs, GL, sodium, fibre |
| 3 | Clinical | `clinical_agent.py` | Scores the meal against the patient's targets, medications and allergens; traffic light, `risk_score`, `risk_breakdown` |
| 4 | Glucose | `glucose_agent.py` | Classifies readings, links them to meals and finds personal spike patterns |
| 5 | Alert | `alert_agent.py` | Raises alerts on target breaches and notifies the patient and dietitian (RTDB; Telegram/email stubs) |
| 6 | Report | `report_agent.py` | Builds the weekly clinical PDF (ReportLab + matplotlib) |
| 7 | Dashboard | `dashboard_agent.py` | Packages the role-specific payload and pushes it live to RTDB |
| 8 | Fact-check (misinfo) | `misinfo_agent.py` | Checks a health claim against trusted sources in parallel and against the patient's profile |
| — | Scheduling | `scheduling_agent.py` | Drafts a consultation agenda for the dietitian (has a rule-based fallback) |
| 9 | Orchestrator | `orchestrator.py` | Validates the event, runs the pipeline as a LangGraph graph, records the trace |

In the app every agent has its own character (a Malaysian food) from `docs/brand/crew.json`; see `frontend/DESIGN.md`.

## Pipelines

Defined in `PIPELINES` in `backend/agents/orchestrator.py`. Order matters: each agent reads what earlier agents wrote to state.

| Event | Agents | Triggered by |
|---|---|---|
| `meal_upload` | Vision → Nutrition → Clinical → Alert → Dashboard | `POST /api/v1/meals/upload` |
| `meal_confirm` | Alert → Dashboard | `POST /api/v1/meals/confirm` (after the meal is saved) |
| `glucose_entry` | Glucose → Alert → Dashboard | `POST /api/v1/glucose/entry` |
| `misinformation_query` | Misinfo → Dashboard | `POST /api/v1/misinfo/check` |
| `weekly_report` | Report → Dashboard | `POST /api/v1/reports/weekly[/{patient_id}]` |
| `dashboard_load` | Glucose → Dashboard | `GET /api/v1/dashboard/` (`?patient_id=` for a dietitian) |

Scheduling and the PDF download run outside the graph through two orchestrator wrappers,
`generate_meeting_plan(patient_id)` and `render_report_pdf(patient_id)`, so routers never import an agent.

**Upload is a dry run by default.** `meal_upload` with `dry_run=true` analyses the photo and skips the Alert
agent; nothing is saved. The patient reviews the result and `meals/confirm` saves it and raises alerts.

## What the orchestrator guarantees

`orchestrator.run(state)` never raises. It always returns a state.

1. **Validation.** `classify_event` checks the event type and its required fields (`EVENT_REQUIREMENTS` in
   `backend/models/state.py`). An invalid event returns at once with an error.
2. **Cache.** `dashboard_load` is served from a 5-minute cache keyed by `(viewer, patient)`. Any write event
   (confirm, glucose, misinfo, report, non-dry-run upload) invalidates every cached view involving that patient.
3. **Timeouts and deadlines.** Each node has `AGENT_NODE_TIMEOUT_S` (20 s), except Vision (40 s) and Misinfo (45 s);
   the whole pipeline has `PIPELINE_TIMEOUT_S` (75 s). Before a node runs, the orchestrator sets an LLM deadline
   (`backend/utils/deadline.py`) just inside its timeout. Every LLM call shortens its request timeout to fit and
   gives up early when too little time is left, so a slow provider makes the agent use its own rule-based
   fallback instead of the whole node timing out. Partial results are kept when the pipeline times out.
4. **Fallbacks.** A node that raises or times out is replaced by its `FALLBACK_OUTPUTS` entry, so later agents
   still run on a known shape.
5. **Trace.** Every response carries `agent_trace`: one entry per agent with `status`
   (`ok`, `fallback`, `error`, `skipped`), `duration_ms` and a short note. The frontend's pipeline view reads it.
6. **Safe errors.** `errors` in API responses are `[{agent, error}]` with text from `PUBLIC_ERROR_MESSAGES`.
   Raw exception text (which can contain SDK details) stays in the server log and the audit log only.
7. **Human in the loop.** A critical alert with `risk_score >= 80` adds an informational
   `flagged_for_human_review` entry.
8. **Audit.** Every run is written to the audit log, fire-and-forget, so it never slows the response.

## State

All data flows through `GlucoLensState` (`backend/models/state.py`). Agents return partial updates with only
the keys they own; `errors` and `agent_trace` use a merge-unique reducer so parallel writes don't clobber each
other. When you add a key, add it to both `GlucoLensState` and `EMPTY_STATE`, and add a fallback value in
`FALLBACK_OUTPUTS` if an agent owns it.

## LLM provider

`tools/openai_tools.py` talks to any OpenAI-compatible API. Set `OPENAI_BASE_URL` (for example OpenRouter),
`OPENAI_MODEL` / `OPENAI_VISION_MODEL`, and on OpenRouter optional `OPENAI_MODEL_FALLBACKS` /
`OPENAI_VISION_MODEL_FALLBACKS`, which the router tries in order when a model is rate-limited or down.
The demo uses free models first and a cheap paid model (Gemini 2.5 Flash-Lite) only as the last fallback.

## Recognising Malaysian dishes

The Vision agent runs an on-device classifier first (EfficientNet-B0, ONNX, about 11 ms on CPU, 21 dishes from
the nutrition table plus "other"). Its top-3 guesses go to the LLM as hints; when the LLM agrees, the dish keeps
its nutrition-table name (`gpt4v+local`). If the LLM is down and the model is confident, the main dish is still
recognised (`local_model`) and the patient is asked to confirm it. Whole dishes stay whole: nasi lemak is
"Nasi Lemak", not "coconut rice + sambal". Details and accuracy: `docs/Food_Model.md`.

## Data access

- All Firestore reads go through `tools/profile_tools.py` normalizers, because older and newer documents use
  different field names (`dietitian_id`, `hba1c_percent`, plain-string medications and so on).
- List reads (meals, glucose, alerts, misinfo, caseload, overview) go through `tools/patient_data.py`.
- Clinical safety rules live in tools: `drug_food_interactions.py` (with Malay aliases and class fallbacks),
  `gi_index.py`, `moh_guidelines.py`.
- Every LLM prompt is a named constant in `tools/prompts.py`; JSON responses use `openai_tools.json_with_retry`.

## Auth

Every route except `/health` needs a Firebase ID token. Dependencies in `backend/middleware/auth.py`:
`require_user`, `require_patient`, `require_dietitian`, and `require_patient_access` (the patient themself or
their assigned dietitian). The token's UID always overrides any id in the request body.

## Endpoints

| Method | Path | Who |
|---|---|---|
| GET | `/health` | anyone |
| POST | `/api/v1/meals/upload` · `/meals/confirm` | patient |
| GET / DELETE | `/api/v1/meals/{meal_id}` | owner or their dietitian |
| POST | `/api/v1/glucose/entry` | patient |
| POST | `/api/v1/misinfo/check` | patient |
| POST | `/api/v1/reports/weekly` · GET `/reports/download` | patient (own report) |
| POST | `/api/v1/reports/weekly/{patient_id}` · GET `/reports/download/{patient_id}` | patient access |
| GET | `/api/v1/dashboard/` | any user (`?patient_id=` for a dietitian) |
| GET | `/api/v1/alerts/recent` · POST `/alerts/seen` | any user (dietitians see their caseload) |
| GET | `/api/v1/patients` | dietitian caseload |
| GET | `/api/v1/patients/{id}` · `/overview` · `/meals` · `/glucose` · `/alerts` | patient access |
| POST | `/api/v1/patients/{id}/misinfo/{query_id}/discussed` | patient access |
| POST | `/api/v1/scheduling/meeting-plan/{patient_id}` | patient access |

## Testing

```bash
.venv/Scripts/python -m pytest backend/tests -q        # offline, fakes for Firestore/RTDB, no API keys used
.venv/Scripts/python scripts/smoke_test.py --base-url http://127.0.0.1:8011   # live check of every endpoint
```

The smoke test signs in as both demo users, calls every endpoint, checks that no raw SDK error text leaks into a
response, and deletes the records it created.
