from __future__ import annotations

import json
import os
import random
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from app import predict_from_payload  # noqa: E402


NODE_RUNNER = ROOT / "tests" / "static_model_parity.mjs"
SITE_ROOT = ROOT / "site"


def build_payloads(count: int = 300) -> list[dict[str, object]]:
    rng = random.Random(20260722)
    payloads: list[dict[str, object]] = [
        {
            "patient_id": "P001",
            "input_mode": "auto_lcr",
            "lymphocyte": 0.8,
            "CRP": 35,
            "PGSGA_patient": 12,
            "prealbumin": 150,
            "prealbumin_unit": "mg/L",
            "tumor_type": "gastric cancer",
            "stage_group": "IV",
            "bmi_group": "underweight",
        },
        {
            "input_mode": "direct_lcr",
            "LCR": 0.0359375,
            "PGSGA_patient": 7,
            "prealbumin": 12,
            "prealbumin_unit": "mg/dL",
        },
        {
            "input_mode": "auto_lcr",
            "lymphocyte": 1.2,
            "CRP": 0,
            "PGSGA_patient": 0,
            "prealbumin": 0.18,
            "prealbumin_unit": "g/L",
        },
    ]
    while len(payloads) < count:
        direct = rng.random() < 0.5
        unit = rng.choice(["mg/L", "g/L", "mg/dL"])
        prealbumin_mg_l = rng.uniform(20, 600)
        prealbumin = {
            "mg/L": prealbumin_mg_l,
            "g/L": prealbumin_mg_l / 1000,
            "mg/dL": prealbumin_mg_l / 10,
        }[unit]
        payload: dict[str, object] = {
            "input_mode": "direct_lcr" if direct else "auto_lcr",
            "PGSGA_patient": rng.uniform(0, 40),
            "prealbumin": prealbumin,
            "prealbumin_unit": unit,
        }
        if direct:
            payload["LCR"] = 10 ** rng.uniform(-3, 1.7)
        else:
            payload["lymphocyte"] = rng.uniform(0.1, 5)
            payload["CRP"] = rng.uniform(0, 150)
        payloads.append(payload)
    return payloads


def expected_fixture(payload: dict[str, object]) -> dict[str, object]:
    result = predict_from_payload(payload)
    assert result["ok"], result["errors"]
    return {
        "payload": payload,
        "expected": {
            "raw_LPP_score": result["raw_LPP_score"],
            "LPP_score": result["LPP_score"],
            "risk_group": result["risk_group"],
            "survival": result["survival"],
            "curve": result["curve"],
            "inputs": {
                "LCR": result["inputs"]["LCR"],
                "prealbumin_mg_L": result["inputs"]["prealbumin_mg_L"],
            },
        },
    }


def main() -> None:
    node = os.environ.get("NODE_BINARY") or shutil.which("node")
    if not node:
        raise RuntimeError("Set NODE_BINARY to a Node.js executable before running this check.")
    fixtures = [expected_fixture(payload) for payload in build_payloads()]
    with tempfile.NamedTemporaryFile("w", suffix=".json", encoding="utf-8", delete=False) as handle:
        json.dump(fixtures, handle, separators=(",", ":"))
        fixture_path = Path(handle.name)
    try:
        completed = subprocess.run(
            [node, str(NODE_RUNNER), str(SITE_ROOT), str(fixture_path)],
            cwd=ROOT,
            check=True,
            capture_output=True,
            text=True,
        )
        print(completed.stdout.strip())
    finally:
        fixture_path.unlink(missing_ok=True)


if __name__ == "__main__":
    main()
