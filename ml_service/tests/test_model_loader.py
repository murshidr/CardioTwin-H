from __future__ import annotations

import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from ml_service.model_loader import LoadedEnsemble, load_validation_metrics


class ValidationMetricsTests(unittest.TestCase):
    def test_missing_report_returns_unavailable(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            missing_path = Path(temp_dir) / "missing.json"
            with patch.dict(os.environ, {"ML_VALIDATION_REPORT_PATH": str(missing_path)}):
                self.assertIsNone(load_validation_metrics(Path(temp_dir)))

    def test_reads_numeric_metrics_from_report(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            report_path = Path(temp_dir) / "validation.json"
            report_path.write_text(
                json.dumps({"metrics": {"roc_auc": 0.64, "accuracy": 0.71}}),
                encoding="utf-8",
            )
            with patch.dict(os.environ, {"ML_VALIDATION_REPORT_PATH": str(report_path)}):
                self.assertEqual(
                    load_validation_metrics(Path(temp_dir)),
                    {"roc_auc": 0.64, "accuracy": 0.71},
                )

    def test_rejects_non_numeric_metrics(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            report_path = Path(temp_dir) / "validation.json"
            report_path.write_text(
                json.dumps({"metrics": {"roc_auc": "0.64"}}),
                encoding="utf-8",
            )
            with patch.dict(os.environ, {"ML_VALIDATION_REPORT_PATH": str(report_path)}):
                with self.assertRaisesRegex(ValueError, "must be numeric"):
                    load_validation_metrics(Path(temp_dir))


class PredictionContractTests(unittest.TestCase):
    def test_predict_returns_one_score_with_model_identity(self) -> None:
        model = LoadedEnsemble(
            model_path=Path("unused.joblib"),
            models_dir=Path("models"),
            model_type="GradientBoostingClassifier",
            model_version="test-model-v1",
            validation_metrics=None,
            model_loaded=True,
            raw_model=object(),
        )
        with patch.object(
            model,
            "_predict_with_all_shap",
            return_value=(
                {
                    "modelScore": 42,
                    "riskCategory": "Medium",
                    "modelType": model.model_type,
                    "modelVersion": model.model_version,
                    "validationMetrics": None,
                    "shapFactors": [],
                    "primaryNarrative": "Test narrative",
                    "inferenceSource": "joblib-fastapi",
                },
                {},
            ),
        ):
            result = model.predict({})

        self.assertEqual(result["modelScore"], 42)
        self.assertEqual(result["modelType"], "GradientBoostingClassifier")
        self.assertNotIn("rfScore", result)
        self.assertNotIn("xgbScore", result)
        self.assertNotIn("logregScore", result)


class ArtifactIntegrityTests(unittest.TestCase):
    def test_hash_mismatch_is_rejected_before_deserialization(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            artifact_path = Path(temp_dir) / "model.joblib"
            artifact_path.write_bytes(b"not a serialized model")
            Path(f"{artifact_path}.sha256").write_text("0" * 64, encoding="utf-8")
            model = LoadedEnsemble(model_path=artifact_path, models_dir=Path(temp_dir))

            with patch.dict(os.environ, {"ML_ARTIFACT_SHA256": ""}), patch(
                "ml_service.model_loader.joblib.load"
            ) as load_model:
                model.reload()

            self.assertFalse(model.model_loaded)
            self.assertIn("SHA-256 mismatch", model.load_error or "")
            load_model.assert_not_called()


if __name__ == "__main__":
    unittest.main()
