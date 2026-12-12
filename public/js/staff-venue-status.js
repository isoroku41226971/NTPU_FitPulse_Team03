// Toggle conditional panels inside each unified venue status card on /staff.
(function () {
  const forms = document.querySelectorAll('[data-venue-status-form]');
  for (const form of forms) {
    const closedPanel = form.querySelector('[data-mode-panel="closed"]');
    const reducedPanel = form.querySelector('[data-mode-panel="reduced"]');
    const limitInput = form.querySelector('input[name="temporary_capacity"]');

    function syncPanels() {
      const checked = form.querySelector('input[name="mode"]:checked');
      const mode = checked ? checked.value : 'open';
      if (closedPanel) closedPanel.hidden = mode !== 'closed';
      if (reducedPanel) reducedPanel.hidden = mode !== 'reduced';
      if (limitInput) limitInput.required = mode === 'reduced';
    }

    form.addEventListener('change', event => {
      if (event.target && event.target.name === 'mode') syncPanels();
    });
    syncPanels();
  }
})();
