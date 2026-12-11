(function () {
  const region = document.getElementById('dashboard-bulletins');
  const list = document.getElementById('bulletin-items');
  const controls = document.getElementById('bulletin-controls');
  const pause = document.getElementById('bulletin-pause');
  const next = document.getElementById('bulletin-next');
  const position = document.getElementById('bulletin-position');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let index = 0;
  let timer;
  let paused = reducedMotion.matches;
  let entries = Array.from(list.children, item => ({
    id: Number(item.dataset.id), text: item.textContent, endsAt: Number(item.dataset.endsAt),
  }));

  function showMessage(text) {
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
    list.replaceChildren(previous, item);
    previous.addEventListener('animationend', () => {
      previous.remove();
      list.classList.remove('is-sliding');
    }, { once: true });
  }

  function render(advance = false) {
    clearTimeout(timer);
    const now = Date.now();
    const active = entries.filter(entry => entry.endsAt > now);
    region.hidden = !active.length;
    controls.hidden = active.length < 2;
    pause.textContent = paused ? '繼續輪播' : '暫停輪播';
    if (!active.length) {
      list.classList.remove('is-sliding');
      list.replaceChildren();
      return;
    }
    index = (index + Number(advance)) % active.length;
    showMessage(active[index].text);
    position.textContent = (index + 1) + ' / ' + active.length;

    const nextExpiry = Math.min(...active.map(entry => entry.endsAt)) - now;
    const rotate = !paused && active.length > 1;
    timer = setTimeout(() => render(rotate && nextExpiry > 6000),
      Math.min(nextExpiry, rotate ? 6000 : 2147483647));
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
