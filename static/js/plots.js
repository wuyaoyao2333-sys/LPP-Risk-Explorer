(function () {
  const lowColor = "#1f6feb";
  const highColor = "#c43d3d";
  const ink = "#17202a";
  const muted = "#667085";
  const grid = "#d8dee7";

  function percent(value, digits = 1) {
    if (value === null || value === undefined || Number.isNaN(Number(value))) {
      return "NA";
    }
    return `${(Number(value) * 100).toFixed(digits)}%`;
  }

  function score(value, digits = 3) {
    if (value === null || value === undefined || Number.isNaN(Number(value))) {
      return "NA";
    }
    return Number(value).toFixed(digits);
  }

  function plotLayout(title, height) {
    return {
      title: title ? { text: title, x: 0, xanchor: "left", font: { size: 14, color: ink } } : undefined,
      height,
      margin: { l: 54, r: 24, t: title ? 42 : 18, b: 48 },
      paper_bgcolor: "rgba(0,0,0,0)",
      plot_bgcolor: "#ffffff",
      font: { family: "Inter, system-ui, sans-serif", color: ink },
      xaxis: {
        zeroline: false,
        showgrid: true,
        gridcolor: grid,
        linecolor: grid,
        ticks: "outside",
      },
      yaxis: {
        zeroline: false,
        showgrid: true,
        gridcolor: grid,
        linecolor: grid,
        ticks: "outside",
      },
      legend: {
        orientation: "h",
        y: -0.18,
        x: 0,
      },
    };
  }

  function renderSurvivalCurve(result, elementId, staticPlot = false) {
    const el = document.getElementById(elementId);
    if (!el || !result || !result.ok) return;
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
    if (reference["Low-risk reference"]) {
      traces.push({
        x: reference["Low-risk reference"].map((row) => row.month),
        y: reference["Low-risk reference"].map((row) => row.survival),
        type: "scatter",
        mode: "lines",
        name: "Low-risk reference",
        line: { color: lowColor, width: 2, dash: "dot" },
        hovertemplate: "%{x} months<br>OS %{y:.1%}<extra></extra>",
      });
    }
    if (reference["High-risk reference"]) {
      traces.push({
        x: reference["High-risk reference"].map((row) => row.month),
        y: reference["High-risk reference"].map((row) => row.survival),
        type: "scatter",
        mode: "lines",
        name: "High-risk reference",
        line: { color: highColor, width: 2, dash: "dot" },
        hovertemplate: "%{x} months<br>OS %{y:.1%}<extra></extra>",
      });
    }
    const layout = plotLayout("", staticPlot ? 330 : 390);
    layout.xaxis.title = "Months after baseline";
    layout.yaxis.title = "Predicted overall survival";
    layout.yaxis.tickformat = ".0%";
    layout.yaxis.range = [0, 1.02];
    window.Plotly.newPlot(el, traces, layout, { displayModeBar: false, staticPlot, responsive: true });
  }

  function renderContributionBars(result, elementId) {
    const el = document.getElementById(elementId);
    if (!el || !result || !result.ok) return;
    const rows = [...(result.contributions || [])].reverse();
    const traces = [
      {
        x: rows.map((row) => row.delta_score),
        y: rows.map((row) => row.variable),
        type: "bar",
        orientation: "h",
        marker: {
          color: rows.map((row) => (row.delta_score >= 0 ? highColor : lowColor)),
        },
        hovertemplate: "%{y}<br>Delta normalized LPP score %{x:.3f}<extra></extra>",
      },
    ];
    const layout = plotLayout("", 310);
    layout.margin.l = 126;
    layout.xaxis.title = "Change in normalized LPP score";
    layout.yaxis.title = "";
    layout.yaxis.automargin = true;
    window.Plotly.newPlot(el, traces, layout, { displayModeBar: false, responsive: true });
  }

  function renderReferenceDistribution(result, elementId) {
    const el = document.getElementById(elementId);
    if (!el || !window.LPP_REFERENCE || !result || !result.ok) return;
    const values = window.LPP_REFERENCE.map((row) => Number(row.LPP_score)).filter(Number.isFinite);
    const traces = [
      {
        x: values,
        type: "histogram",
        name: "Reference cohort",
        marker: { color: "#9fb6d6", line: { color: "#ffffff", width: 1 } },
        hovertemplate: "Normalized LPP score %{x:.3f}<br>n %{y}<extra></extra>",
      },
    ];
    const layout = plotLayout("", 300);
    layout.xaxis.title = "Normalized LPP score";
    layout.xaxis.range = [0, 1];
    layout.yaxis.title = "Patients";
    layout.shapes = [
      {
        type: "line",
        x0: result.LPP_score,
        x1: result.LPP_score,
        y0: 0,
        y1: 1,
        yref: "paper",
        line: { color: ink, width: 3 },
      },
      {
        type: "line",
        x0: result.cutoff,
        x1: result.cutoff,
        y0: 0,
        y1: 1,
        yref: "paper",
        line: { color: "#f5b642", width: 2, dash: "dash" },
      },
    ];
    window.Plotly.newPlot(el, traces, layout, { displayModeBar: false, responsive: true });
  }

  function renderRiskRuler() {
    document.querySelectorAll(".risk-ruler").forEach((ruler) => {
      const score = Number(ruler.dataset.score);
      const cutoffScore = Number(ruler.dataset.cutoff);
      const minimum = Number(ruler.dataset.min);
      const maximum = Number(ruler.dataset.max);
      const span = maximum - minimum;
      const normalize = (value, fallback) => {
        if (!Number.isFinite(value) || !Number.isFinite(span) || span <= 0) return fallback;
        return Math.max(0, Math.min(1, (value - minimum) / span));
      };
      const scorePosition = normalize(score, 0);
      const cutoffPosition = normalize(cutoffScore, 0.5);
      const patient = ruler.querySelector(".patient-marker");
      const cutoff = ruler.querySelector(".cutoff-marker");
      if (patient) patient.style.left = `${scorePosition * 100}%`;
      if (cutoff) cutoff.style.left = `${cutoffPosition * 100}%`;
      ruler.style.setProperty("--cutoff-position", `${cutoffPosition * 100}%`);
    });
  }

  function setContextPercentiles(result) {
    document.querySelectorAll("[data-percentile]").forEach((node) => {
      const key = node.dataset.percentile;
      const value = result.percentiles ? result.percentiles[key] : null;
      node.textContent = value === null || value === undefined ? "Not selected" : `${Number(value).toFixed(0)}%`;
    });
  }

  function groupedBox(records, key, elementId, title) {
    const el = document.getElementById(elementId);
    if (!el) return;
    const groups = [...new Set(records.map((row) => row[key]).filter(Boolean))].sort();
    const traces = groups.map((group) => {
      const subset = records.filter((row) => row[key] === group);
      return {
        y: subset.map((row) => Number(row.LPP_score)).filter(Number.isFinite),
        x: subset.map(() => group),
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
    const layout = plotLayout(title, elementId === "tumorDistribution" ? 520 : 380);
    layout.xaxis.title = "";
    layout.yaxis.title = "Normalized LPP score";
    layout.yaxis.range = [0, 1.02];
    layout.showlegend = false;
    layout.boxmode = "group";
    window.Plotly.newPlot(el, traces, layout, { displayModeBar: false, responsive: true });
  }

  async function renderCohortExplorer() {
    const anchors = ["tumorDistribution", "stageDistribution", "bmiDistribution", "riskDistribution"];
    if (!anchors.some((id) => document.getElementById(id))) return;
    const response = await fetch("/api/reference");
    const payload = await response.json();
    const records = payload.records || [];
    groupedBox(records, "tumor_type", "tumorDistribution", "");
    groupedBox(records, "stage_group", "stageDistribution", "");
    groupedBox(records, "bmi_group", "bmiDistribution", "");
    groupedBox(records, "risk_group", "riskDistribution", "");
  }

  function renderBatchPlots(records) {
    if (!records || !records.length) return;
    const groups = records.reduce((acc, row) => {
      const key = row.risk_group || "Invalid";
      acc[key] = (acc[key] || 0) + 1;
      return acc;
    }, {});
    const groupEl = document.getElementById("batchRiskGroups");
    if (groupEl) {
      const names = Object.keys(groups);
      const layout = plotLayout("", 310);
      layout.xaxis.title = "";
      layout.yaxis.title = "Rows";
      window.Plotly.newPlot(
        groupEl,
        [
          {
            x: names,
            y: names.map((name) => groups[name]),
            type: "bar",
            marker: { color: names.map((name) => (name === "High risk" ? highColor : lowColor)) },
          },
        ],
        layout,
        { displayModeBar: false, responsive: true },
      );
    }
    const histEl = document.getElementById("batchHistogram");
    if (histEl) {
      const layout = plotLayout("", 310);
      layout.xaxis.title = "Normalized LPP score";
      layout.xaxis.range = [0, 1];
      layout.yaxis.title = "Rows";
      window.Plotly.newPlot(
        histEl,
        [
          {
            x: records.map((row) => Number(row.normalized_LPP_score ?? row.LPP_score)).filter(Number.isFinite),
            type: "histogram",
            marker: { color: "#9fb6d6", line: { color: "#ffffff", width: 1 } },
          },
        ],
        layout,
        { displayModeBar: false, responsive: true },
      );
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

  document.addEventListener("DOMContentLoaded", () => {
    renderRiskRuler();
    renderCohortExplorer();
    if (window.LPP_BATCH) {
      renderBatchPlots(window.LPP_BATCH);
    }
  });
})();
