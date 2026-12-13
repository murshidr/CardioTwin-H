from __future__ import annotations

import json
import hashlib
import math
import os
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
import shap
from sklearn.pipeline import Pipeline

from .feature_mapper import (
    DEFAULT_FEATURE_ORDER,
    build_factor_narrative,
    build_feature_dataframe,
    format_factor_display,
    load_feature_config,
    resolve_canonical_feature,
)


def _clamp(val: float, low: float, high: float) -> float:
    return min(high, max(low, val))


def _classify_risk(score: int) -> str:
    if score >= 60:
        return "High"
    if score >= 35:
        return "Medium"
    return "Low"


def _positive_proba(estimator: Any, X: Any, pos_idx: int = 1) -> float:
    if hasattr(estimator, "predict_proba"):
        probs = np.asarray(estimator.predict_proba(X))
        if probs.ndim == 2 and probs.shape[1] > pos_idx:
            return float(probs[0, pos_idx])
        return float(probs.ravel()[-1])
    if hasattr(estimator, "decision_function"):
        z = float(np.asarray(estimator.decision_function(X)).ravel()[0])
        return float(1.0 / (1.0 + np.exp(-z)))
    pred = float(np.asarray(estimator.predict(X)).ravel()[0])
    return _clamp(pred, 0.0, 1.0)


def _extract_shap_vector(explainer: Any, X_row: Any, pos_idx: int = 1) -> np.ndarray | None:
    vals = explainer.shap_values(X_row)
    # SHAP >= 0.44 may return list per class, 3D ndarray (n_samples, n_features, n_classes), or 2D ndarray
    if isinstance(vals, list):
        target = vals[pos_idx] if len(vals) > pos_idx else vals[-1]
        arr = np.asarray(target)
        return arr[0] if arr.ndim >= 2 else arr.ravel()
    arr = np.asarray(vals)
    if arr.ndim == 3:
        idx = pos_idx if arr.shape[2] > pos_idx else -1
        return arr[0, :, idx]
    if arr.ndim == 2:
        return arr[0]
    return arr.ravel()


def load_validation_metrics(models_dir: Path) -> dict[str, float] | None:
    report_path = Path(
        os.environ.get(
            "ML_VALIDATION_REPORT_PATH",
            str(models_dir / "validation_metrics.json"),
        )
    )
    if not report_path.is_absolute():
        report_path = Path(__file__).resolve().parent.parent / report_path
    if not report_path.exists():
        return None

    try:
        with report_path.open("r", encoding="utf-8") as report_file:
            report = json.load(report_file)
    except (OSError, json.JSONDecodeError) as exc:
        raise ValueError(f"Unable to read validation report at {report_path}: {exc}") from exc

    metrics = report.get("metrics") if isinstance(report, dict) else None
    if not isinstance(metrics, dict):
        raise ValueError(
            f"Validation report at {report_path} must contain a numeric 'metrics' object."
        )

    parsed: dict[str, float] = {}
    for name, value in metrics.items():
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            raise ValueError(f"Validation metric '{name}' must be numeric.")
        metric = float(value)
        if not math.isfinite(metric):
            raise ValueError(f"Validation metric '{name}' must be finite.")
        parsed[str(name)] = metric
    return parsed or None


