from __future__ import annotations

import json
import os
import re
from pathlib import Path
from typing import Any

import pandas as pd


def _norm(name: str) -> str:
    return re.sub(r"[^a-z0-9]", "", name.lower())


# Canonical CardioTwin-H field metadata used for SHAP labels and narratives
CANONICAL_METADATA: dict[str, dict[str, str]] = {
    "age": {"feature": "age", "label": "Patient Age"},
    "gender": {"feature": "gender", "label": "Biological Sex"},
    "systolic_bp": {"feature": "systolic_bp", "label": "Systolic Blood Pressure"},
    "diastolic_bp": {"feature": "diastolic_bp", "label": "Diastolic Blood Pressure"},
    "cholesterol": {"feature": "cholesterol", "label": "Total Cholesterol"},
    "bmi": {"feature": "bmi", "label": "Body Mass Index"},
    "smoking_status": {"feature": "smoking_status", "label": "Smoking Status"},
    "physical_activity": {"feature": "physical_activity", "label": "Physical Activity"},
    "family_history": {"feature": "family_history", "label": "Family CAD History"},
    "thyroid_issue": {"feature": "thyroid_issue", "label": "Thyroid Disorder"},
    "kidney_issue": {"feature": "kidney_issue", "label": "Renal / Kidney Issue"},
    "copd": {"feature": "copd", "label": "COPD"},
    "chronic_respiratory": {"feature": "chronic_respiratory", "label": "Chronic Respiratory"},
    "heart_rate": {"feature": "heart_rate", "label": "Resting Heart Rate"},
    "spo2": {"feature": "spo2", "label": "Oxygen Saturation"},
    "diabetes": {"feature": "diabetes", "label": "Diabetes Mellitus"},
    "hypertension": {"feature": "hypertension", "label": "Hypertension"},
    "hdl": {"feature": "hdl", "label": "HDL Cholesterol"},
    "ldl": {"feature": "ldl", "label": "LDL Cholesterol"},
    "triglycerides": {"feature": "triglycerides", "label": "Triglycerides"},
    "glucose": {"feature": "glucose", "label": "Blood Glucose"},
    "tg_to_hdl_ratio": {"feature": "tg_to_hdl_ratio", "label": "TG / HDL Ratio"},
    "tc_to_hdl_ratio": {"feature": "tc_to_hdl_ratio", "label": "Total Chol / HDL Ratio"},
    "non_hdl_cholesterol": {"feature": "non_hdl_cholesterol", "label": "Non-HDL Cholesterol"},
    "pulse_pressure": {"feature": "pulse_pressure", "label": "Pulse Pressure"},
}

