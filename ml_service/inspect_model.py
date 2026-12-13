"""Quick CLI inspector to verify your CardioTwin-H .joblib model & feature schema."""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

from .model_loader import LoadedEnsemble


def main() -> int:
    if len(sys.argv) > 1:
        os.environ["ML_MODEL_PATH"] = sys.argv[1]

    ens = LoadedEnsemble.load_from_env()
    print("=== CardioTwin-H .joblib Model Inspector ===")
    print(f"Model Path        : {ens.model_path}")
    print(f"Loaded            : {ens.model_loaded}")
    if not ens.model_loaded:
        print(f"Error             : {ens.load_error}")
        return 1

    print(f"Model Type        : {type(ens.raw_model).__name__}")
    print(f"Preprocessor      : {type(ens.preprocessor).__name__ if ens.preprocessor else 'None'}")
    print(f"Final Estimator   : {type(ens.final_estimator).__name__}")
    print(f"Sub-Estimators    : { {k: type(v).__name__ for k, v in ens.sub_estimators.items()} }")
    print(f"Ensemble Weights  : {ens.estimator_weights}")
    print(f"SHAP Explainers   : { {k: type(v).__name__ for k, v in ens.explainers.items()} }")
    print(f"Expected Features : {ens.expected_columns}")

    sample_input = {
        "age": 58,
        "gender": "Male",
        "systolicBp": 154,
        "diastolicBp": 94,
        "cholesterol": 248,
        "bmi": 29.4,
        "smokingStatus": "current",
        "physicalActivity": "sedentary",
        "familyHistory": True,
        "thyroidIssue": False,
        "kidneyIssue": False,
        "copd": False,
        "chronicRespiratory": False,
        "heartRate": 78,
        "spo2": 97,
    }
    pred = ens.predict(sample_input)
    print("\n=== Sample Inference Check ===")
    print(json.dumps(pred, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
