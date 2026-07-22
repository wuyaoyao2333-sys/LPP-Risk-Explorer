# LPP Risk Explorer

LPP Risk Explorer estimates overall survival risk in nutritionally at-risk solid tumor patients from LCR, PG-SGA, and prealbumin. Risk classification uses the article-standardized cutoff of `0.241`.

The production website is a browser-only application. The fitted Random Survival Forest is exported into compact tree data and evaluated directly in JavaScript, so no Python server, Docker container, database, or patient-data upload is required.

## Deploy to EdgeOne Pages

[![Deploy with EdgeOne Makers](https://cdnstatic.tencentcs.com/edgeone/pages/deploy.svg)](https://console.cloud.tencent.com/edgeone/makers/new?repository-url=https%3A%2F%2Fgithub.com%2Fwuyaoyao2333-sys%2FLPP-Risk-Explorer)

Import this repository into EdgeOne Pages and use:

```text
Production branch: main
Root directory: ./
Framework preset: Other
Build command: leave blank
Output directory: site
Environment variables: none
```

The repository-level `edgeone.json` also fixes the output directory to `site`.

## Static Site

The deployable site is under `site/` and includes:

- Single-patient prediction
- Article-standardized score and `0.241` risk grouping
- 12-, 24-, 36-, and 60-month survival estimates
- Patient and reference survival curves
- Reference percentiles and cohort plots
- What-if simulation
- Browser-local batch CSV prediction and download
- Printable individual report

Preview it locally with:

```bash
python -m http.server 4173 --directory site
```

Then open `http://127.0.0.1:4173/`.

## Model Export

The fitted Python model remains the source of truth:

```text
models/final_LPP_model.joblib
config/cutoff.json
data/reference_distribution.csv
data/survival_probability_lookup.csv
```

After replacing any source model or reference data, regenerate the browser artifacts:

```bash
python scripts/export_static_model.py
```

This writes:

```text
site/assets/data/model.json
site/assets/data/reference.json
```

## Model Parity Check

The parity test generates 300 deterministic cases and compares the JavaScript implementation with the fitted Python model for raw score, standardized score, risk group, full displayed curve, and survival probabilities.

```bash
set NODE_BINARY=C:\path\to\node.exe
python tests/verify_static_parity.py
```

## Legacy Flask App

The original Flask implementation is retained as the model-validation reference and can still be run locally:

```bash
pip install -r requirements.txt
python app.py
```

It listens on `http://127.0.0.1:5057` by default.

## Input Formats

Auto-calculated LCR:

```text
lymphocyte,CRP,PGSGA_patient,prealbumin,prealbumin_unit
```

Direct LCR:

```text
LCR,PGSGA_patient,prealbumin,prealbumin_unit
```

Optional context fields `tumor_type`, `stage_group`, and `bmi_group` affect percentile comparison only and do not enter model prediction.

Prealbumin units are converted to mg/L:

```text
mg/L  -> value
g/L   -> value * 1000
mg/dL -> value * 10
```
