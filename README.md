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
- `npm run test:db` — SQLite migration and demo-data tests.
- `npm run test:python` — Python model-loader tests (requires the project
  virtual environment).
- `npm run build` — production frontend build.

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
