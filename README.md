<div align="center">

<img src="docs/readme/logo.svg" width="130" alt="GlucoLens logo">

# GlucoLens

**Every plate, read the way your dietitian would.**<br>
A meal photo becomes diabetes-aware feedback for the patient and a clinical brief for their dietitian, with Malaysian food in mind.

<p>
  <a href="https://glucolens-phi.vercel.app"><img src="https://img.shields.io/badge/Live_demo-glucolens--phi.vercel.app-b45309?style=for-the-badge&logo=vercel&logoColor=white" alt="Live demo: glucolens-phi.vercel.app"></a>
  <a href="https://glucolens-phi.vercel.app/glucolens.mp4"><img src="https://img.shields.io/badge/Watch-25--second_video-ff0000?style=for-the-badge" alt="Watch the 25-second video"></a>
  <img src="https://img.shields.io/badge/UM_Deep_Tech_Challenge_2026-Finalist-c9184a?style=for-the-badge" alt="UM Deep Tech Challenge 2026: Finalist">
  <img src="https://img.shields.io/badge/Backend_tests-275_passing-2ea44f?style=for-the-badge" alt="Backend tests: 275 passing">
</p>

<sub>built with</sub>

<p>
  <img src="https://img.shields.io/badge/Next.js_14-000000?style=flat&logo=nextdotjs&logoColor=white" alt="Next.js 14">
  <img src="https://img.shields.io/badge/React_18-20232a?style=flat&logo=react&logoColor=61dafb" alt="React 18">
  <img src="https://img.shields.io/badge/TypeScript-3178c6?style=flat&logo=typescript&logoColor=white" alt="TypeScript">
  <img src="https://img.shields.io/badge/Tailwind_CSS_3-06b6d4?style=flat&logo=tailwindcss&logoColor=white" alt="Tailwind CSS 3">
  <img src="https://img.shields.io/badge/Recharts-22b5bf?style=flat&logo=chartdotjs&logoColor=white" alt="Recharts">
</p>

<p>
  <img src="https://img.shields.io/badge/Python_3.13-3776ab?style=flat&logo=python&logoColor=white" alt="Python 3.13">
  <img src="https://img.shields.io/badge/FastAPI-009688?style=flat&logo=fastapi&logoColor=white" alt="FastAPI">
  <img src="https://img.shields.io/badge/LangGraph-1c3c3c?style=flat&logo=langchain&logoColor=white" alt="LangGraph">
  <img src="https://img.shields.io/badge/Firebase-dd2c00?style=flat&logo=firebase&logoColor=white" alt="Firebase">
  <img src="https://img.shields.io/badge/ReportLab-333333?style=flat" alt="ReportLab">
</p>

<p>
  <img src="https://img.shields.io/badge/ONNX_Runtime-005ced?style=flat&logo=onnx&logoColor=white" alt="ONNX Runtime">
  <img src="https://img.shields.io/badge/PyTorch_(training)-ee4c2c?style=flat&logo=pytorch&logoColor=white" alt="PyTorch for training">
  <img src="https://img.shields.io/badge/OpenRouter-6467f2?style=flat" alt="OpenRouter">
  <img src="https://img.shields.io/badge/Tavily-222222?style=flat" alt="Tavily">
  <img src="https://img.shields.io/badge/pytest-0a9edc?style=flat&logo=pytest&logoColor=white" alt="pytest">
  <img src="https://img.shields.io/badge/Vercel-000000?style=flat&logo=vercel&logoColor=white" alt="Vercel">
</p>

<sub>UM National Deep Tech Challenge 2026 · Universiti Malaya · 36-hour hackathon, 15-16 May 2026 · Team DANG WANGI · Finalist</sub>

</div>

---