@dataclass
class LoadedEnsemble:
    model_path: Path
    models_dir: Path
    raw_model: Any = None
    preprocessor: Pipeline | None = None
    final_estimator: Any = None
    sub_estimators: dict[str, Any] = field(default_factory=dict)
    estimator_weights: dict[str, float] = field(default_factory=dict)
    explainers: dict[str, Any] = field(default_factory=dict)
    expected_columns: list[str] | None = None
    transformed_feature_names: list[str] | None = None
    feature_config: dict[str, Any] = field(default_factory=dict)
    validation_metrics: dict[str, float] | None = None
    model_loaded: bool = False
    model_version: str = "CardioTwin-.joblib (Not Loaded)"
    model_type: str | None = None
    pos_class_index: int = 1
    load_error: str | None = None
    artifact_hash: str | None = None
    schema_version: str = "ct-core-schema-v1"
    model_name: str = "CardioTwin-H Core"
    model_status: str = "research baseline"

    @classmethod
    def load_from_env(cls) -> "LoadedEnsemble":
        repo_root = Path(__file__).resolve().parent.parent
        models_dir = Path(os.environ.get("ML_MODELS_DIR", str(repo_root / "models")))
        env_path = os.environ.get("ML_MODEL_PATH", "").strip()
        if env_path:
            model_path = Path(env_path)
            if not model_path.is_absolute():
                model_path = repo_root / model_path
        else:
            candidates = [
                models_dir / "cardiotwin_final_model.joblib",
                repo_root / "cardiotwin_final_model.joblib",
                models_dir / "cardiotwin_ensemble.joblib",
                repo_root / "cardiotwin_ensemble.joblib",
            ]
            model_path = next((p for p in candidates if p.exists()), repo_root / "cardiotwin_final_model.joblib")

        instance = cls(
            model_path=model_path,
            models_dir=models_dir,
            feature_config=load_feature_config(models_dir),
            validation_metrics=load_validation_metrics(models_dir),
        )
        instance.reload()
        return instance

    def reload(self) -> None:
        self.feature_config = load_feature_config(self.models_dir)
        self.validation_metrics = load_validation_metrics(self.models_dir)
        self.sub_estimators.clear()
        self.estimator_weights.clear()
        self.explainers.clear()
        self.preprocessor = None
        self.final_estimator = None
        self.model_type = None
        self.load_error = None
        self.model_loaded = False

        if not self.model_path.exists():
            self.load_error = f"Model file not found at {self.model_path}"
            return

        try:
            artifact_hash = hashlib.sha256(self.model_path.read_bytes()).hexdigest()
            expected_hash = os.environ.get("ML_ARTIFACT_SHA256", "").strip().lower()
            if not expected_hash:
                hash_path = Path(f"{self.model_path}.sha256")
                if hash_path.exists():
                    hash_content = hash_path.read_text(encoding="utf-8").strip()
                    expected_hash = hash_content.split(maxsplit=1)[0].lower() if hash_content else ""
            if not re.fullmatch(r"[a-f0-9]{64}", expected_hash):
                raise ValueError(
                    "A valid expected SHA-256 is required via ML_ARTIFACT_SHA256 "
                    f"or {self.model_path}.sha256"
                )
            if expected_hash != artifact_hash:
                raise ValueError(
                    f"Artifact SHA-256 mismatch: expected {expected_hash}, got {artifact_hash}"
                )

            obj = joblib.load(self.model_path)
            self.raw_model = obj
            self.artifact_hash = artifact_hash

            if isinstance(obj, Pipeline):
                if len(obj.steps) > 1:
                    self.preprocessor = Pipeline(obj.steps[:-1])
                self.final_estimator = obj.steps[-1][1]
            else:
                self.final_estimator = obj
            self.model_type = type(self.final_estimator).__name__

            # Detect positive class index
            classes = getattr(obj, "classes_", getattr(self.final_estimator, "classes_", None))
            cfg_pos = self.feature_config.get("positiveClassIndex")
            if cfg_pos is not None:
                self.pos_class_index = int(cfg_pos)
            elif classes is not None and len(classes) >= 2:
                self.pos_class_index = 1 if 1 not in list(classes) else list(classes).index(1)
            else:
                self.pos_class_index = 1

            # Inspect expected raw input column names
            raw_cols = getattr(obj, "feature_names_in_", None)
            if raw_cols is None and self.preprocessor is not None:
                raw_cols = getattr(self.preprocessor, "feature_names_in_", None)
            if raw_cols is None:
                raw_cols = getattr(self.final_estimator, "feature_names_in_", None)

            if raw_cols is not None:
                self.expected_columns = [str(c) for c in list(raw_cols)]
            elif isinstance(self.feature_config.get("featureOrder"), list):
                self.expected_columns = [str(c) for c in self.feature_config["featureOrder"]]
            else:
                n_feat = getattr(obj, "n_features_in_", getattr(self.final_estimator, "n_features_in_", None))
                if n_feat and int(n_feat) <= len(DEFAULT_FEATURE_ORDER):
                    self.expected_columns = DEFAULT_FEATURE_ORDER[: int(n_feat)]
                else:
                    self.expected_columns = list(DEFAULT_FEATURE_ORDER)

            # Inspect transformed feature names if pipeline preprocesses columns
            if self.preprocessor is not None and hasattr(self.preprocessor, "get_feature_names_out"):
                try:
                    self.transformed_feature_names = [
                        str(c) for c in self.preprocessor.get_feature_names_out(self.expected_columns)
                    ]
                except Exception:
                    self.transformed_feature_names = list(self.expected_columns)
            else:
                self.transformed_feature_names = list(self.expected_columns)

            # Extract VotingClassifier sub-estimators & weights
            named = getattr(self.final_estimator, "named_estimators_", None)
            if named and isinstance(named, dict):
                raw_weights = getattr(self.final_estimator, "weights", None)
                keys = list(named.keys())
                total_w = float(sum(raw_weights)) if raw_weights else float(len(keys))
                for i, key in enumerate(keys):
                    est = named[key]
                    if est is None or est == "drop":
                        continue
                    slot = self._classify_estimator_slot(key, est)
                    self.sub_estimators[slot] = est
                    w = float(raw_weights[i]) / total_w if raw_weights and total_w > 0 else 1.0 / len(keys)
                    self.estimator_weights[slot] = w
            else:
                slot = self._classify_estimator_slot("model", self.final_estimator)
                self.sub_estimators[slot] = self.final_estimator
                self.estimator_weights[slot] = 1.0

            self._init_explainers()

            custom_ver = self.feature_config.get("modelVersion")
            self.schema_version = str(self.feature_config.get("schemaVersion", "ct-core-schema-v1"))
            self.model_name = str(self.feature_config.get("modelName", "CardioTwin-H Core"))
            self.model_status = str(self.feature_config.get("status", "research baseline"))
            est_type = type(self.final_estimator).__name__
            self.model_version = (
                str(custom_ver)
                if custom_ver
                else f"CardioTwin-.joblib ({est_type}: {self.model_path.name})"
            )
            self.model_loaded = True
        except Exception as exc:
            self.load_error = str(exc)
            self.model_loaded = False

    def _classify_estimator_slot(self, key: str, est: Any) -> str:
        cls_name = type(est).__name__.lower()
        k = key.lower()
        if "xgb" in cls_name or "xgb" in k or "gradientboost" in cls_name:
            return "xgb"
        if "forest" in cls_name or "rf" in k:
            return "rf"
        if "logistic" in cls_name or "lr" in k or "logreg" in k or "linear" in cls_name:
            return "logreg"
        return key

    def _transform_df(self, df: pd.DataFrame) -> Any:
        if self.preprocessor is not None:
            return self.preprocessor.transform(df)
        return df

    def _build_neutral_background(self) -> Any:
        neutral_payload = {
            "age": 48,
            "gender": "Male",
            "systolicBp": 122,
            "diastolicBp": 80,
            "cholesterol": 190,
            "bmi": 24.5,
            "smokingStatus": "never",
            "physicalActivity": "moderate",
            "familyHistory": False,
            "thyroidIssue": False,
            "kidneyIssue": False,
            "copd": False,
            "chronicRespiratory": False,
            "heartRate": 74,
            "spo2": 97,
        }
        df_bg = build_feature_dataframe(neutral_payload, self.expected_columns, self.feature_config)
        return self._transform_df(df_bg)

    def _init_explainers(self) -> None:
        bg_transformed = self._build_neutral_background()
        for slot, est in self.sub_estimators.items():
            cls_name = type(est).__name__.lower()
            try:
                if any(t in cls_name for t in ("forest", "xgb", "tree", "gradientboost", "extratrees")):
                    self.explainers[slot] = shap.TreeExplainer(est)
                elif "logistic" in cls_name or "linear" in cls_name:
                    self.explainers[slot] = shap.LinearExplainer(est, bg_transformed)
                else:
                    self.explainers[slot] = shap.Explainer(est.predict_proba, bg_transformed)
            except Exception:
                # Safe fallback to model-agnostic permutation/exact masker when needed
                try:
                    self.explainers[slot] = shap.Explainer(est.predict_proba, bg_transformed)
                except Exception:
                    pass

    def _predict_with_all_shap(self, payload: dict[str, Any]) -> tuple[dict[str, Any], dict[str, float]]:
        if not self.model_loaded or self.raw_model is None:
            raise RuntimeError(self.load_error or "ML model not loaded.")

        df = build_feature_dataframe(payload, self.expected_columns, self.feature_config)
        X_trans = self._transform_df(df)

        # Model probability from the one loaded estimator/pipeline
        model_prob = _positive_proba(self.raw_model, df, self.pos_class_index)
        risk_score = int(_clamp(round(model_prob * 100), 1, 99))

        # Weighted SHAP attribution across available explainers
        feat_names = self.transformed_feature_names or list(df.columns)
        agg_shap = np.zeros(len(feat_names), dtype=float)
        used_weight = 0.0

        for slot, explainer in self.explainers.items():
            vec = _extract_shap_vector(explainer, X_trans, self.pos_class_index)
            if vec is not None and len(vec) == len(feat_names):
                w = self.estimator_weights.get(slot, 1.0)
                agg_shap += vec * w
                used_weight += w

        if used_weight > 0 and abs(used_weight - 1.0) > 1e-6:
            agg_shap = agg_shap / used_weight

        # Aggregate transformed features back into canonical clinical features
        canonical_shap: dict[str, float] = {}
        for col_name, val in zip(feat_names, agg_shap):
            canon = resolve_canonical_feature(col_name, self.feature_config)
            canonical_shap[canon] = canonical_shap.get(canon, 0.0) + float(val)

        factors = []
        for canon, val in canonical_shap.items():
            rounded = round(val, 2)
            label, display_val = format_factor_display(canon, payload)
            factors.append(
                {
                    "feature": canon,
                    "label": label,
                    "displayValue": display_val,
                    "shapValue": rounded,
                    "direction": "increasing" if rounded >= 0 else "decreasing",
                    "narrative": build_factor_narrative(canon, label, rounded),
                }
            )

        factors.sort(key=lambda item: abs(item["shapValue"]), reverse=True)
        top_factors = factors[:5]
        max_abs = max([0.18] + [abs(f["shapValue"]) for f in top_factors])

        for item in top_factors:
            item["barPct"] = int(_clamp(round((abs(item["shapValue"]) / max_abs) * 85), 14, 94))

        top_increasing = [f for f in top_factors if f["shapValue"] > 0][:2]
        if len(top_increasing) >= 2:
            primary_narrative = (
                f"{top_increasing[0]['label']} ({top_increasing[0]['shapValue']:+.2f}) and "
                f"{top_increasing[1]['label']} ({top_increasing[1]['shapValue']:+.2f}) are the primary factors increasing risk."
            )
        elif len(top_increasing) == 1:
            primary_narrative = (
                f"{top_increasing[0]['label']} ({top_increasing[0]['shapValue']:+.2f}) "
                "is the primary factor elevating cardiovascular risk."
            )
        else:
            primary_narrative = (
                "All tracked clinical and physiological parameters are currently well controlled within protective bounds."
            )

        result = {
            "modelScore": risk_score,
            "riskCategory": _classify_risk(risk_score),
            "modelType": self.model_type or type(self.final_estimator).__name__,
            "modelVersion": self.model_version,
            "modelName": self.model_name,
            "modelStatus": self.model_status,
            "artifactHash": self.artifact_hash,
            "schemaVersion": self.schema_version,
            "timestamp": pd.Timestamp.now(tz="UTC").isoformat(),
            "validationMetrics": self.validation_metrics,
            "shapFactors": top_factors,
            "primaryNarrative": primary_narrative,
            "inferenceSource": "joblib-fastapi",
        }
        all_shap = {k: round(v, 2) for k, v in canonical_shap.items()}
        return result, all_shap

    def predict(self, payload: dict[str, Any]) -> dict[str, Any]:
        result, _ = self._predict_with_all_shap(payload)
        return result

    def simulate(
        self,
        baseline_input: dict[str, Any],
        baseline_prediction: dict[str, Any],
        overrides: dict[str, Any],
        assessment_id: str,
        label: str,
        description: str,
    ) -> dict[str, Any]:
        modified_input = {
            **baseline_input,
            "systolicBp": overrides["systolicBp"],
            "cholesterol": overrides["cholesterol"],
            "bmi": overrides["bmi"],
            "smokingStatus": overrides["smokingStatus"],
            "physicalActivity": overrides.get("physicalActivity", baseline_input.get("physicalActivity", "moderate")),
        }

        # Keep pinned LDL consistent with cholesterol changes during what-if intervention modeling
        if (
            overrides["cholesterol"] != baseline_input["cholesterol"]
            and baseline_input.get("ldl") is not None
        ):
            chol_delta = float(overrides["cholesterol"]) - float(baseline_input["cholesterol"])
            modified_input["ldl"] = max(35.0, round(float(baseline_input["ldl"]) + chol_delta * 0.85, 1))

        # Re-evaluate BP-derived hypertension status when BP changes if hypertension wasn't explicitly locked false
        if overrides["systolicBp"] != baseline_input["systolicBp"]:
            modified_input["hypertension"] = None

        # Always compute fresh SHAP baseline from the loaded .joblib if baseline factors came from another engine
        base_live, base_map = self._predict_with_all_shap(baseline_input)
        simulated, sim_map = self._predict_with_all_shap(modified_input)

        orig_score = int(baseline_prediction.get("modelScore", base_live["modelScore"]))
        orig_cat = str(baseline_prediction.get("riskCategory", base_live["riskCategory"]))
        delta = simulated["modelScore"] - orig_score

        shifts = []
        if overrides["systolicBp"] != baseline_input["systolicBp"]:
            b = base_map.get("systolic_bp", 0.0)
            a = sim_map.get("systolic_bp", 0.0)
            shifts.append(
                {
                    "feature": "systolic_bp",
                    "label": f"Systolic BP ({baseline_input['systolicBp']} -> {overrides['systolicBp']} mmHg)",
                    "beforeShap": b,
                    "afterShap": a,
                    "summary": (
                        "Reduces blood-pressure risk attribution in the loaded model."
                        if a < b
                        else "Increases blood-pressure risk attribution relative to baseline."
                    ),
                }
            )

        if overrides["smokingStatus"] != baseline_input["smokingStatus"]:
            b = base_map.get("smoking_status", 0.0)
            a = sim_map.get("smoking_status", 0.0)
            shifts.append(
                {
                    "feature": "smoking_status",
                    "label": (
                        "Smoking Cessation"
                        if overrides["smokingStatus"] == "never"
                        else f"Smoking ({baseline_input['smokingStatus']} -> {overrides['smokingStatus']})"
                    ),
                    "beforeShap": b,
                    "afterShap": a,
                    "summary": (
                        "Shifts tobacco risk attribution downward in the loaded model."
                        if a < b
                        else "Increases tobacco-related vascular attribution."
                    ),
                }
            )

        if overrides["cholesterol"] != baseline_input["cholesterol"]:
            b = base_map.get("cholesterol", 0.0)
            a = sim_map.get("cholesterol", 0.0)
            shifts.append(
                {
                    "feature": "cholesterol",
                    "label": f"Total Cholesterol ({baseline_input['cholesterol']} -> {overrides['cholesterol']} mg/dL)",
                    "beforeShap": b,
                    "afterShap": a,
                    "summary": "Updates lipid-attribution contribution in the loaded model.",
                }
            )

        if abs(float(overrides["bmi"]) - float(baseline_input["bmi"])) >= 0.2:
            b = base_map.get("bmi", 0.0)
            a = sim_map.get("bmi", 0.0)
            shifts.append(
                {
                    "feature": "bmi",
                    "label": f"Body Mass Index ({float(baseline_input['bmi']):.1f} -> {float(overrides['bmi']):.1f} kg/m²)",
                    "beforeShap": b,
                    "afterShap": a,
                    "summary": "Adjusts metabolic load and blood-pressure interaction attribution.",
                }
            )

        if not shifts:
            top_b = base_live["shapFactors"][0]["shapValue"] if base_live["shapFactors"] else 0.0
            top_a = simulated["shapFactors"][0]["shapValue"] if simulated["shapFactors"] else 0.0
            shifts.append(
                {
                    "feature": "baseline",
                    "label": "Current Clinical Targets Match Baseline",
                    "beforeShap": top_b,
                    "afterShap": top_a,
                    "summary": "Adjust sliders or smoking cessation toggle to model risk reduction.",
                }
            )

        return {
            "assessmentId": assessment_id,
            "label": label,
            "description": description,
            "originalScore": orig_score,
            "originalCategory": orig_cat,
            "simulatedScore": simulated["modelScore"],
            "simulatedCategory": simulated["riskCategory"],
            "delta": delta,
            "modifiedParams": overrides,
            "shapFactors": simulated["shapFactors"],
            "shapShifts": shifts,
            "modelType": simulated["modelType"],
            "modelVersion": simulated["modelVersion"],
            "validationMetrics": simulated["validationMetrics"],
            "inferenceSource": "joblib-fastapi",
        }
