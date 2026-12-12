// Switch check-in modes on /kiosk without dropping the selected venue and focus
// the active input immediately so USB HID card readers stay ready.
(function () {
  const root = document.querySelector('[data-kiosk-root]');
  if (!root) return;

  const zoneTabs = [...root.querySelectorAll('[data-kiosk-zone-tab]')];
  const panels = [...root.querySelectorAll('[data-kiosk-panel]')];
  const zones = [...root.querySelectorAll('[data-kiosk-zone]')];
  const targetButtons = [...root.querySelectorAll('[data-kiosk-target]')];
  const venueLinks = [...root.querySelectorAll('[data-kiosk-venue]')];

  function updateVenueLinks() {
    const activeZone = root.dataset.activeZone || 'checkin';
    const checkinMode = root.dataset.checkinMode || 'card';
    const checkoutMode = root.dataset.checkoutMode || 'card';
    for (const link of venueLinks) {
      const venueId = link.dataset.kioskVenue;
      link.href = `/kiosk?venue_id=${encodeURIComponent(venueId)}&zone=${encodeURIComponent(activeZone)}&checkin_mode=${encodeURIComponent(checkinMode)}&checkout_mode=${encodeURIComponent(checkoutMode)}`;
    }
  }

  function focusZoneInput(zone) {
    if (zone === 'bind') {
      const bindInput = document.getElementById('kiosk-bind-username');
      if (bindInput) bindInput.focus();
      return;
    }
    const mode = zone === 'checkout' ? (root.dataset.checkoutMode || 'card') : (root.dataset.checkinMode || 'card');
    const panel = panels.find(p => p.dataset.kioskPanel === `${zone}-${mode}`);
    const input = panel?.querySelector('input:not([type="hidden"])');
    if (input) input.focus();
  }

  function setActiveZone(zone, { focus = false } = {}) {
    root.dataset.activeZone = zone;
    for (const section of zones) {
      section.classList.toggle('is-active-zone', section.dataset.kioskZone === zone);
    }
    for (const btn of targetButtons) {
      const active = btn.dataset.kioskTarget === zone;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
    updateVenueLinks();
    if (focus) focusZoneInput(zone);
  }

  function setZoneMode(zone, mode, { focus = true } = {}) {
    if (zone === 'checkin') root.dataset.checkinMode = mode;
    else if (zone === 'checkout') root.dataset.checkoutMode = mode;

    for (const tab of zoneTabs) {
      if (tab.dataset.kioskZoneTab !== zone) continue;
      const active = tab.dataset.kioskMode === mode;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', String(active));
    }
    for (const panel of panels) {
      if (panel.dataset.kioskPanel === `${zone}-card`) panel.hidden = mode !== 'card';
      if (panel.dataset.kioskPanel === `${zone}-account`) panel.hidden = mode !== 'account';
    }
    setActiveZone(zone, { focus });
  }

  for (const tab of zoneTabs) {
    tab.addEventListener('click', () => {
      setZoneMode(tab.dataset.kioskZoneTab, tab.dataset.kioskMode, { focus: true });
    });
  }

  for (const btn of targetButtons) {
    btn.addEventListener('click', () => {
      const target = btn.dataset.kioskTarget;
      if (target === 'checkin' || target === 'checkout') {
        setZoneMode(target, 'card', { focus: true });
      } else {
        setActiveZone('bind', { focus: true });
      }
    });
  }

  for (const section of zones) {
    section.addEventListener('focusin', () => {
      if (section.dataset.kioskZone) {
        setActiveZone(section.dataset.kioskZone, { focus: false });
      }
    });
  }
})();
