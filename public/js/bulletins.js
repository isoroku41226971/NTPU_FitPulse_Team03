(function () {
  const region = document.getElementById('dashboard-bulletins');
  const list = document.getElementById('bulletin-items');
  const level = document.getElementById('bulletin-level');
  const controls = document.getElementById('bulletin-controls');
  const position = document.getElementById('bulletin-position');
  const prev = document.getElementById('bulletin-prev');
  const next = document.getElementById('bulletin-next');
  const pause = document.getElementById('bulletin-pause');
  const rotationMs = 5000;
  const swipeDistance = 40;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let currentId;
  let timer;
  let drag = null;
  let paused = reducedMotion.matches;
  // English / Chinese (FP-105): the page's <html lang> picks the labels.
  const english = document.documentElement?.lang === 'en';
  const levelLabels = english
    ? { closure: 'Closure', capacity: 'Capacity change', venue: 'Venue notice', campus: 'General' }
    : { closure: '緊急休館', capacity: '容量調整', venue: '場地公告', campus: '一般資訊' };
  const pauseLabels = english ? ['Resume rotation', 'Pause rotation'] : ['繼續輪播', '暫停輪播'];
  let entries = Array.from(list.children, item => ({
    id: Number(item.dataset.id),
    kind: item.dataset.kind || 'campus',
    text: item.textContent,
    endsAt: item.dataset.endsAt ? Number(item.dataset.endsAt) : null,
  }));

  function showMessage(text, direction) {
    const previous = list.querySelector('.bulletin-current');
    if (previous?.textContent === text) return;

    const item = document.createElement('li');
    item.className = 'bulletin-current';
    item.textContent = text;
    const slide = previous && !reducedMotion.matches;
    list.classList.toggle('is-sliding', Boolean(slide));
    if (!slide) {
      list.replaceChildren(item);
      return;
    }

    previous.className = 'bulletin-outgoing';
    previous.setAttribute('aria-hidden', 'true');
    list.dataset.slideDirection = direction;
    list.replaceChildren(previous, item);
    previous.addEventListener('animationend', () => {
      previous.remove();
      list.classList.remove('is-sliding');
    }, { once: true });
  }

  function render(step = 0, direction = step > 0 ? 'left' : 'right') {
    clearTimeout(timer);
    const now = Date.now();
    const active = entries.filter(entry => !entry.endsAt || entry.endsAt > now);
    region.hidden = !active.length;
    const canSwitch = active.length > 1;
    list.tabIndex = canSwitch ? 0 : -1;
    controls.hidden = !canSwitch;
    pause.hidden = !canSwitch;
    const pauseLabel = paused ? pauseLabels[0] : pauseLabels[1];
    pause.setAttribute('aria-label', pauseLabel);
    pause.title = pauseLabel;
    pause.textContent = paused ? '▶' : '⏸';
    if (!active.length) {
      list.classList.remove('is-sliding');
      list.replaceChildren();
      return;
    }
    const index = active.findIndex(entry => entry.id === currentId);
    const selectedIndex = index < 0 ? 0 : (index + step + active.length) % active.length;
    const selected = active[selectedIndex];
    currentId = selected.id;
    const kind = levelLabels[selected.kind] ? selected.kind : 'campus';
    region.dataset.kind = kind;
    if (level) level.textContent = levelLabels[kind];
    if (position) position.textContent = (selectedIndex + 1) + ' / ' + active.length;
    showMessage(selected.text, direction);

    const expiries = active.filter(entry => entry.endsAt).map(entry => entry.endsAt - now);
    const nextExpiry = expiries.length ? Math.min(...expiries) : Infinity;
    if (!paused && !drag && canSwitch && nextExpiry > rotationMs) {
      timer = setTimeout(() => render(1, 'right'), rotationMs);
    } else if (Number.isFinite(nextExpiry)) {
      timer = setTimeout(() => render(), Math.min(nextExpiry, 2147483647));
    }
  }

  prev?.addEventListener('click', () => render(-1, 'right'));
  next?.addEventListener('click', () => render(1, 'left'));
  pause.addEventListener('click', () => {
    paused = !paused;
    render();
  });
  list.addEventListener('keydown', event => {
    if (pause.hidden || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    render(event.key === 'ArrowRight' ? 1 : -1);
  });
  list.addEventListener('pointerdown', event => {
    if (pause.hidden || !event.isPrimary || event.button !== 0) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
    list.setPointerCapture(event.pointerId);
    render();
  });
  document.addEventListener('pointerup', event => {
    if (drag?.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    drag = null;
    if (Math.abs(dx) >= swipeDistance && Math.abs(dx) > Math.abs(dy)) {
      render(dx < 0 ? 1 : -1);
    } else {
      render();
    }
  });
  document.addEventListener('pointercancel', event => {
    if (drag?.id !== event.pointerId) return;
    drag = null;
    render();
  });
  window.addEventListener('blur', () => {
    if (!drag) return;
    drag = null;
    render();
  });
  document.addEventListener('dashboard-bulletins', event => {
    if (!Array.isArray(event.detail) || JSON.stringify(entries) === JSON.stringify(event.detail)) return;
    entries = event.detail;
    currentId = undefined;
    render();
  });
  render();
})();