About 3.6 million Malaysian adults (15.6%) live with diabetes ([NHMS 2023 fact sheet](https://iku.moh.gov.my/images/nhms2023/fact-sheet-nhms-2023.pdf), [The Star](https://www.thestar.com.my/news/nation/2024/05/16/over-half-a-million-malaysians-live-with-non-communicable-diseases-according-to-survey)). Most of their meals happen between clinic visits, and many food apps do not know local dishes. GlucoLens looks at a photo of the plate, works out carbs, glycaemic load and sodium, checks them against that patient's targets and medicines, and shows the same record to their dietitian.

**Try it: [glucolens-phi.vercel.app](https://glucolens-phi.vercel.app)**. Choose **Continue as Rahman** (patient) or **Continue as Dr. Aisyah** (dietitian). A guided tour starts on first login; you can skip it and replay it from the **Tour** button.

| Role | Email | Password |
|---|---|---|
| Patient | `rahman@demo.com` | `demo123` |
| Dietitian | `aisyah@demo.com` | `demo123` |

> [!WARNING]
> These demo accounts are public and shared. **Do not enter real health information.** GlucoLens is a student project, not a medical device, and it has not been clinically validated.

<p align="center">
  <a href="https://glucolens-phi.vercel.app/glucolens.mp4"><img src="docs/readme/glucolens-loop.gif" width="640" alt="Play the 25-second GlucoLens video"></a><br>
  <sub>Click to watch the <a href="https://glucolens-phi.vercel.app/glucolens.mp4">25-second video</a> (with sound)</sub>
</p>

## Run it locally

You need Python 3.13, Node.js 18.17 or newer, a Firebase project (Auth, Firestore, Realtime Database), a key for an OpenAI-compatible provider (the demo uses [OpenRouter](https://openrouter.ai)) and a [Tavily](https://tavily.com) key. The tests need none of these.

Run the backend from the repository root, because the code imports the `backend` package.

```bash
git clone https://github.com/Azimlearning/GlucoLens.git && cd GlucoLens
python -m venv .venv
.venv/Scripts/python -m pip install -r backend/requirements.txt -c backend/constraints.txt   # macOS/Linux: .venv/bin/python
cp backend/.env.example backend/.env                                                         # fill in your keys
.venv/Scripts/python -m uvicorn backend.main:app --reload --port 8000
```

In a second terminal:

```bash
cd frontend
cp .env.local.example .env.local   # Firebase web config and API address
npm install
npm run dev
```

Open <http://localhost:3000>. To create the demo accounts and sample data, from the root:

```bash
.venv/Scripts/python scripts/seed_firestore.py   # first time only: accounts and profiles
.venv/Scripts/python scripts/seed_demo.py        # 14 days of recent sample records (safe to re-run)
```

## What it does

| | |
|---|---|
| **Meal photo scan** | Names the dishes, estimates portions, and shows carbs, glycaemic load, sodium and a risk score against your own targets. You check and edit the result; nothing is saved until you tap Save. |
| **Swaps** | Suggests changes for a meal that is over target, and flags medicine and allergen concerns. |
| **Glucose and trends** | Log readings, then see time in range, a glucose chart and meal risk over 7, 14 or 30 days. |
| **Claim check** | Type a health tip you heard. It searches sources, checks it against your medicines and gives a verdict with links and a disclaimer. |
| **Alerts** | Raised in the app when a saved meal or reading breaks a target. |
| **Care** | A weekly PDF brief and a short plan for the next visit. |
| **Dietitian view** | Caseload sorted by risk, an alert inbox, and a patient record with meals, alerts, claims and a drafted consultation agenda. |

## The agent crew

Nine LangGraph agents, counting the orchestrator, plus a scheduling agent. Each one has its own Malaysian food character, shown live while it works.

| | Agent | Character | What it does |
|---|---|---|---|
| <img src="docs/readme/agents/vision.svg" width="56" alt="Nasi lemak character"> | **Vision** | Nasi lemak | Names each dish and estimates its portion |
| <img src="docs/readme/agents/nutrition.svg" width="56" alt="Onde-onde character"> | **Nutrition** | Onde-onde | Matches dishes to the food table and totals carbs, GL, sodium and fibre |
| <img src="docs/readme/agents/clinical.svg" width="56" alt="Bubur character"> | **Clinical** | Bubur | Scores the meal against targets, medicines and allergens |
| <img src="docs/readme/agents/glucose.svg" width="56" alt="Teh tarik character"> | **Glucose** | Teh tarik | Links readings to meals and looks for spike patterns |
| <img src="docs/readme/agents/alert.svg" width="56" alt="Cili padi character"> | **Alert** | Cili padi | Raises in-app alerts for the patient and dietitian |
| <img src="docs/readme/agents/report.svg" width="56" alt="Roti canai character"> | **Report** | Roti canai | Builds the weekly PDF |
| <img src="docs/readme/agents/dashboard.svg" width="56" alt="Kuih lapis character"> | **Dashboard** | Kuih lapis | Packages the results for each role |
| <img src="docs/readme/agents/misinfo.svg" width="56" alt="Durian character"> | **Fact-check** | Durian | Weighs a health claim against sources and the patient's profile |
| <img src="docs/readme/agents/scheduling.svg" width="56" alt="Ketupat character"> | **Scheduling** | Ketupat | Drafts a consultation agenda from recent data |
| <img src="docs/readme/agents/orchestrator.svg" width="56" alt="Mangkuk tingkat character"> | **Orchestrator** | Mangkuk tingkat | Routes each event through the right agents and records what ran |

## Architecture

<p align="center">
  <img src="docs/readme/architecture.png" width="820" alt="Architecture: the Next.js app signs in with Firebase Auth and calls the FastAPI backend. Routers call the orchestrator, which runs the agents. The agents use the local ONNX food model, the nutrition table, OpenRouter, Tavily and Firebase.">
</p>

<details>
<summary>Diagram source (Mermaid)</summary>

```text
flowchart TB
    web["frontend/<br/>Next.js on Vercel"]
    auth["Firebase Auth"]
    routers["backend/routers/<br/>FastAPI on Vercel<br/>token check, rate limits"]
    orch["agents/orchestrator.py<br/>LangGraph pipelines,<br/>timeouts, trace"]
    agents["agents/<br/>vision, nutrition, clinical,<br/>glucose, alert, report,<br/>dashboard, misinfo, scheduling"]
    local["tools/<br/>ONNX food model,<br/>nutrition table"]
    llm["OpenRouter<br/>free models, then<br/>Gemini 2.5 Flash-Lite"]
    search["Tavily<br/>web search"]
    db[("Firestore +<br/>Realtime Database")]

    web -- "sign in" --> auth
    web -- "HTTPS + token" --> routers
    routers --> orch --> agents
    agents --> local
    agents --> llm
    agents --> search
    agents --> db
    routers -- "plain reads and writes" --> db
```

</details>

The browser reads all data through the API, and the signed-in user's ID always replaces any ID sent by the client. Each agent has a deadline: if a model is slow or down, it falls back to rules or the local model, and the response records what ran. More in [`docs/Agent_Framework.md`](docs/Agent_Framework.md).

## MyDietCam: what is and is not connected

The hackathon brief was to commercialise a Universiti Malaya IP. We chose **MyDietCam**, a food recognition technology from Prof Moy Foong Ming and colleagues at Universiti Malaya, and designed GlucoLens so that it could plug in.

**MyDietCam is not integrated.** `lookup_mydietcam_model()` in the vision agent is a stub that returns nothing. Today, food recognition is our own small ONNX model plus a multimodal LLM.

## Built in May, rebuilt in December

| At the hackathon, 15-16 May 2026 | Rebuilt and hosted, December 2026 |
|---|---|
| Patient and dietitian prototype with the multi-agent pipeline | Redesign of both apps and the agent crew |
| Food recognition by an LLM only | Local EfficientNet-B0 food model added next to the LLM |
| 30 dishes in the nutrition table | 43 dishes |
| No backend test files | 275 backend tests |
| Ran on a laptop | Hosted on Vercel, with rate limits |

Details: [`docs/Polish_Pass_2026-12.md`](docs/Polish_Pass_2026-12.md).

## Measured results

| What | Result |
|---|---|
| Food model, 175 held-out photos (22 classes) | 74.9% top-1, 90.9% top-3 ([`ml/results.md`](ml/results.md)) |
| Same model on photos from another source (240 photos, 5 dishes and "other") | 66.2% top-1, 93.3% top-3 |
| Fallback when the LLM is down (confidence 0.55 or more, validation set) | 93.6% of dish guesses correct, covering 47.5% of them |
| Model size and speed | 16.1 MB, about 11 ms per photo on a development machine CPU |
| Backend tests, offline | 275 passed (29 December 2026) |
| Live smoke test of the hosted app | 36 of 36 checks passed (27 December 2026) |

## Honest limits

- **The food model is small.** It covers 21 of the 43 dishes, was trained on 1,151 web photos, and names one dish per photo. Some dishes have only 2 or 3 test photos, and Char Kway Teow and Karipap scored 33%.
- **Portion size is an estimate.** Check it before saving.
- **Nutrition values are "MyFCD-style"**, not official MyFCD figures.
- **LLM answers can be wrong.** That includes claim verdicts and consultation agendas.
- **Not a medical device.** No clinical validation and no user study. The demo patients are sample records.
- **Free tiers.** Free models and Firebase quotas can slow or refuse requests. The hosted app limits each visitor, for example 12 meal scans and 5 claim checks per 10 minutes.
- **Not built.** Telegram and email alerts, the Malay and English toggle and MyDietCam are stubs. Firebase Storage is not enabled, so meal photos are not stored and PDFs are downloaded directly.

## Tests

| What | Command |
|---|---|
| Backend, offline, no keys needed | `.venv/Scripts/python -m pytest backend/tests -q` |
| Live check of the endpoints for both roles (calls the LLM and Tavily) | `.venv/Scripts/python scripts/smoke_test.py --base-url http://127.0.0.1:8000` |
| Frontend production build | `cd frontend && npm run build` |

## Deployment

The app and the API are two Vercel projects: [glucolens-phi.vercel.app](https://glucolens-phi.vercel.app) and `glucolens-api.vercel.app` (Singapore). Pushing to GitHub does not deploy. Steps are in [`docs/Deployment.md`](docs/Deployment.md).

## Repository layout

```text
backend/       FastAPI app: agents/, routers/, tools/ (includes the food model), tests/
frontend/      Next.js app (see frontend/DESIGN.md)
ml/            training code and results for the food model
scripts/       sample data, smoke test, deployment helpers
docs/          product, agent, model and deployment notes
docs/readme/   pictures for this README
```

Full tree: [`File_Structure.md`](File_Structure.md).

## Documentation

| Doc | What's in it |
|---|---|
| [`docs/GlucoLens_PRD_v2.md`](docs/GlucoLens_PRD_v2.md) | Product requirements written for the hackathon; parts are older than the code |
| [`docs/Agent_Framework.md`](docs/Agent_Framework.md) | How the agents and orchestrator fit together |
| [`docs/Food_Model.md`](docs/Food_Model.md) | Food model data, licences, training and results |
| [`docs/Deployment.md`](docs/Deployment.md) | Hosting and redeploying |
| [`docs/Polish_Pass_2026-12.md`](docs/Polish_Pass_2026-12.md) | What changed in December 2026 |
| [`frontend/DESIGN.md`](frontend/DESIGN.md) | Design system and the agent crew |
| [`Checklist.md`](Checklist.md) | The hackathon build checklist |

## Screens

<table>
  <tr>
    <td width="50%"><img src="docs/readme/signin.jpg" alt="Sign-in page with the agent crew and two demo profile buttons"><br><sub><b>Sign in.</b> One tap to try either role.</sub></td>
    <td width="50%"><img src="docs/readme/patient-home.jpg" alt="Patient home with latest glucose, time in range, recent meals and alerts"><br><sub><b>Patient home.</b> Latest reading, recent meals and alerts.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/readme/meal-scan.jpg" alt="Meal scan result for nasi lemak with fried chicken, marked high risk"><br><sub><b>Meal scan.</b> Checked against targets before saving. Photo: David, Wikimedia Commons, public domain.</sub></td>
    <td width="50%"><img src="docs/readme/trends.jpg" alt="Trends page with a glucose chart over 14 days"><br><sub><b>Trends.</b> Glucose readings against the safe range.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/readme/claim-check.jpg" alt="Claim check marking the idea that bitter gourd juice can replace metformin as harmful"><br><sub><b>Claim check.</b> A past check from the sample history.</sub></td>
    <td width="50%"><img src="docs/readme/care.jpg" alt="Care page with the weekly report and visit preparation"><br><sub><b>Care.</b> Weekly PDF and visit plan.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/readme/caseload.jpg" alt="Dietitian caseload with two patients sorted by risk"><br><sub><b>Caseload.</b> Patients sorted by weekly risk.</sub></td>
    <td width="50%"><img src="docs/readme/patient-record.jpg" alt="Patient record with clinical measures, targets and meal risk"><br><sub><b>Patient record.</b> Measures, medicines, targets and alerts.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/readme/consultation.jpg" alt="Drafted consultation agenda with key concerns and timed items"><br><sub><b>Consultation plan.</b> A draft agenda for the dietitian to review.</sub></td>
    <td width="50%" align="center"><img src="docs/readme/phone-home.jpg" width="190" alt="Patient home on a phone"> <img src="docs/readme/phone-scan.jpg" width="190" alt="Meal scan result on a phone"><br><sub><b>On a phone.</b> Home and meal scan.</sub></td>
  </tr>
</table>

## At the event

<table>
  <tr>
    <td width="50%"><img src="docs/readme/event-backdrop.jpg" alt="Four members of Team DANG WANGI in front of the UM Deep Tech Startup Accelerator Programme backdrop"><br><sub>Team DANG WANGI at the UM Deep Tech Startup Accelerator Programme backdrop.</sub></td>
    <td width="50%"><img src="docs/readme/event-um.jpg" alt="Four members of Team DANG WANGI on the steps beside the Universiti Malaya sign"><br><sub>Team DANG WANGI at Universiti Malaya.</sub></td>
  </tr>
</table>

<p align="center">
  <img src="docs/readme/certificate.jpg" width="380" alt="Certificate of Participation, National Deep Tech Challenge 2026, Universiti Malaya, presented to Fakhrul Azim of team DANG WANGI"><br>
  <sub>National Deep Tech Challenge 2026: workshop, 2D1N hackathon and Demo Day at Universiti Malaya, May 2026.</sub>
</p>

## Team: DANG WANGI

<table>
  <tr>
    <td align="center" width="20%"><img src="docs/readme/team/azim.jpg" width="140" alt="Fakhrul Azim"><br><b><a href="https://github.com/Azimlearning">Fakhrul Azim</a></b></td>
    <td align="center" width="20%"><img src="docs/readme/team/farah.jpg" width="140" alt="Nur Farah Ahmad Nazri"><br><b><a href="https://github.com/farahjayy">Nur Farah Ahmad Nazri</a></b></td>
    <td align="center" width="20%"><img src="docs/readme/team/aliasya.jpg" width="140" alt="Alia Syahira"><br><b><a href="https://github.com/aliasya">Alia Syahira</a></b></td>
    <td align="center" width="20%"><img src="docs/readme/team/rachel.jpg" width="140" alt="Rachel"><br><b><a href="https://github.com/rachelailing">Rachel</a></b></td>
    <td align="center" width="20%"><img src="docs/readme/team/hafiz.jpg" width="140" alt="Hafiz Azman"><br><b><a href="https://github.com/hafizmnazman">Hafiz Azman</a></b></td>
  </tr>
</table>

## Licence

No open-source licence has been chosen yet, so all rights are reserved by Team DANG WANGI. MyDietCam belongs to its owners at Universiti Malaya and is not included in this repository. Food model data sources and their licences are listed in [`docs/Food_Model.md`](docs/Food_Model.md).
