# CardioTwin-H `.joblib` Model Drop-In Guide

Place your trained Scikit-learn classifier or `Pipeline` `.joblib` artifact in this folder to connect live Python ML + SHAP inference to **CardioTwin-H by BFT**.

## 1. Place Your Model Artifact

Save your trained `.joblib` file as:

```text
models/cardiotwin_final_model.joblib
```

Keep the matching SHA-256 checksum in a sidecar named
`<artifact-path>.sha256`, or configure `ML_ARTIFACT_SHA256` in `.env`. The
service verifies the checksum before deserializing the artifact and refuses
inference if it is missing or mismatched.

*(If your file has a different name, set `ML_MODEL_PATH=models/your_filename.joblib` in `.env` and provide its matching checksum.)*

## 2. Install Python Dependencies (Local or Raspberry Pi)

```bash
python3 -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r ml_service/requirements.txt
```

## 3. Inspect Feature Columns & Test Inference

Verify that the loader recognizes the model family and matches the training
feature names:

```bash
python -m ml_service.inspect_model
```

If your training DataFrame used custom column names or string categories (for example inside a `ColumnTransformer`), copy `models/feature_config.example.json` to `models/feature_config.json` and update `columnAliases` or `categoricalMode`.

## Validation metrics

The app does not infer validation performance from the model artifact. To display measured metrics, place a JSON report at `models/validation_metrics.json` with numeric values under a `metrics` object. Include metrics produced by your actual held-out evaluation, such as accuracy, ROC-AUC, precision, recall, or F1. No report is bundled, so the UI displays **not available** until one is supplied. Set `ML_VALIDATION_REPORT_PATH` to use a report at another path.

## 4. Start the FastAPI ML Bridge

```bash
uvicorn ml_service.app:app --host 0.0.0.0 --port 8001
```

## 5. Run the Express App Server

In a separate terminal (with `ML_SERVICE_URL=http://127.0.0.1:8001` in `.env` or default):

- Express forwards `POST /api/predict-risk` and `POST /api/simulate` to your FastAPI model service.
- If the FastAPI service is stopped or unreachable, these operations return HTTP 503; no heuristic prediction is substituted.
- The app's preloaded seed patients and scenarios are explicitly marked as demo data and are not clinical model output.
