(function () {
  function currentMode() {
    const checked = document.querySelector("input[name='input_mode']:checked");
    return checked ? checked.value : "auto_lcr";
  }

  function syncModePanels() {
    const mode = currentMode();
    document.querySelectorAll("[data-mode-panel]").forEach((panel) => {
      panel.hidden = panel.dataset.modePanel !== mode;
    });
  }

  function updateUnitAlert() {
    const alert = document.getElementById("unitAlert");
    const valueInput = document.querySelector("input[name='prealbumin']");
    const unitInput = document.querySelector("select[name='prealbumin_unit']");
    if (!alert || !valueInput || !unitInput) return;
    const value = Number(valueInput.value);
    const unit = unitInput.value;
    let message = "";
    if (Number.isFinite(value)) {
      if (unit === "mg/L" && value > 0 && value < 1) {
        message = "This value is unusually low for mg/L and may have been entered in g/L.";
      } else if (unit === "g/L") {
        message = `${value} g/L is equivalent to ${value * 1000} mg/L.`;
      } else if (unit === "mg/dL") {
        message = `${value} mg/dL is equivalent to ${value * 10} mg/L.`;
      }
    }
    alert.hidden = !message;
    alert.textContent = message;
  }

  async function fetchReferenceOnce() {
    if (window.LPP_REFERENCE) return window.LPP_REFERENCE;
    const response = await fetch("/api/reference");
    const payload = await response.json();
    window.LPP_REFERENCE = payload.records || [];
    return window.LPP_REFERENCE;
  }

  function collectSimulationPayload() {
    const original = window.LPP_RESULT || {};
    const inputs = original.inputs || {};
    const payload = {
      patient_id: original.patient_id || "",
      input_mode: "auto_lcr",
      lymphocyte: valueFor("lymphocyte"),
      CRP: valueFor("CRP"),
      PGSGA_patient: valueFor("PGSGA_patient"),
      prealbumin: valueFor("prealbumin"),
      prealbumin_unit: inputs.prealbumin_unit || "mg/L",
      tumor_type: inputs.tumor_type || "",
      stage_group: inputs.stage_group || "",
      bmi_group: inputs.bmi_group || "",
    };
    if (!Number.isFinite(Number(payload.lymphocyte)) || !Number.isFinite(Number(payload.CRP))) {
      payload.input_mode = "direct_lcr";
      payload.LCR = inputs.LCR;
    }
    return payload;
  }

  function valueFor(name) {
    const input = document.querySelector(`[data-sim-number='${name}']`);
    return input ? input.value : "";
  }

  function setSimulationValue(name, value) {
    const range = document.querySelector(`[data-sim='${name}']`);
    const number = document.querySelector(`[data-sim-number='${name}']`);
    const clean = value === null || value === undefined || Number.isNaN(Number(value)) ? "" : Number(value);
    if (range && clean !== "") range.value = clean;
    if (number) number.value = clean;
  }

  function initSimulationDefaults() {
    if (!window.LPP_RESULT || !window.LPP_RESULT.ok) return;
    const inputs = window.LPP_RESULT.inputs || {};
    setSimulationValue("lymphocyte", inputs.lymphocyte || "");
    setSimulationValue("CRP", inputs.CRP || "");
    setSimulationValue("PGSGA_patient", inputs.PGSGA_patient || 0);
    setSimulationValue("prealbumin", inputs.prealbumin || inputs.prealbumin_mg_L || 150);
  }

  function bindSimulationInputs() {
    document.querySelectorAll("[data-sim]").forEach((range) => {
      const name = range.dataset.sim;
      const number = document.querySelector(`[data-sim-number='${name}']`);
      range.addEventListener("input", () => {
        if (number) number.value = range.value;
        runSimulation();
      });
    });
    document.querySelectorAll("[data-sim-number]").forEach((number) => {
      const name = number.dataset.simNumber;
      const range = document.querySelector(`[data-sim='${name}']`);
      number.addEventListener("input", () => {
        if (range) range.value = number.value;
        runSimulation();
      });
    });
  }

  let simulationTimer = null;
  function runSimulation() {
    clearTimeout(simulationTimer);
    simulationTimer = setTimeout(async () => {
      if (!window.LPP_RESULT || !window.LPP_RESULT.ok) return;
      const status = document.getElementById("simulationStatus");
      if (status) status.textContent = "Updating";
      const response = await fetch("/api/predict", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(collectSimulationPayload()),
      });
      const result = await response.json();
      if (result.ok) {
        renderSimulationSummary(window.LPP_RESULT, result);
        const merged = { ...result, reference_curves: window.LPP_RESULT.reference_curves };
        window.LPPPlots.renderSurvivalCurve(merged, "survivalCurve");
        if (status) status.textContent = "Updated";
      } else if (status) {
        status.textContent = "Check values";
      }
    }, 180);
  }

  function renderSimulationSummary(original, simulated) {
    const el = document.getElementById("simulationSummary");
    if (!el) return;
    const os24Original = Number(original.survival["24"]);
    const os24Sim = Number(simulated.survival["24"]);
    el.innerHTML = `
      <div><span>Standardized LPP score</span><strong>${window.LPPPlots.score(original.LPP_score)} -> ${window.LPPPlots.score(simulated.LPP_score)}</strong></div>
      <div><span>Risk group</span><strong>${original.risk_group} -> ${simulated.risk_group}</strong></div>
      <div><span>24-month OS</span><strong>${window.LPPPlots.percent(os24Original)} -> ${window.LPPPlots.percent(os24Sim)}</strong></div>
    `;
  }

  async function initSingleResult() {
    if (!window.LPP_RESULT || !window.LPP_RESULT.ok) return;
    await fetchReferenceOnce();
    window.LPPPlots.renderSurvivalCurve(window.LPP_RESULT, "survivalCurve");
    window.LPPPlots.renderContributionBars(window.LPP_RESULT, "contributionBars");
    window.LPPPlots.renderReferenceDistribution(window.LPP_RESULT, "referenceDistribution");
    window.LPPPlots.setContextPercentiles(window.LPP_RESULT);
    initSimulationDefaults();
    bindSimulationInputs();
    renderSimulationSummary(window.LPP_RESULT, window.LPP_RESULT);
  }

  document.addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll("input[name='input_mode']").forEach((input) => {
      input.addEventListener("change", syncModePanels);
    });
    document.querySelectorAll("input[name='prealbumin'], select[name='prealbumin_unit']").forEach((input) => {
      input.addEventListener("input", updateUnitAlert);
      input.addEventListener("change", updateUnitAlert);
    });
    syncModePanels();
    updateUnitAlert();
    initSingleResult();
  });
})();
