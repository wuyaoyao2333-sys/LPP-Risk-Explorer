from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd


ROOT = Path(__file__).resolve().parents[1]
MODEL_PATH = ROOT / "models" / "final_LPP_model.joblib"
REFERENCE_PATH = ROOT / "data" / "reference_distribution.csv"
SURVIVAL_PATH = ROOT / "data" / "survival_probability_lookup.csv"
CUTOFF_PATH = ROOT / "config" / "cutoff.json"
METADATA_PATH = ROOT / "config" / "model_metadata.json"
OUTPUT_DIR = ROOT / "site" / "assets" / "data"

CURVE_MONTHS = list(range(3, 61, 3))
CURVE_DAYS = np.asarray([month * 30.4375 for month in CURVE_MONTHS], dtype=float)


def compact_json(path: Path, payload: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps(payload, ensure_ascii=True, separators=(",", ":"), allow_nan=False),
        encoding="utf-8",
    )


def finite_or_none(value: Any) -> Any:
    if pd.isna(value):
        return None
    if isinstance(value, (np.integer, int)):
        return int(value)
    if isinstance(value, (np.floating, float)):
        return float(value)
    return str(value)


def export_tree(estimator: Any) -> dict[str, Any]:
    tree = estimator.tree_
    is_leaf = tree.children_left < 0
    leaf_nodes = np.flatnonzero(is_leaf)
    leaf_index = np.full(tree.node_count, -1, dtype=np.int32)
    leaf_index[leaf_nodes] = np.arange(len(leaf_nodes), dtype=np.int32)

    time_indices = np.searchsorted(estimator.unique_times_, CURVE_DAYS, side="right") - 1
    scores = []
    survival = []
    for node in leaf_nodes:
        node_values = tree.value[node]
        scores.append(float(node_values[estimator.is_event_time_, 0].sum()))
        survival.extend(float(node_values[index, 1]) if index >= 0 else 1.0 for index in time_indices)

    return {
        "left": tree.children_left.astype(int).tolist(),
        "right": tree.children_right.astype(int).tolist(),
        "feature": tree.feature.astype(int).tolist(),
        "threshold": tree.threshold.astype(float).tolist(),
        "leafIndex": leaf_index.astype(int).tolist(),
        "score": scores,
        "survival": survival,
    }


def export_model() -> None:
    bundle = joblib.load(MODEL_PATH)
    model = bundle["model"]
    imputer = bundle["imputer"]
    scaler = bundle["scaler"]
    cutoff = json.loads(CUTOFF_PATH.read_text(encoding="utf-8"))
    metadata = json.loads(METADATA_PATH.read_text(encoding="utf-8"))

    model_payload = {
        "format": "lpp-rsf-browser-v1",
        "modelVersion": metadata.get("version"),
        "featureMode": bundle.get("feature_mode"),
        "baseFeatures": bundle.get("base_features"),
        "imputer": {
            "statistics": imputer.statistics_.astype(float).tolist(),
            "indicatorFeatures": imputer.indicator_.features_.astype(int).tolist(),
        },
        "scaler": {
            "mean": scaler.mean_.astype(float).tolist(),
            "scale": scaler.scale_.astype(float).tolist(),
        },
        "curveMonths": CURVE_MONTHS,
        "cutoff": cutoff,
        "metadata": metadata,
        "trees": [export_tree(estimator) for estimator in model.estimators_],
    }
    compact_json(OUTPUT_DIR / "model.json", model_payload)


def export_reference() -> None:
    frame = pd.read_csv(REFERENCE_PATH)
    cutoff = json.loads(CUTOFF_PATH.read_text(encoding="utf-8"))
    origin = float(cutoff["normalization_origin"])
    scale = float(cutoff["normalization_scale"])
    raw = pd.to_numeric(frame["raw_LPP_score"], errors="coerce")
    frame["LPP_score"] = ((raw - origin) / scale).clip(0, 1)
    frame["normalized_LPP"] = frame["LPP_score"]
    frame["risk_group"] = np.where(frame["LPP_score"] >= float(cutoff["cutoff"]), "High risk", "Low risk")

    columns = [
        "record_id",
        "cohort",
        "tumor_type",
        "stage_group",
        "bmi_group",
        "LCR",
        "PGSGA_patient",
        "prealbumin_mg_L",
        "LPP_score",
        "raw_LPP_score",
        "risk_group",
        "death",
        "os_days",
    ]
    records = [
        {column: finite_or_none(row[column]) for column in columns}
        for _, row in frame[columns].iterrows()
    ]

    survival = pd.read_csv(SURVIVAL_PATH)
    curves: dict[str, list[dict[str, float]]] = {}
    for curve_name, group in survival.groupby("curve", sort=False):
        curves[str(curve_name)] = [
            {"month": int(row.month), "survival": float(row.survival_probability)}
            for row in group.itertuples(index=False)
        ]

    medians = {
        "LCR": float(pd.to_numeric(frame["LCR"], errors="coerce").median()),
        "PG-SGA": float(pd.to_numeric(frame["PGSGA_patient"], errors="coerce").median()),
        "Prealbumin": float(pd.to_numeric(frame["prealbumin_mg_L"], errors="coerce").median()),
    }
    options = {
        "tumorTypes": sorted(frame["tumor_type"].dropna().astype(str).unique().tolist()),
        "stageGroups": ["I", "II", "III", "IV"],
        "bmiGroups": sorted(frame["bmi_group"].dropna().astype(str).unique().tolist()),
    }
    stats = {
        "n": int(len(frame)),
        "highRiskPercent": float((frame["risk_group"] == "High risk").mean() * 100),
    }
    compact_json(
        OUTPUT_DIR / "reference.json",
        {"records": records, "curves": curves, "medians": medians, "options": options, "stats": stats},
    )


if __name__ == "__main__":
    export_model()
    export_reference()
    print(f"Exported browser model and reference data to {OUTPUT_DIR}")
