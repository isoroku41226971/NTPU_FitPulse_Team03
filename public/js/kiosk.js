// Switch check-in modes on /kiosk without dropping the selected venue and focus
// the active input immediately so USB HID card readers stay ready.
(function () {
  const root = document.querySelector('[data-kiosk-root]');
  if (!root) return;

  const tabs = [...root.querySelectorAll('[data-kiosk-mode-tab]')];
  const panels = [...root.querySelectorAll('[data-kiosk-panel]')];
  const venueLinks = [...root.querySelectorAll('[data-kiosk-venue]')];

  function focusPanelInput(mode) {
    const panel = panels.find(p => p.dataset.kioskPanel === mode);
    const input = panel?.querySelector('input:not([type="hidden"])');
    if (input) input.focus();
  }

  function setMode(mode) {
    for (const tab of tabs) {
      const active = tab.dataset.kioskModeTab === mode;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', String(active));
    }
    for (const panel of panels) {
      panel.hidden = panel.dataset.kioskPanel !== mode;
    }
    for (const link of venueLinks) {
      const venueId = link.dataset.kioskVenue;
      link.href = `/kiosk?venue_id=${encodeURIComponent(venueId)}&mode=${encodeURIComponent(mode)}`;
    }
    focusPanelInput(mode);
  }

  for (const tab of tabs) {
    tab.addEventListener('click', () => setMode(tab.dataset.kioskModeTab));
  }
})();
