(function () {
  "use strict";

  const DATA_ROOT = "./assets/data";
  const DISCLAIMER =
    "The LPP Risk Explorer is intended for research use and clinical decision support only. " +
    "It does not provide medical advice and should not replace clinician judgment. " +
    "Predicted survival probabilities are model-based estimates and should be interpreted " +
    "in the context of clinical evaluation.";

  let modelData = null;
  let referenceData = null;
  let loadingPromise = null;

  async function fetchJson(path) {
    const response = await fetch(path, { cache: "no-cache" });
    if (!response.ok) {
      throw new Error(`Unable to load ${path} (${response.status}).`);
    }
    return response.json();
  }

  async function load() {
    if (modelData && referenceData) return { model: modelData, reference: referenceData };
    if (!loadingPromise) {
      loadingPromise = Promise.all([
        fetchJson(`${DATA_ROOT}/model.json`),
        fetchJson(`${DATA_ROOT}/reference.json`),
      ]).then(([model, reference]) => {
        modelData = model;
        referenceData = reference;
        return { model, reference };
      });
    }
    return loadingPromise;
  }

  function parseNumber(value) {
    if (value === null || value === undefined) return null;
    if (typeof value === "string" && value.trim() === "") return null;
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : null;
  }

  function addRangeMessage(value, label, low, high, errors, warnings, missingError = true) {
    if (value === null) {
      if (missingError) errors.push(`${label} is required.`);
      return;
    }
    if (value < 0) {
      errors.push(`${label} cannot be negative.`);
    } else if (high > 0 && value > high * 100) {
      errors.push(`${label} is too far outside the supported range.`);
    } else if (value < low || value > high) {
      warnings.push(`${label} is outside the usual range (${low}-${high}).`);
    }
  }

  function formatGeneral(value) {
    if (!Number.isFinite(value)) return "";
    return Number(value.toPrecision(12)).toString();
  }

  function convertPrealbumin(value, unit = "mg/L") {
    const errors = [];
    const warnings = [];
    const numeric = parseNumber(value);
    const cleanUnit = String(unit || "mg/L").trim();
    const factors = { "mg/L": 1, "g/L": 1000, "mg/dL": 10 };
    if (numeric === null) {
      errors.push("Prealbumin is required.");
      return { value: null, unit: cleanUnit, mg_L: null, errors, warnings };
    }
    if (!(cleanUnit in factors)) {
      errors.push("Prealbumin unit must be mg/L, g/L, or mg/dL.");
      return { value: numeric, unit: cleanUnit, mg_L: null, errors, warnings };
    }
    if (numeric < 0) errors.push("Prealbumin cannot be negative.");
    if (cleanUnit === "mg/L" && numeric > 0 && numeric < 1) {
      warnings.push("This prealbumin value is unusually low for mg/L and may be entered in g/L.");
    }
    if (cleanUnit === "g/L") {
      warnings.push(`${formatGeneral(numeric)} g/L is equivalent to ${formatGeneral(numeric * 1000)} mg/L.`);
    }
    if (cleanUnit === "mg/dL") {
      warnings.push(`${formatGeneral(numeric)} mg/dL is equivalent to ${formatGeneral(numeric * 10)} mg/L.`);
    }
    const mgL = numeric * factors[cleanUnit];
    if (!Number.isFinite(mgL) || mgL > 60000) {
      errors.push("Converted prealbumin is too far outside the supported range.");
    } else if (mgL < 20 || mgL > 600) {
      warnings.push("Converted prealbumin is outside the usual 20-600 mg/L range.");
    }
    return {
      value: numeric,
      unit: cleanUnit,
      mg_L: mgL,
      errors,
      warnings,
      conversion_record: `${formatGeneral(numeric)} ${cleanUnit} -> ${formatGeneral(mgL)} mg/L`,
    };
  }

  function calculateLcr(payload, errors, warnings) {
    const mode = payload.input_mode || "auto_lcr";
    if (mode === "direct_lcr") {
      const lcr = parseNumber(payload.LCR);
      addRangeMessage(lcr, "LCR", 0, 100, errors, warnings);
      return { input_mode: mode, LCR: lcr, CRP_adj: null, lymphocyte: null, CRP: null };
    }

    const lymphocyte = parseNumber(payload.lymphocyte);
    const crp = parseNumber(payload.CRP ?? payload.crp);
    addRangeMessage(lymphocyte, "Lymphocyte count", 0.1, 20, errors, warnings);
    addRangeMessage(crp, "CRP", 0, 300, errors, warnings);
    if (crp === null || lymphocyte === null) {
      return { input_mode: mode, LCR: null, CRP_adj: null, lymphocyte, CRP: crp };
    }
    const adjusted = Math.max(crp, 0.1);
    if (crp === 0) warnings.push("CRP=0 was adjusted to CRP_adj=0.1 for LCR calculation.");
    const lcr = lymphocyte / adjusted;
    if (lcr > 100) warnings.push("Calculated LCR is outside the usual 0-100 range.");
    return { input_mode: mode, LCR: lcr, CRP_adj: adjusted, lymphocyte, CRP: crp };
  }

  function modelMatrix(lcr, pgsga, prealbuminMgL) {
    const base = [-lcr, pgsga, -prealbuminMgL];
    const statistics = modelData.imputer.statistics;
    const indicatorFeatures = modelData.imputer.indicatorFeatures;
    const missing = base.map((value) => !Number.isFinite(value));
    const imputed = base.map((value, index) => (missing[index] ? statistics[index] : value));
    indicatorFeatures.forEach((index) => imputed.push(missing[index] ? 1 : 0));

    const scaled = imputed.map(
      (value, index) => (value - modelData.scaler.mean[index]) / modelData.scaler.scale[index],
    );
    const continuous = scaled.slice(0, 3);
    const triad = continuous.reduce((sum, value) => sum + value, 0);
    const expanded = [
      triad,
      ...scaled,
      ...continuous.map((value) => value * value),
      continuous[0] * continuous[1],
      continuous[0] * continuous[2],
      continuous[1] * continuous[2],
    ];
    return expanded.map((value) => Math.fround(value));
  }

  function treeLeaf(tree, matrix) {
    let node = 0;
    while (tree.leafIndex[node] < 0) {
      const feature = tree.feature[node];
      node = matrix[feature] <= tree.threshold[node] ? tree.left[node] : tree.right[node];
    }
    return tree.leafIndex[node];
  }

  function predictForest(lcr, pgsga, prealbuminMgL, includeSurvival = true) {
    const matrix = modelMatrix(lcr, pgsga, prealbuminMgL);
    const timeCount = modelData.curveMonths.length;
    const survival = includeSurvival ? new Array(timeCount).fill(0) : null;
    let score = 0;

    modelData.trees.forEach((tree) => {
      const leaf = treeLeaf(tree, matrix);
      score += tree.score[leaf];
      if (includeSurvival) {
        const offset = leaf * timeCount;
        for (let index = 0; index < timeCount; index += 1) {
          survival[index] += tree.survival[offset + index];
        }
      }
    });

    const treeCount = modelData.trees.length;
    return {
      score: score / treeCount,
      survival: includeSurvival ? survival.map((value) => Math.max(0, Math.min(1, value / treeCount))) : null,
    };
  }

  function normalizeScore(rawScore) {
    const origin = Number(modelData.cutoff.normalization_origin || 0);
    const scale = Number(modelData.cutoff.normalization_scale || 1);
    if (!(scale > 0)) return 0;
    return Math.max(0, Math.min(1, (rawScore - origin) / scale));
  }

  function percentileFor(score, records) {
    const values = records.map((row) => Number(row.LPP_score)).filter(Number.isFinite);
    if (!values.length) return null;
    return (values.filter((value) => value <= score).length / values.length) * 100;
  }

  function contextPercentiles(score, payload) {
    const records = referenceData.records;
    const result = { overall: percentileFor(score, records) };
    const groups = [
      ["tumor_type", payload.tumor_type, "same_tumor_type"],
      ["stage_group", payload.stage_group, "same_stage"],
      ["bmi_group", payload.bmi_group, "same_bmi_group"],
    ];
    groups.forEach(([column, rawValue, key]) => {
      const value = String(rawValue || "").trim();
      result[key] = value ? percentileFor(score, records.filter((row) => row[column] === value)) : null;
    });
    return result;
  }

  function calculateContributions(lcr, pgsga, prealbuminMgL) {
    const medians = referenceData.medians;
    const actual = { LCR: lcr, "PG-SGA": pgsga, Prealbumin: prealbuminMgL };
    const baseline = predictForest(medians.LCR, medians["PG-SGA"], medians.Prealbumin, false).score;
    return ["LCR", "PG-SGA", "Prealbumin"]
      .map((name) => {
        const point = { ...medians, [name]: actual[name] };
        const changed = predictForest(point.LCR, point["PG-SGA"], point.Prealbumin, false).score;
        const delta = normalizeScore(changed) - normalizeScore(baseline);
        return {
          variable: name,
          value: actual[name],
          reference_median: medians[name],
          delta_score: delta,
          direction: delta > 0 ? "increases risk" : delta < 0 ? "decreases risk" : "neutral",
        };
      })
      .sort((left, right) => Math.abs(right.delta_score) - Math.abs(left.delta_score));
  }

  function generatedAt() {
    const now = new Date();
    const pad = (value) => String(value).padStart(2, "0");
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
  }

  async function predict(payload, options = {}) {
    await load();
    const errors = [];
    const warnings = [];
    const lcrInfo = calculateLcr(payload, errors, warnings);
    const pgsga = parseNumber(payload.PGSGA_patient ?? payload.pgsga);
    addRangeMessage(pgsga, "PG-SGA score", 0, 40, errors, warnings);
    const prealbumin = convertPrealbumin(payload.prealbumin, payload.prealbumin_unit || "mg/L");
    errors.push(...prealbumin.errors);
    warnings.push(...prealbumin.warnings);

    if (errors.length) {
      return {
        ok: false,
        errors,
        warnings: [...new Set(warnings)].sort(),
        inputs: { raw: payload },
        model_status: { available: true, label: "Browser model ready", detail: modelData.modelVersion },
      };
    }

    const lcr = Number(lcrInfo.LCR);
    const pgsgaValue = Number(pgsga);
    const prealbuminMgL = Number(prealbumin.mg_L);
    const prediction = predictForest(lcr, pgsgaValue, prealbuminMgL, true);
    const rawScore = prediction.score;
    const score = normalizeScore(rawScore);
    const cutoff = Number(modelData.cutoff.cutoff);
    const curve = [{ month: 0, survival: 1 }];
    const survival = {};
    modelData.curveMonths.forEach((month, index) => {
      const value = prediction.survival[index];
      curve.push({ month, survival: value });
      if ([12, 24, 36, 60].includes(month)) survival[String(month)] = value;
    });

    return {
      ok: true,
      patient_id: String(payload.patient_id || "").trim(),
      risk_group: score >= cutoff ? "High risk" : "Low risk",
      LPP_score: score,
      normalized_LPP: score,
      raw_LPP_score: rawScore,
      cutoff,
      survival,
      curve,
      reference_curves: referenceData.curves,
      percentiles: options.compact ? {} : contextPercentiles(score, payload),
      contributions: options.compact ? [] : calculateContributions(lcr, pgsgaValue, prealbuminMgL),
      warnings: [...new Set(warnings)].sort(),
      errors: [],
      inputs: {
        input_mode: lcrInfo.input_mode,
        lymphocyte: lcrInfo.lymphocyte,
        CRP: lcrInfo.CRP,
        CRP_adj: lcrInfo.CRP_adj,
        LCR: lcr,
        PGSGA_patient: pgsgaValue,
        prealbumin: prealbumin.value,
        prealbumin_unit: prealbumin.unit,
        prealbumin_mg_L: prealbuminMgL,
        prealbumin_conversion: prealbumin.conversion_record,
        tumor_type: String(payload.tumor_type || "").trim(),
        stage_group: String(payload.stage_group || "").trim(),
        bmi_group: String(payload.bmi_group || "").trim(),
      },
      model_status: { available: true, label: "Browser model ready", detail: modelData.modelVersion },
      generated_at: generatedAt(),
      disclaimer: DISCLAIMER,
    };
  }

  function formPayload(form) {
    return Object.fromEntries(new FormData(form).entries());
  }

  window.LPPModel = {
    load,
    predict,
    predictForest,
    normalizeScore,
    parseNumber,
    formPayload,
    get model() {
      return modelData;
    },
    get reference() {
      return referenceData;
    },
    disclaimer: DISCLAIMER,
  };
})();