# Normalized alias lookup -> canonical CardioTwin-H feature key
ALIAS_TO_CANONICAL: dict[str, str] = {
    "age": "age",
    "patientage": "age",
    "ageyears": "age",
    "gender": "gender",
    "sex": "gender",
    "gendermale": "gender",
    "male": "gender",
    "ismale": "gender",
    "systolicbp": "systolic_bp",
    "sysbp": "systolic_bp",
    "sbp": "systolic_bp",
    "aphi": "systolic_bp",
    "trestbps": "systolic_bp",
    "restingbp": "systolic_bp",
    "diastolicbp": "diastolic_bp",
    "diabp": "diastolic_bp",
    "dbp": "diastolic_bp",
    "aplo": "diastolic_bp",
    "cholesterol": "cholesterol",
    "totchol": "cholesterol",
    "totalcholesterol": "cholesterol",
    "chol": "cholesterol",
    "bmi": "bmi",
    "bodymassindex": "bmi",
    "smokingstatus": "smoking_status",
    "smoking": "smoking_status",
    "smoker": "smoking_status",
    "currentsmoker": "smoking_status",
    "smoke": "smoking_status",
    "physicalactivity": "physical_activity",
    "activity": "physical_activity",
    "active": "physical_activity",
    "exercise": "physical_activity",
    "familyhistory": "family_history",
    "famhist": "family_history",
    "familycadhistory": "family_history",
    "thyroidissue": "thyroid_issue",
    "thyroid": "thyroid_issue",
    "kidneyissue": "kidney_issue",
    "kidney": "kidney_issue",
    "renalissue": "kidney_issue",
    "copd": "copd",
    "chronicrespiratory": "chronic_respiratory",
    "respiratory": "chronic_respiratory",
    "heartrate": "heart_rate",
    "hr": "heart_rate",
    "pulse": "heart_rate",
    "thalach": "heart_rate",
    "maxhr": "heart_rate",
    "restinghr": "heart_rate",
    "spo2": "spo2",
    "oxygensaturation": "spo2",
    "o2sat": "spo2",
    "diabetes": "diabetes",
    "diabetic": "diabetes",
    "diabetesmellitus": "diabetes",
    "hypertension": "hypertension",
    "htn": "hypertension",
    "prevalenthyp": "hypertension",
    "highbp": "hypertension",
    "hdl": "hdl",
    "hdlc": "hdl",
    "hdlcholesterol": "hdl",
    "ldl": "ldl",
    "ldlc": "ldl",
    "ldlcholesterol": "ldl",
    "triglycerides": "triglycerides",
    "tg": "triglycerides",
    "trigs": "triglycerides",
    "glucose": "glucose",
    "bloodglucose": "glucose",
    "fastingglucose": "glucose",
    "fbs": "glucose",
    "rbs": "glucose",
    "tgtohdlratio": "tg_to_hdl_ratio",
    "tghdlratio": "tg_to_hdl_ratio",
    "tghdl": "tg_to_hdl_ratio",
    "tctohdlratio": "tc_to_hdl_ratio",
    "tchdlratio": "tc_to_hdl_ratio",
    "tchdl": "tc_to_hdl_ratio",
    "cholhdlratio": "tc_to_hdl_ratio",
    "nonhdlcholesterol": "non_hdl_cholesterol",
    "nonhdl": "non_hdl_cholesterol",
    "nonhdlc": "non_hdl_cholesterol",
    "pulsepressure": "pulse_pressure",
    "pp": "pulse_pressure",
}

DEFAULT_FEATURE_ORDER = [
    "age",
    "gender",
    "systolic_bp",
    "diastolic_bp",
    "cholesterol",
    "bmi",
    "smoking_status",
    "physical_activity",
    "family_history",
    "thyroid_issue",
    "kidney_issue",
    "copd",
    "chronic_respiratory",
    "heart_rate",
    "spo2",
]


def load_feature_config(models_dir: Path) -> dict[str, Any]:
    config_path = Path(os.environ.get("ML_FEATURE_CONFIG_PATH", str(models_dir / "feature_config.json")))
    if config_path.exists():
        try:
            with config_path.open("r", encoding="utf-8") as f:
                data = json.load(f)
                if isinstance(data, dict):
                    return data
        except Exception:
            pass
    return {}


def _optional_float(value: Any, fallback: float) -> float:
    if value is None or value == "":
        return fallback
    try:
        num = float(value)
        return num if pd.notna(num) else fallback
    except (TypeError, ValueError):
        return fallback


