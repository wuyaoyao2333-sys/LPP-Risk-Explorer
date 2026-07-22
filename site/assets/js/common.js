(function () {
  "use strict";

  const header = `
    <header class="topbar">
      <nav class="navbar navbar-expand-lg">
        <div class="container-fluid shell">
          <a class="navbar-brand brand-lockup" href="./index.html">
            <span class="brand-mark">LPP</span>
            <span>
              <span class="brand-title">Risk Explorer</span>
              <span class="brand-subtitle">Inflammation-nutrition survival platform</span>
            </span>
          </a>
          <button class="navbar-toggler" type="button" data-bs-toggle="collapse" data-bs-target="#mainNav" aria-controls="mainNav" aria-expanded="false" aria-label="Toggle navigation">
            <span class="navbar-toggler-icon"></span>
          </button>
          <div class="collapse navbar-collapse" id="mainNav">
            <ul class="navbar-nav ms-auto align-items-lg-center gap-lg-1">
              <li class="nav-item"><a class="nav-link" data-page="single-patient.html" href="./single-patient.html">Single patient</a></li>
              <li class="nav-item"><a class="nav-link" data-page="batch-prediction.html" href="./batch-prediction.html">Batch prediction</a></li>
              <li class="nav-item"><a class="nav-link" data-page="cohort-explorer.html" href="./cohort-explorer.html">Cohort explorer</a></li>
              <li class="nav-item"><a class="nav-link" data-page="documentation.html" href="./documentation.html">Documentation</a></li>
            </ul>
          </div>
        </div>
      </nav>
    </header>`;

  const footer = `
    <footer class="site-footer">
      <div class="shell footer-grid">
        <p>${window.LPPModel.disclaimer}</p>
        <span class="model-pill" data-model-status>Loading model</span>
      </div>
    </footer>`;

  const headerMount = document.querySelector("[data-site-header]");
  const footerMount = document.querySelector("[data-site-footer]");
  if (headerMount) headerMount.outerHTML = header;
  if (footerMount) footerMount.outerHTML = footer;

  const page = window.location.pathname.split("/").pop() || "index.html";
  document.querySelectorAll("[data-page]").forEach((link) => {
    if (link.dataset.page === page) {
      link.classList.add("active");
      link.setAttribute("aria-current", "page");
    }
  });

  function setModelStatus(label, ready) {
    document.querySelectorAll("[data-model-status]").forEach((pill) => {
      pill.textContent = label;
      pill.classList.toggle("is-ready", ready);
    });
  }

  document.addEventListener("DOMContentLoaded", async () => {
    if (window.lucide) window.lucide.createIcons();
    try {
      const { model, reference } = await window.LPPModel.load();
      setModelStatus(`LPP model ${model.modelVersion} ready`, true);

      const cohortCount = document.querySelector("[data-reference-count]");
      const highRisk = document.querySelector("[data-high-risk-percent]");
      const cutoff = document.querySelector("[data-cutoff-value]");
      if (cohortCount) cohortCount.textContent = reference.stats.n.toLocaleString("en-US");
      if (highRisk) highRisk.textContent = `${reference.stats.highRiskPercent.toFixed(0)}%`;
      if (cutoff) cutoff.textContent = Number(model.cutoff.cutoff).toFixed(3);
    } catch (error) {
      setModelStatus("Model failed to load", false);
      document.dispatchEvent(new CustomEvent("lpp:model-error", { detail: error }));
    }
  });

  window.LPPCommon = { setModelStatus };
})();
