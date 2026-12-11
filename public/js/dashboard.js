// Live dashboard (FP-23): listens to GET /events and updates each venue card in
// place. The server sends the whole venue list with the crowd colour and label
// already worked out, so the colour thresholds live only in src/venues.js.
(function () {
  const status = document.getElementById('live-status');
  const lastSync = document.getElementById('last-sync');
  const syncTime = lastSync.querySelector('time');
  const stale = document.getElementById('stale-data');
  const availableOnly = document.getElementById('available-only');
  const empty = document.getElementById('no-available-venues');
  const cards = [...document.querySelectorAll('.venue-card')];
  const clock = new Intl.DateTimeFormat('zh-TW', {
    timeZone: 'Asia/Taipei', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
  });

  function updateSyncTime() {
    const now = new Date();
    syncTime.dateTime = now.toISOString();
    syncTime.textContent = clock.format(now);
    lastSync.hidden = false;
  }

  function applyFilter() {
    for (const card of cards) {
      card.hidden = availableOnly.checked && card.dataset.canEnter !== 'true';
    }
    empty.hidden = !availableOnly.checked || cards.some(card => !card.hidden);
  }

  let expiryTimer;
  function updateAnnouncementVisibility() {
    clearTimeout(expiryTimer);
    const now = Date.now();
    let nextExpiry = Infinity;
    for (const card of cards) {
      const announcement = card.querySelector('.venue-announcement');
      const expiry = Number(announcement.dataset.expiresAt);
      announcement.hidden = expiry <= now || !announcement.textContent.trim();
      if (!announcement.hidden) nextExpiry = Math.min(nextExpiry, expiry);
      // S23: an expected reopening time disappears once it has passed.
      const reopen = card.querySelector('.venue-reopen');
      const reopenAt = Number(reopen.dataset.reopenAt);
      reopen.hidden = !reopenAt || reopenAt <= now || !reopen.textContent.trim();
      if (!reopen.hidden) nextExpiry = Math.min(nextExpiry, reopenAt);
    }
    if (Number.isFinite(nextExpiry)) {
      expiryTimer = setTimeout(updateAnnouncementVisibility, Math.min(nextExpiry - now, 2147483647));
    }
  }

  // S23: favourite venues are kept in this browser and listed first.
  const grid = document.querySelector('.venue-grid');
  const favoriteKey = 'fitpulse:favorite-venues';
  function readFavorites() {
    try {
      const saved = JSON.parse(localStorage.getItem(favoriteKey) || '[]');
      return new Set(Array.isArray(saved) ? saved.map(String) : []);
    } catch {
      return new Set();
    }
  }
  let favorites = readFavorites();
  function saveFavorites() {
    try { localStorage.setItem(favoriteKey, JSON.stringify([...favorites])); } catch { /* storage unavailable */ }
  }
  function applyFavorites() {
    const ordered = [...cards].sort((a, b) => {
      const favA = favorites.has(a.dataset.venueId) ? 0 : 1;
      const favB = favorites.has(b.dataset.venueId) ? 0 : 1;
      return favA - favB || Number(a.dataset.order) - Number(b.dataset.order);
    });
    for (const card of ordered) {
      const isFavorite = favorites.has(card.dataset.venueId);
      card.classList.toggle('is-favorite', isFavorite);
      const button = card.querySelector('.venue-favorite');
      const name = card.querySelector('h2').textContent;
      const label = (isFavorite ? '取消收藏' : '收藏') + name;
      button.hidden = false;
      button.setAttribute('aria-pressed', String(isFavorite));
      button.setAttribute('aria-label', label);
      button.title = label;
      button.querySelector('span').textContent = isFavorite ? '★' : '☆';
      grid.appendChild(card);
    }
  }
  grid.addEventListener('click', event => {
    const button = event.target.closest('.venue-favorite');
    if (!button) return;
    const id = button.closest('.venue-card').dataset.venueId;
    if (favorites.has(id)) favorites.delete(id); else favorites.add(id);
    saveFavorites();
    applyFavorites();
    button.focus();
  });
  window.addEventListener('storage', event => {
    if (event.key !== favoriteKey) return;
    favorites = readFavorites();
    applyFavorites();
  });
  applyFavorites();

  document.getElementById('venue-filter').hidden = false;
  availableOnly.addEventListener('change', applyFilter);
  document.getElementById('show-all-venues').addEventListener('click', () => {
    availableOnly.checked = false;
    applyFilter();
    availableOnly.focus();
  });
  applyFilter();
  updateSyncTime();
  updateAnnouncementVisibility();

  const venueHours = document.querySelector('.venue-hours');
  if (venueHours) {
    document.addEventListener('click', event => {
      if (venueHours.open && !venueHours.contains(event.target)) venueHours.open = false;
    });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && venueHours.open) {
        venueHours.open = false;
        venueHours.querySelector('summary')?.focus();
      }
    });
  }

  const setStatus = (text, state) => {
    if (!status || status.dataset.state === state) return;
    status.textContent = text;
    status.dataset.state = state;
  };

  function updateCard(venue) {
    const card = document.querySelector('.venue-card[data-venue-id="' + venue.venue_id + '"]');
    if (!card) return;
    card.className = card.className.replace(/\bcrowd-\w+/, 'crowd-' + venue.crowd);

    const summary = venue.name + '：' + venue.current_count + ' / ' + venue.capacity + ' 人';
    const count = card.querySelector('.venue-count');
    count.setAttribute('aria-label', summary);
    count.querySelector('strong').textContent = venue.current_count;
    count.querySelector('span').textContent = ' / ' + venue.capacity + ' 人';

    const meter = card.querySelector('meter');
    meter.max = venue.capacity;
    meter.value = Math.min(venue.current_count, venue.capacity);
    meter.textContent = venue.current_count + ' / ' + venue.capacity;

    card.querySelector('.crowd-label').textContent = venue.label;
    card.querySelector('.venue-admission').textContent = venue.admission;
    const reopen = card.querySelector('.venue-reopen');
    reopen.dataset.reopenAt = venue.reopen_at || '';
    reopen.textContent = venue.reopen_label || '';
    const changed = card.querySelector('.venue-changed');
    changed.hidden = !venue.availability_changed_label;
    changed.textContent = venue.availability_changed_label ? '狀態自 ' + venue.availability_changed_label : '';
    card.dataset.canEnter = String(venue.canEnter);
    const announcement = card.querySelector('.venue-announcement');
    announcement.dataset.expiresAt = venue.announcement_expires_at || '';
    announcement.textContent = venue.announcement || '';
  }

  if (!('EventSource' in window)) {
    setStatus('請重新整理以更新場地資料', 'manual');
    return;
  }
  // EventSource reconnects by itself (the server asks for a 2 s retry); on every
  // (re)connect the server first sends the current list, so the page catches up.
  const source = new EventSource('/events');
  source.onerror = () => {
    stale.hidden = false;
    setStatus('○ 重新連線中…', 'reconnecting');
  };
  source.onmessage = event => {
    const data = JSON.parse(event.data);
    data.venues.forEach(updateCard);
    document.dispatchEvent(new CustomEvent('dashboard-bulletins', { detail: data.bulletins }));
    applyFilter();
    updateAnnouncementVisibility();
    updateSyncTime();
    stale.hidden = true;
    setStatus('● 即時更新中', 'live');
  };
})();