def extract_canonical_values(payload: dict[str, Any], string_categories: bool = False) -> dict[str, Any]:
    gender_raw = str(payload.get("gender", "Male"))
    smoking_raw = str(payload.get("smokingStatus", "never")).lower()
    activity_raw = str(payload.get("physicalActivity", "moderate")).lower()

    if string_categories:
        gender_val: Any = gender_raw
        smoking_val: Any = smoking_raw
        activity_val: Any = activity_raw
    else:
        gender_val = 1 if gender_raw == "Male" else 0
        smoking_val = 2 if smoking_raw == "current" else (1 if smoking_raw == "former" else 0)
        activity_val = 2 if activity_raw == "active" else (1 if activity_raw == "moderate" else 0)

    sbp = float(payload["systolicBp"])
    dbp = float(payload["diastolicBp"])
    tot_chol = float(payload["cholesterol"])
    diabetes = 1 if payload.get("diabetes") else 0

    raw_htn = payload.get("hypertension")
    hypertension = (1 if raw_htn else 0) if raw_htn is not None else (1 if (sbp >= 140.0 or dbp >= 90.0) else 0)

    hdl = max(10.0, _optional_float(payload.get("hdl"), 40.0))
    triglycerides = max(20.0, _optional_float(payload.get("triglycerides"), 120.0))
    friedewald_ldl = max(35.0, round(tot_chol - hdl - (triglycerides / 5.0), 1))
    ldl = max(15.0, _optional_float(payload.get("ldl"), friedewald_ldl))
    glucose = max(40.0, _optional_float(payload.get("glucose"), 150.0 if diabetes else 102.0))

    tg_to_hdl_ratio = round(triglycerides / hdl, 4)
    tc_to_hdl_ratio = round(tot_chol / hdl, 4)
    non_hdl_cholesterol = round(max(0.0, tot_chol - hdl), 2)
    pulse_pressure = round(max(10.0, sbp - dbp), 2)

    return {
        "age": float(payload["age"]),
        "gender": gender_val,
        "systolic_bp": sbp,
        "diastolic_bp": dbp,
        "cholesterol": tot_chol,
        "bmi": float(payload["bmi"]),
        "smoking_status": smoking_val,
        "physical_activity": activity_val,
        "family_history": 1 if payload.get("familyHistory") else 0,
        "thyroid_issue": 1 if payload.get("thyroidIssue") else 0,
        "kidney_issue": 1 if payload.get("kidneyIssue") else 0,
        "copd": 1 if payload.get("copd") else 0,
        "chronic_respiratory": 1 if payload.get("chronicRespiratory") else 0,
        "heart_rate": float(payload.get("heartRate", 76)),
        "spo2": float(payload.get("spo2", 97)),
        "diabetes": diabetes,
        "hypertension": hypertension,
        "hdl": hdl,
        "ldl": ldl,
        "triglycerides": triglycerides,
        "glucose": glucose,
        "tg_to_hdl_ratio": tg_to_hdl_ratio,
        "tc_to_hdl_ratio": tc_to_hdl_ratio,
        "non_hdl_cholesterol": non_hdl_cholesterol,
        "pulse_pressure": pulse_pressure,
    }


def resolve_canonical_feature(col_name: str, config: dict[str, Any] | None = None) -> str:
    config = config or {}
    custom_aliases = config.get("columnAliases", {})
    if isinstance(custom_aliases, dict):
        if col_name in custom_aliases:
            return str(custom_aliases[col_name])
        norm_col = _norm(col_name)
        for k, v in custom_aliases.items():
            if _norm(str(k)) == norm_col:
                return str(v)

    norm_col = _norm(col_name)
    if norm_col in ALIAS_TO_CANONICAL:
        return ALIAS_TO_CANONICAL[norm_col]

    # Handle OneHotEncoder prefixes like cat__smoking_status_current or num__systolic_bp
    stripped = col_name.split("__")[-1]
    norm_stripped = _norm(stripped)
    for alias_norm, canon in ALIAS_TO_CANONICAL.items():
        if norm_stripped.startswith(alias_norm):
            return canon

    return stripped


