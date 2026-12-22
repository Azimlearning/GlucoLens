# Deploying GlucoLens

The hosted app is the real system, not a recording:

| Part | Where | Why |
|---|---|---|
| Frontend (Next.js) | Vercel, project `glucolens` → `https://glucolens.vercel.app` | Static pages + CDN; no secrets |
| Backend (FastAPI + LangGraph + ONNX model) | Google Cloud Run, service `glucolens-api`, region `asia-southeast1` (Singapore) | Too heavy for a Vercel function; same Google project as Firebase |
| Data and sign-in | Firebase project `glucolens-b6e3e` (Auth, Firestore, Realtime Database) | Already there |

The demo logins are public (see the README), so the backend runs with **rate limits**
(`backend/middleware/rate_limit.py`): per visitor (account + IP) and a daily ceiling for everyone on meal
scans, health-claim checks, reports, consultation plans and saved entries. A visitor who hits one gets a
429 with a "try again in N minutes" message.

## Before the first deploy (once)

1. **Billing.** Cloud Run needs the Google project on a billing account (Firebase "Blaze" plan). Demo
   traffic stays inside the free tiers; set a budget alert (e.g. USD 5) in Cloud Billing → Budgets.
2. **OpenRouter credit cap.** On openrouter.ai → Keys, give the key a credit limit (e.g. USD 2). Only the
   paid fallback (Gemini 2.5 Flash-Lite) costs anything.
3. **APIs:**
   ```bash
   gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com \
       secretmanager.googleapis.com --project glucolens-b6e3e
   ```
4. **Secrets** (from `backend/.env`; values never printed):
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

## Deploy the backend

From the repo root (`Dockerfile` + `.gcloudignore` upload only `backend/`; Cloud Build builds the image):

```bash
.venv/Scripts/python scripts/cloudrun_env.py --out "$TMP/cloudrun.env.yaml" --frontend-url https://glucolens.vercel.app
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

## Deploy the frontend

```bash
cd frontend
vercel link --project glucolens --yes
# Public build-time values (the Firebase web config is public by design; no secrets here):
#   NEXT_PUBLIC_FIREBASE_*  from frontend/.env.local
#   NEXT_PUBLIC_API_URL = https://glucolens-api-892993684899.asia-southeast1.run.app/api/v1
vercel env add NEXT_PUBLIC_API_URL production
vercel deploy --target=preview      # check it, then:
vercel deploy --prod
```

Then allow the domain for Firebase sign-in: Firebase console → Authentication → Settings → Authorized
domains → add `glucolens.vercel.app`.

`NEXT_PUBLIC_*` values are inlined at build time: changing one needs a redeploy.

## Checks after a deploy

- `curl -s <backend>/health` → `{"status":"ok",...}`.
- `scripts/smoke_test.py --base-url <backend>` runs every endpoint for both roles (it calls the LLM and
  Tavily and writes, then cleans up its own records).
- Open the site on a phone, sign in as each demo user, scan a meal, check a claim, open a patient as the
  dietitian.
