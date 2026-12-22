# Polish pass — December 2026

What changed in GlucoLens 1.1.0, and why. Detail lives in the linked docs.

## The core: recognising Malaysian food

- **On-device Malaysian-dish model.** A small image model (EfficientNet-B0, 16 MB, about 11 ms per photo on CPU)
  trained on 1,151 openly licensed photos. It knows 21 dishes from the nutrition table plus an "other" class.
  It names the right dish first 75% of the time on held-out photos and has it in its top three 91% of the time.
  See `docs/Food_Model.md`.
- **Whole dishes stay whole.** The model's guesses are passed to the multimodal LLM as hints, and when both agree
  the dish keeps its nutrition-table name, so nasi lemak is "Nasi Lemak" (with its own MyFCD-based values), not
  "coconut rice + sambal". Side dishes on the same plate are still listed separately.
- **Works when the LLM doesn't.** If the LLM is down or slow and the model is confident, the main dish is still
  recognised and the patient is asked to confirm it.
- **Nutrition table** grew from 30 to 43 Malaysian dishes, with aliases (including Malay names), fibre and GI.

## Reliability

- **Any OpenAI-compatible provider.** The demo runs on OpenRouter: free models first, with a cheap paid model
  (Gemini 2.5 Flash-Lite, about $0.0003 a call) as the last fallback only.
- **Deadlines instead of timeouts.** Each agent gets a deadline that its LLM calls respect, so a slow model makes
  the agent use its rule-based fallback rather than failing the whole step. Every response carries an
  `agent_trace` showing what ran, how long it took and whether a fallback was used.
- **Safe errors.** Raw provider errors (which can contain key fragments) never reach the browser.
- **Fewer database reads.** Unseen-alert counts use Firestore count queries instead of reading every alert, and
  the apps check for new alerts with a small request once a minute. If the free Firestore quota is ever used
  up, the API answers 503 "try again later" (shown on screen) instead of a 500.

## Bugs fixed

- The dietitian got "403 Forbidden" on every patient screen.
- Glucose readings were never saved.
- Analysing a photo (before saving) created alerts.
- Mixed plates (economy rice, nasi kandar) always fell back to a generic guess.
- The dietitian's report button called the wrong endpoint and read the wrong field.
- Alerts were pushed to the wrong realtime path; the caseload query used the wrong field.
- Editing portions before saving left the old score: the meal is now rescored from the saved portions.
- Reads from older Firestore documents (different field names) broke screens; all reads now go through
  normalizers.

## The apps

- **Bolder redesign** of both apps on one design system (`frontend/DESIGN.md`).
- **Patient:** home with latest glucose and time in range, meal logging with review and portion editing,
  trends (glucose band, meal-risk bars), health-claim checker, care (dietitian, weekly PDF, visit plan), profile.
- **Dietitian:** caseload sorted by risk with search and filters, a patient record with Overview, Meals, Alerts,
  Health claims and Consultation tabs, and a caseload-wide inbox.
- **Agent crew.** Every agent has its own character (a Malaysian food: nasi lemak for Vision, teh tarik for
  Glucose, durian for Fact-check, mangkuk tingkat for the Orchestrator…), shown live as the pipeline runs.
- **All data through the API.** The browser no longer reads Firestore directly; Firebase client rules are
  read-only least privilege (`firestore.rules`, `database.rules.json`, not yet deployed).

## Quality

- 250+ offline backend tests (`pytest backend/tests`), no API keys needed.
- `scripts/smoke_test.py` checks every endpoint live for both roles and cleans up after itself (36/36 passing).
- `scripts/seed_demo.py` gives both demo patients 14 days of recent, realistic history, tagged so it can be
  replaced or removed without touching real data.

## Known limits

- The on-device model names one dish per photo and covers 21 of the 43 dishes; the rest rely on the LLM.
- Free OpenRouter models are often rate-limited; expect occasional fallbacks without the paid backup.
- Firebase Storage is not enabled, so weekly PDFs are downloaded directly rather than stored.