def build_feature_dataframe(
    payload: dict[str, Any],
    expected_columns: list[str] | None,
    config: dict[str, Any] | None = None,
) -> pd.DataFrame:
    config = config or {}
    categorical_mode = str(config.get("categoricalMode", "numeric")).lower()
    use_strings = categorical_mode == "string"

    canonical_vals = extract_canonical_values(payload, string_categories=use_strings)
    columns = expected_columns if expected_columns else list(config.get("featureOrder", DEFAULT_FEATURE_ORDER))

    row: dict[str, Any] = {}
    default_values = config.get("defaultValues", {})
    for col in columns:
        if isinstance(default_values, dict) and col in default_values and col not in canonical_vals:
            row[col] = default_values[col]
            continue

        canon = resolve_canonical_feature(col, config)
        if canon in canonical_vals:
            # Handle binary one-hot style column names if present directly in model schema
            low = col.lower()
            if canon == "smoking_status" and ("current" in low or "former" in low or "never" in low):
                smoke = str(payload.get("smokingStatus", "never")).lower()
                if "current" in low:
                    row[col] = 1 if smoke == "current" else 0
                elif "former" in low:
                    row[col] = 1 if smoke == "former" else 0
                else:
                    row[col] = 1 if smoke == "never" else 0
            elif canon == "physical_activity" and ("sedentary" in low or "moderate" in low or "active" in low):
                act = str(payload.get("physicalActivity", "moderate")).lower()
                if "sedentary" in low:
                    row[col] = 1 if act == "sedentary" else 0
                elif "moderate" in low:
                    row[col] = 1 if act == "moderate" else 0
                else:
                    row[col] = 1 if act == "active" else 0
            elif canon == "gender" and ("female" in low):
                row[col] = 1 if str(payload.get("gender", "Male")) == "Female" else 0
            else:
                row[col] = canonical_vals[canon]
        else:
            row[col] = default_values.get(col, 0) if isinstance(default_values, dict) else 0

    return pd.DataFrame([row], columns=columns)


def format_factor_display(canonical: str, payload: dict[str, Any]) -> tuple[str, str]:
    resolved = extract_canonical_values(payload)
    sbp = int(round(float(resolved["systolic_bp"])))
    dbp = int(round(float(resolved["diastolic_bp"])))
    chol = int(round(float(resolved["cholesterol"])))
    bmi = float(resolved["bmi"])
    age = int(round(float(resolved["age"])))
    hr = int(round(float(resolved["heart_rate"])))
    spo2 = int(round(float(resolved["spo2"])))
    smoke = str(payload.get("smokingStatus", "never"))
    act = str(payload.get("physicalActivity", "moderate"))
    fam = bool(resolved["family_history"])
    diab = bool(resolved["diabetes"])
    htn = bool(resolved["hypertension"])
    hdl = float(resolved["hdl"])
    ldl = float(resolved["ldl"])
    tg = float(resolved["triglycerides"])
    glu = float(resolved["glucose"])
    tg_hdl = float(resolved["tg_to_hdl_ratio"])
    tc_hdl = float(resolved["tc_to_hdl_ratio"])
    non_hdl = float(resolved["non_hdl_cholesterol"])
    pp = float(resolved["pulse_pressure"])

    smoke_label = "Current Smoker" if smoke == "current" else ("Former Smoker" if smoke == "former" else "Non-Smoker")
    act_label = "Sedentary" if act == "sedentary" else ("Moderate" if act == "moderate" else "Active")

    mapping: dict[str, tuple[str, str]] = {
        "systolic_bp": (f"Systolic Blood Pressure ({sbp} mmHg)", f"{sbp} mmHg"),
        "diastolic_bp": (f"Diastolic Blood Pressure ({dbp} mmHg)", f"{dbp} mmHg"),
        "cholesterol": (f"Total Cholesterol ({chol} mg/dL)", f"{chol} mg/dL"),
        "bmi": (f"Body Mass Index ({bmi:.1f} kg/m²)", f"{bmi:.1f} kg/m²"),
        "smoking_status": (f"{smoke_label} Status", smoke_label),
        "physical_activity": (f"Physical Activity ({act_label})", act_label),
        "family_history": ("Positive Family CAD History" if fam else "No Family CAD History", "Positive" if fam else "Negative"),
        "age": (f"Patient Age ({age} yrs)", f"{age} yrs"),
        "heart_rate": (f"Resting Heart Rate ({hr} bpm)", f"{hr} bpm"),
        "spo2": (f"Oxygen Saturation ({spo2}% SpO₂)", f"{spo2}%"),
        "gender": (f"Biological Sex ({payload.get('gender', 'Male')})", str(payload.get("gender", "Male"))),
        "thyroid_issue": ("Thyroid Disorder", "Present" if payload.get("thyroidIssue") else "Absent"),
        "kidney_issue": ("Renal / Kidney Issue", "Present" if payload.get("kidneyIssue") else "Absent"),
        "copd": ("COPD", "Present" if payload.get("copd") else "Absent"),
        "chronic_respiratory": ("Chronic Respiratory Condition", "Present" if payload.get("chronicRespiratory") else "Absent"),
        "diabetes": ("Diabetes Mellitus" if diab else "No Diabetes", "Present" if diab else "Absent"),
        "hypertension": ("Hypertension" if htn else "Normotensive", "Present" if htn else "Absent"),
        "hdl": (f"HDL Cholesterol ({hdl:.0f} mg/dL)", f"{hdl:.0f} mg/dL"),
        "ldl": (f"LDL Cholesterol ({ldl:.0f} mg/dL)", f"{ldl:.0f} mg/dL"),
        "triglycerides": (f"Triglycerides ({tg:.0f} mg/dL)", f"{tg:.0f} mg/dL"),
        "glucose": (f"Blood Glucose ({glu:.0f} mg/dL)", f"{glu:.0f} mg/dL"),
        "tg_to_hdl_ratio": (f"TG / HDL Ratio ({tg_hdl:.2f})", f"{tg_hdl:.2f}"),
        "tc_to_hdl_ratio": (f"Total Chol / HDL Ratio ({tc_hdl:.2f})", f"{tc_hdl:.2f}"),
        "non_hdl_cholesterol": (f"Non-HDL Cholesterol ({non_hdl:.0f} mg/dL)", f"{non_hdl:.0f} mg/dL"),
        "pulse_pressure": (f"Pulse Pressure ({pp:.0f} mmHg)", f"{pp:.0f} mmHg"),
    }
    if canonical in mapping:
        return mapping[canonical]
    meta = CANONICAL_METADATA.get(canonical)
    title = meta["label"] if meta else canonical.replace("_", " ").title()
    return (title, str(payload.get(canonical, "Recorded")))


