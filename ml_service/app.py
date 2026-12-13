from __future__ import annotations

from contextlib import asynccontextmanager
from typing import Any, Literal

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from .model_loader import LoadedEnsemble

ensemble_holder: LoadedEnsemble | None = None


class EnsembleInputPayload(BaseModel):
    age: int = Field(..., ge=18, le=110)
    gender: Literal["Male", "Female", "Other"]
    systolicBp: float = Field(..., ge=70, le=250)
    diastolicBp: float = Field(..., ge=40, le=160)
    cholesterol: float = Field(..., ge=90, le=500)
    bmi: float = Field(..., ge=12, le=60)
    smokingStatus: Literal["current", "former", "never"]
    physicalActivity: Literal["sedentary", "moderate", "active"]
    familyHistory: bool = False
    thyroidIssue: bool = False
    kidneyIssue: bool = False
    copd: bool = False
    chronicRespiratory: bool = False
    diabetes: bool = False
    hypertension: bool | None = None
    hdl: float | None = Field(None, ge=10, le=150)
    ldl: float | None = Field(None, ge=15, le=400)
    triglycerides: float | None = Field(None, ge=20, le=1000)
    glucose: float | None = Field(None, ge=40, le=600)
    heartRate: float = Field(76, ge=35, le=220)
    spo2: float = Field(97, ge=65, le=100)


class SimulationOverridesPayload(BaseModel):
    systolicBp: float = Field(..., ge=70, le=250)
    cholesterol: float = Field(..., ge=90, le=500)
    bmi: float = Field(..., ge=12, le=60)
    smokingStatus: Literal["current", "former", "never"]
    physicalActivity: Literal["sedentary", "moderate", "active"] = "moderate"


class SimulationRequestPayload(BaseModel):
    assessmentId: str
    baselineInput: EnsembleInputPayload
    baselinePrediction: dict[str, Any] = Field(default_factory=dict)
    overrides: SimulationOverridesPayload
    label: str = "Custom Intervention"
    description: str = "Physician what-if clinical target comparison"


@asynccontextmanager
async def lifespan(_app: FastAPI):
    global ensemble_holder
    ensemble_holder = LoadedEnsemble.load_from_env()
    yield


app = FastAPI(
    title="CardioTwin-H ML & SHAP Bridge",
    version="1.0.0",
    lifespan=lifespan,
)


def _get_ensemble() -> LoadedEnsemble:
    global ensemble_holder
    if ensemble_holder is None:
        ensemble_holder = LoadedEnsemble.load_from_env()
    return ensemble_holder


@app.get("/health")
def health():
    ens = _get_ensemble()
    return {
        "ok": True,
        "service": "cardiotwin-ml-bridge",
        "modelLoaded": ens.model_loaded,
        "modelPath": str(ens.model_path),
        "modelVersion": ens.model_version,
        "modelType": ens.model_type,
        "artifactHash": ens.artifact_hash,
        "schemaVersion": ens.schema_version,
        "modelName": ens.model_name,
        "modelStatus": ens.model_status,
        "validationMetrics": ens.validation_metrics,
        "expectedFeatures": ens.expected_columns or [],
        "error": ens.load_error,
    }


@app.post("/reload")
def reload_model():
    ens = _get_ensemble()
    ens.reload()
    return {
        "ok": ens.model_loaded,
        "modelVersion": ens.model_version,
        "modelType": ens.model_type,
        "artifactHash": ens.artifact_hash,
        "schemaVersion": ens.schema_version,
        "modelName": ens.model_name,
        "modelStatus": ens.model_status,
        "validationMetrics": ens.validation_metrics,
        "expectedFeatures": ens.expected_columns or [],
        "error": ens.load_error,
    }


@app.post("/predict")
def predict(payload: EnsembleInputPayload):
    ens = _get_ensemble()
    if not ens.model_loaded:
        raise HTTPException(
            status_code=503,
            detail=ens.load_error or "No valid model artifact is loaded.",
        )
    try:
        return ens.predict(payload.model_dump())
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Inference error: {exc}") from exc


@app.post("/simulate")
def simulate(payload: SimulationRequestPayload):
    ens = _get_ensemble()
    if not ens.model_loaded:
        raise HTTPException(
            status_code=503,
            detail=ens.load_error or "No valid model artifact is loaded.",
        )
    try:
        return ens.simulate(
            baseline_input=payload.baselineInput.model_dump(),
            baseline_prediction=payload.baselinePrediction,
            overrides=payload.overrides.model_dump(),
            assessment_id=payload.assessmentId,
            label=payload.label,
            description=payload.description,
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Simulation error: {exc}") from exc
