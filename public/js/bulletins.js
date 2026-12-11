(function () {
  const region = document.getElementById('dashboard-bulletins');
  const list = document.getElementById('bulletin-items');
  const pause = document.getElementById('bulletin-pause');
  const rotationMs = 5000;
  const swipeDistance = 40;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let currentId;
  let timer;
  let drag = null;
  let paused = reducedMotion.matches;
  let entries = Array.from(list.children, item => ({
    id: Number(item.dataset.id), text: item.textContent, endsAt: Number(item.dataset.endsAt),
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
    const active = entries.filter(entry => entry.endsAt > now);
    region.hidden = !active.length;
    const canSwitch = active.length > 1;
    list.tabIndex = canSwitch ? 0 : -1;
    pause.hidden = !canSwitch;
    const pauseLabel = paused ? '繼續輪播' : '暫停輪播';
    pause.setAttribute('aria-label', pauseLabel);
    pause.title = pauseLabel;
    pause.textContent = paused ? '▶' : '⏸';
    if (!active.length) {
      list.classList.remove('is-sliding');
      list.replaceChildren();
      return;
    }
    const index = active.findIndex(entry => entry.id === currentId);
    const selected = active[index < 0 ? 0 : (index + step + active.length) % active.length];
    currentId = selected.id;
    showMessage(selected.text, direction);

    const nextExpiry = Math.min(...active.map(entry => entry.endsAt)) - now;
    if (!paused && !drag && canSwitch && nextExpiry > rotationMs) {
      timer = setTimeout(() => render(1, 'right'), rotationMs);
    } else {
      timer = setTimeout(() => render(), Math.min(nextExpiry, 2147483647));
    }
  }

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