def build_factor_narrative(canonical: str, label: str, shap_val: float) -> str:
    direction = "increases" if shap_val >= 0 else "reduces"
    if canonical == "systolic_bp":
        return (
            f"{label} {direction} modeled cardiovascular risk ({shap_val:+.2f} log-odds contribution)."
        )
    if canonical in ("cholesterol", "non_hdl_cholesterol", "ldl", "tc_to_hdl_ratio"):
        return (
            f"{label} {direction} atherogenic lipid burden in the model ({shap_val:+.2f} SHAP)."
        )
    if canonical == "hdl":
        return (
            f"{label} provides protective reverse cholesterol transport ({shap_val:+.2f} SHAP)."
            if shap_val < 0
            else f"{label} reflects reduced HDL-mediated lipid protection ({shap_val:+.2f} SHAP)."
        )
    if canonical in ("triglycerides", "tg_to_hdl_ratio"):
        return (
            f"{label} {direction} triglyceride-driven cardiometabolic risk ({shap_val:+.2f} SHAP)."
        )
    if canonical in ("glucose", "diabetes"):
        return (
            f"{label} {direction} glycemic microvascular and coronary strain ({shap_val:+.2f} SHAP)."
        )
    if canonical in ("hypertension", "pulse_pressure"):
        return (
            f"{label} {direction} arterial stiffness and hemodynamic load ({shap_val:+.2f} SHAP)."
        )
    if canonical == "smoking_status":
        return (
            "Active tobacco exposure amplifies endothelial risk."
            if shap_val > 0.01
            else "Tobacco-free status provides measurable vascular protection."
        )
    if canonical == "bmi":
        return (
            f"{label} contributes upward metabolic strain ({shap_val:+.2f})."
            if shap_val >= 0
            else f"{label} supports lower baseline cardiac workload ({shap_val:+.2f})."
        )
    if canonical == "spo2":
        return (
            f"Oxygen saturation maintains protective tissue delivery ({shap_val:+.2f})."
            if shap_val <= 0
            else f"Lower SpO₂ signals impaired cardiopulmonary oxygen delivery ({shap_val:+.2f})."
        )
    return f"{label} {direction} the model risk prediction ({shap_val:+.2f} SHAP)."
