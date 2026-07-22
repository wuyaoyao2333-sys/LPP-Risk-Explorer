(function () {
  "use strict";

  function escapeHtml(value) {
    const node = document.createElement("div");
    node.textContent = String(value ?? "");
    return node.innerHTML;
  }

  function number(value, digits = 3) {
    return Number.isFinite(Number(value)) ? Number(value).toFixed(digits) : "NA";
  }

  function render(result) {
    document.getElementById("reportGeneratedAt").textContent = result.generated_at || "";
    document.getElementById("reportScore").textContent = number(result.LPP_score);
    document.getElementById("reportRiskGroup").textContent = result.risk_group;
    document.getElementById("reportCutoff").textContent = number(result.cutoff);
    document.getElementById("reportPercentile").textContent = `${number(result.percentiles?.overall, 0)}%`;

    const inputRows = [
      ["LCR", number(result.inputs.LCR, 4)],
      ["PG-SGA", number(result.inputs.PGSGA_patient, 1)],
      ["Prealbumin", result.inputs.prealbumin_conversion],
      ["CRP adjustment", result.inputs.CRP_adj === null ? "Direct LCR input" : number(result.inputs.CRP_adj, 3)],
    ];
    document.getElementById("reportInputs").innerHTML = inputRows
      .map(([label, value]) => `<tr><th>${escapeHtml(label)}</th><td>${escapeHtml(value)}</td></tr>`)
      .join("");

    document.getElementById("reportSurvivalRows").innerHTML = [12, 24, 36, 60]
      .map((month) => `<tr><td>${month} months</td><td>${(Number(result.survival[String(month)]) * 100).toFixed(1)}%</td></tr>`)
      .join("");

    document.getElementById("reportContributions").innerHTML = result.contributions
      .map((row) => `
        <tr>
          <td>${escapeHtml(row.variable)}</td>
          <td>${number(row.value)}</td>
          <td>${number(row.reference_median)}</td>
          <td>${number(row.delta_score)} (${escapeHtml(row.direction)})</td>
        </tr>`)
      .join("");
    document.getElementById("reportFooter").textContent = result.disclaimer || window.LPPModel.disclaimer;
    window.LPPPlots.renderSurvivalCurve(result, "reportSurvivalCurve", true);
  }

  document.addEventListener("DOMContentLoaded", async () => {
    const raw = sessionStorage.getItem("lpp-report-result");
    const content = document.getElementById("reportContent");
    const missing = document.getElementById("reportMissing");
    if (!raw) {
      content.hidden = true;
      missing.hidden = false;
      return;
    }
    try {
      const result = JSON.parse(raw);
      if (!result.ok) throw new Error("Prediction result is invalid.");
      await window.LPPModel.load();
      render(result);
      content.hidden = false;
      missing.hidden = true;
    } catch (error) {
      content.hidden = true;
      missing.hidden = false;
      document.getElementById("reportMissingMessage").textContent = error.message;
    }
  });
})();
