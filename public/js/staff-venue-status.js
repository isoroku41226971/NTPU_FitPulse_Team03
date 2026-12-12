// Toggle conditional panels inside each unified venue status card on /staff.
(function () {
  const forms = document.querySelectorAll('[data-venue-status-form]');
  for (const form of forms) {
    const panels = form.querySelectorAll('[data-mode-panel]');

    function syncPanels() {
      const checked = form.querySelector('input[name="mode"]:checked');
      const mode = checked ? checked.value : 'open';
      for (const panel of panels) {
        const active = panel.dataset.modePanel === mode;
        panel.hidden = !active;
        for (const input of panel.querySelectorAll('[data-required-in-mode]')) input.required = active;
      }
    }

    form.addEventListener('change', event => {
      if (event.target && event.target.name === 'mode') syncPanels();
    });
    syncPanels();
  }
})();
