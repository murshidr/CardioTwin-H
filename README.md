<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# CardioTwin-H

CardioTwin-H is a research-prototype clinician workspace. It is not a medical
device and is not for diagnosis or treatment decisions. Its Priority Index is
an uncalibrated model ranking value, not a probability.

## Run locally

**Prerequisites:** Node.js 20+ and Python 3.11 for the ML service.

1. Install Node dependencies: `npm install`
2. Create and activate a Python environment, then install
   `ml_service/requirements.txt`.
3. Copy `.env.example` to `.env`. Set a strong `JWT_SECRET` and a
   `DEMO_USER_PASSCODE` of at least 12 characters before starting the server.
4. Start the app: `npm run dev`. The Node server attempts to start the local
   FastAPI model service. If the service or model is unavailable, scoring and
   simulation return HTTP 503; no heuristic result is substituted.

The bundled `cardiotwin_final_model.joblib` is a single
`GradientBoostingClassifier` pipeline. Metrics are shown only when
`models/validation_metrics.json` is supplied. The model's SHA-256 must match
the adjacent `.sha256` file; when replacing the artifact, update that checksum
or set `ML_ARTIFACT_SHA256`.

## Checks

- `npm run lint` — TypeScript type check.
- `npm run test:ml` — ML bridge and client API tests.
- `npm run test:db` — SQLite migration, demo-data, and PDF layout tests.
- `npm run test:python` — Python model-loader tests (requires the project
  virtual environment).
- `npm run build` — production frontend build.

## Clinical summary PDFs

Assessment PDFs use an embedded Source Sans 3 font and are watermarked **DRAFT**.
The bundled font files are distributed under the SIL Open Font License 1.1.
They are two pages by default; saved scenario overflow adds continuation pages.
The displayed 0-100 Priority Index is a model output, not an individual
probability. The report marks validation, training-size, input-provenance, and
clinician-finalization details as unavailable when the application has not
stored them. It is not a signed clinical record and must not be used for
diagnosis or treatment decisions.

## Deploy the complete application

The repository includes a Vercel frontend configuration and a Render Docker
blueprint for the Express API and FastAPI model service. The free Render
configuration uses ephemeral storage for SQLite; it is intended for demos only.

1. In Render, create a **Blueprint** from this repository and use `render.yaml`.
   Set `DEMO_USER_PASSCODE` to a unique value of at least 12 characters when
   prompted. Render generates `JWT_SECRET` automatically. The blueprint uses
   the Free web-service plan in the Singapore region.
2. Wait for `https://cardiotwin-h-api.onrender.com/health` to return `ok: true`.
   Sign in to the clinic and verify the Model status is available before trying
   an assessment.
3. In Vercel, import the same repository and choose **CardioTwin-H** (the
   repository root). Use the Vite settings already specified in `vercel.json`.
   Requests to `/api/*` are proxied to the Render service.

**Free-tier limitations:** Render spins down a free web service after 15 minutes
without traffic, so its first request after idle can take about a minute. SQLite
data on the local filesystem is lost on spin-down, restart, and redeploy. The
free service also has limited memory; if the Node and Python processes exceed
it, the service may restart or fail health checks. Use synthetic demo data only.
For persistent records and reliable availability, use a paid host with persistent
storage or migrate the database to a separately hosted persistent database.

This research prototype is not approved for real patient data or clinical use.
Do not enter real patient information until privacy, security, backup, and legal
reviews are complete.

## App routes

- `/` — Public CardioTwin-H research overview and project introduction.
- `/clinic` — Authenticated clinic workspace.

The partnership inquiry form is intentionally disabled until a team contact is
configured. Set `VITE_PARTNER_CONTACT_EMAIL` in the local environment to enable
it; the form opens a draft in the visitor's email app and does not store
submissions.

The simulation view interactively displays “Realistic Human Heart” by neshallads
from [Sketchfab](https://sketchfab.com/3d-models/realistic-human-heart-3f8072336ce94d18b3d0d055a1ece089)
under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). It is generic
anatomy, not patient-specific imaging, and is for visualization only.

Local SQLite data, environment files, Python environments, and AI Studio
working artifacts are intentionally excluded from version control.
