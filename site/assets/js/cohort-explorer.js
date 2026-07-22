document.addEventListener("DOMContentLoaded", () => {
  window.LPPPlots.renderCohortExplorer().catch((error) => {
    document.querySelectorAll("[data-chart-loading]").forEach((node) => {
      node.textContent = error.message;
      node.classList.add("is-error");
    });
  });
});
