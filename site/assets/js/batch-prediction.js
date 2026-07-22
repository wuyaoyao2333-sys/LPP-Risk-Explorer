(function () {
  "use strict";

  const form = document.getElementById("batchForm");
  const fileInput = document.getElementById("batchFile");
  const fileName = document.getElementById("selectedFileName");
  const runButton = document.getElementById("runBatchButton");
  const status = document.getElementById("batchStatus");
  const resultSection = document.getElementById("batchResults");
  const tableHead = document.querySelector("#batchTable thead");
  const tableBody = document.querySelector("#batchTable tbody");
  let allResults = [];

  const outputColumns = [
    "patient_id", "LCR", "prealbumin_mg_L", "LPP_score", "normalized_LPP",
    "raw_LPP_score", "risk_group", "OS_12m", "OS_24m", "OS_36m", "OS_60m",
    "warnings", "tumor_type", "stage_group", "bmi_group",
  ];

  function parseCsv(text) {
    const rows = [];
    let row = [];
    let cell = "";
    let quoted = false;
    for (let index = 0; index < text.length; index += 1) {
      const char = text[index];
      if (quoted) {
        if (char === '"' && text[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else if (char === '"') {
          quoted = false;
        } else {
          cell += char;
        }
      } else if (char === '"') {
        quoted = true;
      } else if (char === ",") {
        row.push(cell);
        cell = "";
      } else if (char === "\n") {
        row.push(cell.replace(/\r$/, ""));
        if (row.some((value) => value.trim() !== "")) rows.push(row);
        row = [];
        cell = "";
      } else {
        cell += char;
      }
    }
    row.push(cell.replace(/\r$/, ""));
    if (row.some((value) => value.trim() !== "")) rows.push(row);
    if (!rows.length) return [];
    const headers = rows.shift().map((value, index) => (index === 0 ? value.replace(/^\uFEFF/, "") : value).trim());
    return rows.map((values) => Object.fromEntries(headers.map((header, index) => [header, values[index] ?? ""])));
  }

  function firstPresent(row, names) {
    for (const name of names) {
      const value = row[name];
      if (value !== undefined && value !== null && String(value).trim() !== "") return value;
    }
    return null;
  }

  function rowPayload(row) {
    const lcr = firstPresent(row, ["LCR", "lcr"]);
    const lymphocyte = firstPresent(row, ["lymphocyte", "lymphocyte_count"]);
    const crp = firstPresent(row, ["CRP", "crp"]);
    return {
      patient_id: firstPresent(row, ["patient_id", "record_id", "id"]) || "",
      input_mode: lcr !== null && (lymphocyte === null || crp === null) ? "direct_lcr" : "auto_lcr",
      lymphocyte,
      CRP: crp,
      LCR: lcr,
      PGSGA_patient: firstPresent(row, ["PGSGA_patient", "PG_SGA", "pgsga"]),
      prealbumin: firstPresent(row, ["prealbumin", "prealbumin_mg_L"]),
      prealbumin_unit: firstPresent(row, ["prealbumin_unit", "unit"]) || "mg/L",
      tumor_type: firstPresent(row, ["tumor_type"]) || "",
      stage_group: firstPresent(row, ["stage_group", "stage", "TNM_stage"]) || "",
      bmi_group: firstPresent(row, ["bmi_group", "BMI_group"]) || "",
    };
  }

  function outputRow(result, payload, index) {
    return {
      patient_id: payload.patient_id || `row_${index + 1}`,
      LCR: result.inputs?.LCR ?? "",
      prealbumin_mg_L: result.inputs?.prealbumin_mg_L ?? "",
      LPP_score: result.LPP_score ?? "",
      normalized_LPP: result.normalized_LPP ?? "",
      raw_LPP_score: result.raw_LPP_score ?? "",
      risk_group: result.risk_group ?? "",
      OS_12m: result.survival?.["12"] ?? "",
      OS_24m: result.survival?.["24"] ?? "",
      OS_36m: result.survival?.["36"] ?? "",
      OS_60m: result.survival?.["60"] ?? "",
      warnings: [...(result.warnings || []), ...(result.errors || [])].join("; "),
      tumor_type: payload.tumor_type,
      stage_group: payload.stage_group,
      bmi_group: payload.bmi_group,
    };
  }

  function escapeHtml(value) {
    const node = document.createElement("div");
    node.textContent = String(value ?? "");
    return node.innerHTML;
  }

  function displayValue(key, value) {
    if (value === "" || value === null || value === undefined) return "";
    if (["LPP_score", "normalized_LPP"].includes(key)) return Number(value).toFixed(3);
    if (["raw_LPP_score", "LCR", "prealbumin_mg_L"].includes(key)) return Number(value).toFixed(2);
    if (key.startsWith("OS_")) return `${(Number(value) * 100).toFixed(1)}%`;
    return value;
  }

  function renderTable(records) {
    tableHead.innerHTML = `<tr>${outputColumns.map((key) => `<th>${escapeHtml(key)}</th>`).join("")}</tr>`;
    tableBody.innerHTML = records.slice(0, 100).map((row) =>
      `<tr>${outputColumns.map((key) => `<td>${escapeHtml(displayValue(key, row[key]))}</td>`).join("")}</tr>`,
    ).join("");
  }

  function renderSummary(records) {
    const valid = records.filter((row) => Number.isFinite(Number(row.LPP_score)) && row.LPP_score !== "");
    const scores = valid.map((row) => Number(row.LPP_score)).sort((left, right) => left - right);
    const midpoint = Math.floor(scores.length / 2);
    const median = !scores.length ? null : scores.length % 2 ? scores[midpoint] : (scores[midpoint - 1] + scores[midpoint]) / 2;
    document.getElementById("batchValidCount").textContent = valid.length;
    document.getElementById("batchTotalCount").textContent = records.length;
    document.getElementById("batchHighRiskCount").textContent = valid.filter((row) => row.risk_group === "High risk").length;
    document.getElementById("batchMedianScore").textContent = median === null ? "NA" : median.toFixed(3);
  }

  function csvCell(value) {
    const text = String(value ?? "");
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  }

  function downloadResults() {
    if (!allResults.length) return;
    const csv = [
      outputColumns.join(","),
      ...allResults.map((row) => outputColumns.map((key) => csvCell(row[key])).join(",")),
    ].join("\r\n");
    const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `lpp_batch_results_${new Date().toISOString().slice(0, 10).replace(/-/g, "")}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  async function runBatch(event) {
    event.preventDefault();
    const file = fileInput.files[0];
    if (!file) {
      status.textContent = "Select a CSV file first.";
      status.className = "batch-status is-error";
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      status.textContent = "The CSV file must be 8 MB or smaller.";
      status.className = "batch-status is-error";
      return;
    }

    runButton.disabled = true;
    resultSection.hidden = true;
    status.className = "batch-status";
    status.textContent = "Reading CSV";
    try {
      const records = parseCsv(await file.text());
      if (!records.length) throw new Error("The CSV file contains no patient rows.");
      if (records.length > 5000) throw new Error("The browser version accepts up to 5,000 rows per file.");
      await window.LPPModel.load();
      allResults = [];
      for (let index = 0; index < records.length; index += 1) {
        const payload = rowPayload(records[index]);
        const result = await window.LPPModel.predict(payload, { compact: true });
        allResults.push(outputRow(result, payload, index));
        if (index % 20 === 0 || index === records.length - 1) {
          status.textContent = `Scoring ${index + 1} of ${records.length}`;
          await new Promise((resolve) => requestAnimationFrame(resolve));
        }
      }
      renderSummary(allResults);
      renderTable(allResults);
      window.LPPPlots.renderBatchPlots(allResults);
      resultSection.hidden = false;
      status.textContent = `Completed ${records.length} rows`;
      status.className = "batch-status is-ready";
      resultSection.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (error) {
      status.textContent = error.message;
      status.className = "batch-status is-error";
    } finally {
      runButton.disabled = false;
    }
  }

  fileInput.addEventListener("change", () => {
    fileName.textContent = fileInput.files[0]?.name || "Select CSV file";
  });
  form.addEventListener("submit", runBatch);
  document.getElementById("downloadBatchButton").addEventListener("click", downloadResults);
})();
