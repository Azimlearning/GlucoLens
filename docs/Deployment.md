# Deploying GlucoLens

The hosted app is the real system, not a recording:

| Part | Where | Notes |
|---|---|---|
| Frontend (Next.js) | Vercel project `glucolens` → <https://glucolens-phi.vercel.app> | `glucolens.vercel.app` was taken |
| Backend (FastAPI + LangGraph + ONNX model) | Vercel project `glucolens-api` → <https://glucolens-api.vercel.app> | Python function in `sin1` (Singapore), next to the database; 2 GB, 120 s limit |
| Data and sign-in | Firebase project `glucolens-b6e3e` (Auth, Firestore, Realtime Database) | Free Spark plan: 50,000 Firestore reads a day |

The demo logins are public (see the README), so the backend runs with **rate limits**
(`backend/middleware/rate_limit.py`): per visitor (account + IP) and a daily ceiling on meal scans,
health-claim checks, reports, consultation plans and saved entries. A visitor who hits one gets a 429 with
a "try again in N minutes" message. The counters live in memory, so each running instance counts
separately: they slow abuse down but do not cap spend. **Give the OpenRouter key a credit limit** (openrouter.ai → Keys).

The free Firebase plan allows **50,000 Firestore reads a day** and resets at midnight Pacific time (3 or 4 pm in
Malaysia). Past that, sign-in and every page answer "The database is over its usage limit". The API avoids both
(`firebase_tools.cached_read`): it keeps patient data in memory until it changes, and saves a snapshot in the Realtime
Database (`/read_cache`, closed to clients) that newly started instances use instead of reading Firestore again. If the
allowance does run out, the last snapshot is shown even if it is out of date, so an entry saved after that moment may not
appear until the reset. Data that has never been read since the last deploy of this feature has no snapshot and still
answers with the error.

## Deploy the backend

From the repo root. The bundle script copies `backend/` without tests or `.env` files and pins the packages.

```bash
API="$TMP/vercel-api"
.venv/Scripts/python scripts/vercel_api_bundle.py --out "$API"
(cd "$API" && vercel link --project glucolens-api --yes)
# First deploy, or when a value in backend/.env changes (prints names only):
.venv/Scripts/python scripts/vercel_api_env.py backend/.env "$API" https://glucolens-phi.vercel.app
(cd "$API" && vercel deploy --prod --yes)
curl -s https://glucolens-api.vercel.app/health
```

The URL is reachable by anyone, but every route except `/health` requires a Firebase sign-in token.

## Deploy the frontend

```bash
cd frontend
vercel link --project glucolens --yes
# Public build-time values (the Firebase web config is public by design; no secrets here):
#   NEXT_PUBLIC_FIREBASE_*  from frontend/.env.local
#   NEXT_PUBLIC_API_URL = https://glucolens-api.vercel.app/api/v1
vercel env add NEXT_PUBLIC_API_URL production
vercel deploy --prod
```

- `NEXT_PUBLIC_*` values are inlined at build time: changing one needs a redeploy.
- `frontend/vercel.json` sets the framework. Without it, a project created from the CLI deploys "successfully"
  and serves 404 on every page.
- A new domain must be allowed for sign-in: Firebase console → Authentication → Settings → Authorized domains.

Pushing to GitHub does not deploy; run the commands above.

## Checks after a deploy

- `curl -s https://glucolens-api.vercel.app/health` → `{"status":"ok",...}`.
- `scripts/smoke_test.py --base-url https://glucolens-api.vercel.app --image backend/tests/fixtures/nasi_lemak.jpg`
  runs every endpoint for both roles (it calls the LLM and Tavily and writes, then cleans up its own records).
- Open the site on a phone, sign in as each demo user, scan a meal, check a claim, open a patient as the
  dietitian.

## Demo data ages

The dashboards show the last 7 to 30 days. Refresh the seeded history with `scripts/seed_demo.py` before a
demo; it replaces only its own earlier records.

## Alternative backend host: Google Cloud Run

Not in use: the Google project has no active billing account. The `Dockerfile` and `scripts/cloudrun_env.py` are
prepared but have not been deployed. If the API moves there, update `NEXT_PUBLIC_API_URL` and redeploy the frontend.

1. **Billing.** Cloud Run needs the Google project on a billing account (Firebase "Blaze" plan). Demo
   traffic stays inside the free tiers; set a budget alert (e.g. USD 5) in Cloud Billing → Budgets.
2. **APIs:**
   ```bash
   gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com \
       secretmanager.googleapis.com --project glucolens-b6e3e
   ```
3. **Secrets** (from `backend/.env`; values never printed):
   ```bash
   P=glucolens-b6e3e
   for pair in OPENAI_API_KEY:glucolens-openai-api-key TAVILY_API_KEY:glucolens-tavily-api-key \
               FIREBASE_PRIVATE_KEY:glucolens-firebase-private-key; do
     var=${pair%%:*}; name=${pair##*:}
     .venv/Scripts/python -c "import sys; from dotenv import dotenv_values; sys.stdout.write(dotenv_values('backend/.env')['$var'])" \
       | gcloud secrets create "$name" --data-file=- --replication-policy=automatic --project $P
   done
   SA="$(gcloud projects describe $P --format='value(projectNumber)')-compute@developer.gserviceaccount.com"
   for name in glucolens-openai-api-key glucolens-tavily-api-key glucolens-firebase-private-key; do
     gcloud secrets add-iam-policy-binding "$name" --member="serviceAccount:$SA" \
       --role=roles/secretmanager.secretAccessor --project $P
   done
   ```
   To rotate a key later: `gcloud secrets versions add <name> --data-file=-`, then redeploy.

From the repo root (`Dockerfile` + `.gcloudignore` upload only `backend/`; Cloud Build builds the image):

```bash
.venv/Scripts/python scripts/cloudrun_env.py --out "$TMP/cloudrun.env.yaml" --frontend-url https://glucolens-phi.vercel.app
gcloud run deploy glucolens-api --source . --region asia-southeast1 --project glucolens-b6e3e \
  --allow-unauthenticated --memory 2Gi --cpu 1 --concurrency 20 --timeout 120 \
  --min-instances 0 --max-instances 2 \
  --env-vars-file "$TMP/cloudrun.env.yaml" \
  --set-secrets OPENAI_API_KEY=glucolens-openai-api-key:latest,TAVILY_API_KEY=glucolens-tavily-api-key:latest,FIREBASE_PRIVATE_KEY=glucolens-firebase-private-key:latest
rm "$TMP/cloudrun.env.yaml"
curl -s https://glucolens-api-892993684899.asia-southeast1.run.app/health
```

`--allow-unauthenticated` makes the URL reachable; every route except `/health` still requires a Firebase
sign-in token. `--max-instances 2` caps cost (and keeps the in-memory rate limits meaningful).
