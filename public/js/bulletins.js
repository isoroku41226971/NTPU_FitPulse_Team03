(function () {
  const region = document.getElementById('dashboard-bulletins');
  const list = document.getElementById('bulletin-items');
  const controls = document.getElementById('bulletin-controls');
  const pause = document.getElementById('bulletin-pause');
  const next = document.getElementById('bulletin-next');
  const position = document.getElementById('bulletin-position');
  let index = 0;
  let timer;
  let paused = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let entries = Array.from(list.children, item => ({
    id: Number(item.dataset.id), text: item.textContent, endsAt: item.dataset.endsAt ? Number(item.dataset.endsAt) : null,
  }));

  function render(advance = false) {
    clearTimeout(timer);
    const now = Date.now();
    const active = entries.filter(entry => !entry.endsAt || entry.endsAt > now);
    region.hidden = !active.length;
    controls.hidden = active.length < 2;
    pause.textContent = paused ? '繼續輪播' : '暫停輪播';
    if (!active.length) {
      list.replaceChildren();
      return;
    }
    index = (index + Number(advance)) % active.length;
    const item = document.createElement('li');
    item.textContent = active[index].text;
    list.replaceChildren(item);
    position.textContent = (index + 1) + ' / ' + active.length;

    const expiries = active.filter(entry => entry.endsAt).map(entry => entry.endsAt - now);
    const nextExpiry = expiries.length ? Math.min(...expiries) : Infinity;
    const rotate = !paused && active.length > 1;
    if (rotate || Number.isFinite(nextExpiry)) {
      timer = setTimeout(() => render(rotate && nextExpiry > 6000),
        Math.min(nextExpiry, rotate ? 6000 : 2147483647));
    }
  }

  pause.addEventListener('click', () => {
    paused = !paused;
    render();
  });
  next.addEventListener('click', () => render(true));
  document.addEventListener('dashboard-bulletins', event => {
    if (!Array.isArray(event.detail) || JSON.stringify(entries) === JSON.stringify(event.detail)) return;
    entries = event.detail;
    index = 0;
    render();
  });
  render();
})();
