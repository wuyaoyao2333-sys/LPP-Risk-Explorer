(function () {
  "use strict";

  const form = document.getElementById("singlePatientForm");
  const resultPanel = document.getElementById("resultPanel");
  const resultEmpty = document.getElementById("resultEmpty");
  const resultContent = document.getElementById("resultContent");
  const details = document.getElementById("resultDetails");
  const calculateButton = document.getElementById("calculateButton");
  let simulationBound = false;
  let simulationTimer = null;

  function currentMode() {
    return form.querySelector("input[name='input_mode']:checked")?.value || "auto_lcr";
  }

  function syncModePanels() {
    const mode = currentMode();
    form.querySelectorAll("[data-mode-panel]").forEach((panel) => {
      panel.hidden = panel.dataset.modePanel !== mode;
    });
  }

  function updateUnitAlert() {
    const alert = document.getElementById("unitAlert");
    const value = Number(form.elements.prealbumin.value);
    const unit = form.elements.prealbumin_unit.value;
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

  function fillSelect(name, values) {
    const select = form.elements[name];
    const selected = select.value;
    values.forEach((value) => {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = value;
      select.append(option);
    });
    select.value = selected;
  }

  function showEmpty(title, messages = []) {
    resultContent.hidden = true;
    details.hidden = true;
    resultEmpty.hidden = false;
    resultEmpty.innerHTML = `
      <i data-lucide="circle-alert"></i>
      <h2>${title}</h2>
      ${messages.map((message) => `<p class="text-danger">${escapeHtml(message)}</p>`).join("")}`;
    if (window.lucide) window.lucide.createIcons();
  }

  function showLoading() {
    resultContent.hidden = true;
    details.hidden = true;
    resultEmpty.hidden = false;
    resultEmpty.innerHTML = `
      <span class="loading-ring" aria-hidden="true"></span>
      <h2>Calculating risk</h2>
      <p>The model is running in this browser.</p>`;
  }

  function escapeHtml(value) {
    const node = document.createElement("div");
    node.textContent = String(value);
    return node.innerHTML;
  }

  function setText(selector, value) {
    const node = document.querySelector(selector);
    if (node) node.textContent = value;
  }

  function renderWarnings(result) {
    const container = document.getElementById("resultWarnings");
    if (!result.warnings?.length) {
      container.hidden = true;
      container.innerHTML = "";
      return;
    }
    container.hidden = false;
    container.innerHTML = result.warnings.map((warning) => `<p>${escapeHtml(warning)}</p>`).join("");
  }

  function renderResult(result) {
    window.LPP_RESULT = result;
    resultEmpty.hidden = true;
    resultContent.hidden = false;
    details.hidden = false;

    const badge = document.getElementById("riskBadge");
    badge.textContent = result.risk_group;
    badge.classList.toggle("is-high", result.risk_group === "High risk");
    badge.classList.toggle("is-low", result.risk_group === "Low risk");
    setText("#resultCutoff", `Cutoff ${result.cutoff.toFixed(3)}`);
    setText("#standardizedScore", result.LPP_score.toFixed(3));
    setText("#rawScore", `Raw model score ${result.raw_LPP_score.toFixed(2)}`);

    const ruler = document.getElementById("riskRuler");
    ruler.dataset.score = result.LPP_score;
    ruler.dataset.cutoff = result.cutoff;
    window.LPPPlots.renderRiskRuler(resultPanel);

    [12, 24, 36, 60].forEach((month) => {
      setText(`[data-os-month='${month}']`, window.LPPPlots.percent(result.survival[String(month)]));
    });
    const percentile = Number(result.percentiles.overall || 0);
    setText("#overallPercentile", `${percentile.toFixed(0)}%`);
    setText(
      "#percentileSentence",
      `This patient's standardized LPP score is higher than ${percentile.toFixed(0)}% of patients in the reference cohort.`,
    );
    renderWarnings(result);
    window.LPPPlots.renderSurvivalCurve(result, "survivalCurve");
    window.LPPPlots.renderContributionBars(result, "contributionBars");
    window.LPPPlots.renderReferenceDistribution(result, "referenceDistribution");
    window.LPPPlots.setContextPercentiles(result);
    initSimulationDefaults();
    bindSimulationInputs();
    renderSimulationSummary(result, result);

    if (window.innerWidth < 980) resultPanel.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function calculate(event) {
    event.preventDefault();
    showLoading();
    calculateButton.disabled = true;
    try {
      const result = await window.LPPModel.predict(window.LPPModel.formPayload(form));
      if (result.ok) renderResult(result);
      else showEmpty("Check inputs", result.errors);
    } catch (error) {
      showEmpty("Model could not run", [error.message]);
    } finally {
      calculateButton.disabled = false;
    }
  }

  function setSimulationValue(name, value) {
    const range = document.querySelector(`[data-sim='${name}']`);
    const number = document.querySelector(`[data-sim-number='${name}']`);
    const clean = value === null || value === undefined || Number.isNaN(Number(value)) ? "" : Number(value);
    if (range && clean !== "") range.value = clean;
    if (number) number.value = clean;
  }

  function initSimulationDefaults() {
    const inputs = window.LPP_RESULT?.inputs || {};
    setSimulationValue("lymphocyte", inputs.lymphocyte);
    setSimulationValue("CRP", inputs.CRP);
    setSimulationValue("PGSGA_patient", inputs.PGSGA_patient);
    setSimulationValue("prealbumin", inputs.prealbumin ?? inputs.prealbumin_mg_L);
  }

  function simulationValue(name) {
    return document.querySelector(`[data-sim-number='${name}']`)?.value || "";
  }

  function simulationPayload() {
    const original = window.LPP_RESULT;
    const inputs = original.inputs;
    const payload = {
      patient_id: original.patient_id,
      input_mode: "auto_lcr",
      lymphocyte: simulationValue("lymphocyte"),
      CRP: simulationValue("CRP"),
      PGSGA_patient: simulationValue("PGSGA_patient"),
      prealbumin: simulationValue("prealbumin"),
      prealbumin_unit: inputs.prealbumin_unit,
      tumor_type: inputs.tumor_type,
      stage_group: inputs.stage_group,
      bmi_group: inputs.bmi_group,
    };
    if (!Number.isFinite(Number(payload.lymphocyte)) || !Number.isFinite(Number(payload.CRP))) {
      payload.input_mode = "direct_lcr";
      payload.LCR = inputs.LCR;
    }
    return payload;
  }

  function bindSimulationInputs() {
    if (simulationBound) return;
    simulationBound = true;
    document.querySelectorAll("[data-sim]").forEach((range) => {
      range.addEventListener("input", () => {
        const number = document.querySelector(`[data-sim-number='${range.dataset.sim}']`);
        if (number) number.value = range.value;
        runSimulation();
      });
    });
    document.querySelectorAll("[data-sim-number]").forEach((number) => {
      number.addEventListener("input", () => {
        const range = document.querySelector(`[data-sim='${number.dataset.simNumber}']`);
        if (range && number.value !== "") range.value = number.value;
        runSimulation();
      });
    });
  }

  function runSimulation() {
    clearTimeout(simulationTimer);
    simulationTimer = setTimeout(async () => {
      if (!window.LPP_RESULT?.ok) return;
      const status = document.getElementById("simulationStatus");
      status.textContent = "Updating";
      const result = await window.LPPModel.predict(simulationPayload(), { compact: true });
      if (result.ok) {
        renderSimulationSummary(window.LPP_RESULT, result);
        window.LPPPlots.renderSurvivalCurve({ ...result, reference_curves: window.LPP_RESULT.reference_curves }, "survivalCurve");
        status.textContent = "Updated";
      } else {
        status.textContent = "Check values";
      }
    }, 120);
  }

  function renderSimulationSummary(original, simulated) {
    document.getElementById("simulationSummary").innerHTML = `
      <div><span>Standardized LPP score</span><strong>${window.LPPPlots.score(original.LPP_score)} -> ${window.LPPPlots.score(simulated.LPP_score)}</strong></div>
      <div><span>Risk group</span><strong>${escapeHtml(original.risk_group)} -> ${escapeHtml(simulated.risk_group)}</strong></div>
      <div><span>24-month OS</span><strong>${window.LPPPlots.percent(original.survival["24"])} -> ${window.LPPPlots.percent(simulated.survival["24"])}</strong></div>`;
  }

  document.getElementById("openReportButton").addEventListener("click", () => {
    if (!window.LPP_RESULT?.ok) return;
    sessionStorage.setItem("lpp-report-result", JSON.stringify(window.LPP_RESULT));
    window.location.assign("./report.html");
  });

  form.addEventListener("submit", calculate);
  form.querySelectorAll("input[name='input_mode']").forEach((input) => input.addEventListener("change", syncModePanels));
  form.querySelectorAll("input[name='prealbumin'], select[name='prealbumin_unit']").forEach((input) => {
    input.addEventListener("input", updateUnitAlert);
    input.addEventListener("change", updateUnitAlert);
  });

  document.addEventListener("DOMContentLoaded", async () => {
    syncModePanels();
    updateUnitAlert();
    try {
      const { reference } = await window.LPPModel.load();
      fillSelect("tumor_type", reference.options.tumorTypes);
      fillSelect("stage_group", reference.options.stageGroups);
      fillSelect("bmi_group", reference.options.bmiGroups);
    } catch (error) {
      showEmpty("Model could not load", [error.message]);
      calculateButton.disabled = true;
    }
  });
})();
