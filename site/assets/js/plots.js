(function () {
  "use strict";

  const lowColor = "#1f6feb";
  const highColor = "#c43d3d";
  const ink = "#17202a";
  const grid = "#d8dee7";
  const plotConfig = { displayModeBar: false, displaylogo: false, responsive: true };

  function percent(value, digits = 1) {
    if (value === null || value === undefined || Number.isNaN(Number(value))) return "NA";
    return `${(Number(value) * 100).toFixed(digits)}%`;
  }

  function score(value, digits = 3) {
    if (value === null || value === undefined || Number.isNaN(Number(value))) return "NA";
    return Number(value).toFixed(digits);
  }

  function plotLayout(title, height) {
    return {
      title: title ? { text: title, x: 0, xanchor: "left", font: { size: 14, color: ink } } : undefined,
      height,
      margin: { l: 62, r: 24, t: title ? 42 : 18, b: 52 },
      paper_bgcolor: "rgba(0,0,0,0)",
      plot_bgcolor: "#ffffff",
      font: { family: "Inter, system-ui, sans-serif", color: ink },
      xaxis: { zeroline: false, showgrid: true, gridcolor: grid, linecolor: grid, ticks: "outside", automargin: true },
      yaxis: { zeroline: false, showgrid: true, gridcolor: grid, linecolor: grid, ticks: "outside", automargin: true },
      legend: { orientation: "h", y: -0.18, x: 0 },
    };
  }

  function renderSurvivalCurve(result, elementId, staticPlot = false) {
    const element = document.getElementById(elementId);
    if (!element || !result?.ok || !window.Plotly) return;
    const patient = result.curve || [];
    const traces = [
      {
        x: patient.map((row) => row.month),
        y: patient.map((row) => row.survival),
        type: "scatter",
        mode: "lines+markers",
        name: "Patient-specific curve",
        line: { color: ink, width: 3 },
        marker: { color: ink, size: 6 },
        hovertemplate: "%{x} months<br>OS %{y:.1%}<extra></extra>",
      },
    ];
    const reference = result.reference_curves || {};
    [["Low-risk reference", lowColor], ["High-risk reference", highColor]].forEach(([name, color]) => {
      if (!reference[name]) return;
      traces.push({
        x: reference[name].map((row) => row.month),
        y: reference[name].map((row) => row.survival),
        type: "scatter",
        mode: "lines",
        name,
        line: { color, width: 2, dash: "dot" },
        hovertemplate: "%{x} months<br>OS %{y:.1%}<extra></extra>",
      });
    });
    const layout = plotLayout("", staticPlot ? 330 : 390);
    layout.xaxis.title = "Months after baseline";
    layout.yaxis.title = "Predicted overall survival";
    layout.yaxis.tickformat = ".0%";
    layout.yaxis.range = [0, 1.02];
    window.Plotly.newPlot(element, traces, layout, { ...plotConfig, staticPlot });
  }

  function renderContributionBars(result, elementId) {
    const element = document.getElementById(elementId);
    if (!element || !result?.ok || !window.Plotly) return;
    const rows = [...(result.contributions || [])].reverse();
    const layout = plotLayout("", 310);
    layout.margin.l = 138;
    layout.xaxis.title = "Change in normalized LPP score";
    layout.yaxis.title = "";
    layout.yaxis.automargin = true;
    window.Plotly.newPlot(
      element,
      [{
        x: rows.map((row) => row.delta_score),
        y: rows.map((row) => row.variable),
        type: "bar",
        orientation: "h",
        marker: { color: rows.map((row) => (row.delta_score >= 0 ? highColor : lowColor)) },
        hovertemplate: "%{y}<br>Delta normalized LPP score %{x:.3f}<extra></extra>",
      }],
      layout,
      plotConfig,
    );
  }

  function renderReferenceDistribution(result, elementId) {
    const element = document.getElementById(elementId);
    const records = window.LPPModel.reference?.records;
    if (!element || !records || !result?.ok || !window.Plotly) return;
    const values = records.map((row) => Number(row.LPP_score)).filter(Number.isFinite);
    const layout = plotLayout("", 300);
    layout.xaxis.title = "Normalized LPP score";
    layout.xaxis.range = [0, 1];
    layout.yaxis.title = "Patients";
    layout.shapes = [
      { type: "line", x0: result.LPP_score, x1: result.LPP_score, y0: 0, y1: 1, yref: "paper", line: { color: ink, width: 3 } },
      { type: "line", x0: result.cutoff, x1: result.cutoff, y0: 0, y1: 1, yref: "paper", line: { color: "#f5b642", width: 2, dash: "dash" } },
    ];
    window.Plotly.newPlot(
      element,
      [{
        x: values,
        type: "histogram",
        name: "Reference cohort",
        marker: { color: "#9fb6d6", line: { color: "#ffffff", width: 1 } },
        hovertemplate: "Normalized LPP score %{x:.3f}<br>n %{y}<extra></extra>",
      }],
      layout,
      plotConfig,
    );
  }

  function renderRiskRuler(root = document) {
    root.querySelectorAll(".risk-ruler").forEach((ruler) => {
      const patientScore = Number(ruler.dataset.score);
      const cutoffScore = Number(ruler.dataset.cutoff);
      const minimum = Number(ruler.dataset.min);
      const maximum = Number(ruler.dataset.max);
      const span = maximum - minimum;
      const position = (value, fallback) => {
        if (!Number.isFinite(value) || !Number.isFinite(span) || span <= 0) return fallback;
        return Math.max(0, Math.min(1, (value - minimum) / span));
      };
      const patientPosition = position(patientScore, 0);
      const cutoffPosition = position(cutoffScore, 0.5);
      const patient = ruler.querySelector(".patient-marker");
      const cutoff = ruler.querySelector(".cutoff-marker");
      if (patient) patient.style.left = `${patientPosition * 100}%`;
      if (cutoff) cutoff.style.left = `${cutoffPosition * 100}%`;
      ruler.style.setProperty("--cutoff-position", `${cutoffPosition * 100}%`);
    });
  }

  function setContextPercentiles(result) {
    document.querySelectorAll("[data-percentile]").forEach((node) => {
      const value = result.percentiles?.[node.dataset.percentile];
      node.textContent = value === null || value === undefined ? "Not selected" : `${Number(value).toFixed(0)}%`;
    });
  }

  function groupedBox(records, key, elementId) {
    const element = document.getElementById(elementId);
    if (!element || !window.Plotly) return;
    const groups = [...new Set(records.map((row) => row[key]).filter(Boolean))].sort();
    const traces = groups.map((group) => {
      const values = records.filter((row) => row[key] === group).map((row) => Number(row.LPP_score)).filter(Number.isFinite);
      return {
        y: values,
        x: values.map(() => group),
        type: "box",
        name: group,
        boxpoints: "all",
        pointpos: 0,
        jitter: 0.35,
        marker: { size: 4, color: "#546179", opacity: 0.55 },
        line: { color: key === "risk_group" && group === "High risk" ? highColor : lowColor },
        fillcolor: "rgba(255,255,255,0.4)",
        hovertemplate: `${group}<br>Normalized LPP score %{y:.3f}<extra></extra>`,
      };
    });
    const layout = plotLayout("", elementId === "tumorDistribution" ? 520 : 380);
    layout.margin.b = elementId === "tumorDistribution" ? 120 : 70;
    layout.xaxis.title = "";
    layout.xaxis.tickangle = elementId === "tumorDistribution" ? -28 : 0;
    layout.yaxis.title = "Normalized LPP score";
    layout.yaxis.range = [0, 1.02];
    layout.showlegend = false;
    layout.boxmode = "group";
    window.Plotly.newPlot(element, traces, layout, plotConfig);
  }

  async function renderCohortExplorer() {
    const ids = ["tumorDistribution", "stageDistribution", "bmiDistribution", "riskDistribution"];
    if (!ids.some((id) => document.getElementById(id))) return;
    const { reference } = await window.LPPModel.load();
    groupedBox(reference.records, "tumor_type", "tumorDistribution");
    groupedBox(reference.records, "stage_group", "stageDistribution");
    groupedBox(reference.records, "bmi_group", "bmiDistribution");
    groupedBox(reference.records, "risk_group", "riskDistribution");
    document.querySelectorAll("[data-chart-loading]").forEach((node) => node.remove());
  }

  function renderBatchPlots(records) {
    if (!records?.length || !window.Plotly) return;
    const groups = records.reduce((counts, row) => {
      const key = row.risk_group || "Invalid";
      counts[key] = (counts[key] || 0) + 1;
      return counts;
    }, {});
    const names = Object.keys(groups);
    const groupElement = document.getElementById("batchRiskGroups");
    if (groupElement) {
      const layout = plotLayout("", 310);
      layout.yaxis.title = "Rows";
      window.Plotly.newPlot(groupElement, [{
        x: names,
        y: names.map((name) => groups[name]),
        type: "bar",
        marker: { color: names.map((name) => (name === "High risk" ? highColor : name === "Low risk" ? lowColor : "#98a2b3")) },
      }], layout, plotConfig);
    }
    const histogram = document.getElementById("batchHistogram");
    if (histogram) {
      const layout = plotLayout("", 310);
      layout.xaxis.title = "Normalized LPP score";
      layout.xaxis.range = [0, 1];
      layout.yaxis.title = "Rows";
      window.Plotly.newPlot(histogram, [{
        x: records.map((row) => Number(row.normalized_LPP_score ?? row.LPP_score)).filter(Number.isFinite),
        type: "histogram",
        marker: { color: "#9fb6d6", line: { color: "#ffffff", width: 1 } },
      }], layout, plotConfig);
    }
  }

  window.LPPPlots = {
    percent,
    score,
    renderSurvivalCurve,
    renderContributionBars,
    renderReferenceDistribution,
    renderRiskRuler,
    setContextPercentiles,
    renderCohortExplorer,
    renderBatchPlots,
  };
})();
