// Live dashboard (FP-23): listens to GET /events and updates each venue card in
// place. The server sends the whole venue list with the crowd colour and label
// already worked out, so the colour thresholds live only in src/venues.js.
(function () {
  // English / Chinese (FP-105): the page's <html lang> picks the messages, and the live
  // stream is asked for the same language. Chinese is the default.
  const english = document.documentElement?.lang === 'en';
  const words = english ? {
    favorite: 'Favourite ', unfavorite: 'Remove favourite ', people: '', presentNow: 'Inside now ', separator: ': ',
    closureReason: 'Reason: ', changedSince: 'Status since ', reconnect: 'Reconnect', notSynced: 'not yet updated',
    staleDetail: synced => `Showing the last known counts (last updated ${synced}). Do not treat them as live.`,
    disconnected: '○ Connection lost (data may be out of date)', reload: 'Reload the page to update venue data',
    connecting: 'Connecting…', reconnecting: '○ Reconnecting…',
    stillOffline: 'Still unable to connect. Showing the last known counts; please try again later.', live: '● Live',
  } : {
    favorite: '收藏', unfavorite: '取消收藏', people: ' 人', presentNow: '目前在場 ', separator: '：',
    closureReason: '停開原因：', changedSince: '狀態自 ', reconnect: '重新連線', notSynced: '尚未同步',
    staleDetail: synced => `目前保留最後一次有效人數（最後同步 ${synced}），請勿視為即時資料。`,
    disconnected: '○ 連線中斷（資料可能已過期）', reload: '請重新整理以更新場地資料',
    connecting: '連線中…', reconnecting: '○ 重新連線中…',
    stillOffline: '仍無法連線，目前保留最後一次有效人數，請稍後再試。', live: '● 即時更新中',
  };
  const upcomingClosures = document.getElementById('upcoming-closure-notices');
  document.addEventListener('dashboard-bulletins', event => {
    if (!upcomingClosures || !Array.isArray(event.detail)) return;
    const list = upcomingClosures.querySelector('ul');
    const messages = event.detail.filter(item => item.upcoming).map(item => item.text);
    upcomingClosures.hidden = messages.length === 0;
    if (messages.length === list.children.length && messages.every((text, index) => list.children[index].textContent === text)) return;
    list.replaceChildren(...messages.map(text => {
      const item = document.createElement('li');
      item.textContent = text;
      return item;
    }));
  });
  const status = document.getElementById('live-status');
  const lastSync = document.getElementById('last-sync');
  const syncTime = lastSync ? lastSync.querySelector('time') : null;
  const stale = document.getElementById('stale-data');
  const offlineBanner = document.getElementById('offline-banner');
  const offlineDetail = document.getElementById('offline-banner-detail');
  const reconnectBtn = document.getElementById('reconnect-live');
  const dashboard = document.querySelector('.venue-dashboard');
  const availableOnly = document.getElementById('available-only');
  const empty = document.getElementById('no-available-venues');
  const cards = [...document.querySelectorAll('.venue-card')];
  const snapshotKey = 'fitpulse:last-valid-venues';
  let lastValidSnapshot = null;
  const clock = new Intl.DateTimeFormat(english ? 'en-GB' : 'zh-TW', {
    timeZone: 'Asia/Taipei', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
  });

  function updateSyncTime(ts = Date.now()) {
    if (!lastSync || !syncTime) return;
    const now = new Date(ts);
    syncTime.dateTime = now.toISOString();
    syncTime.textContent = clock.format(now);
    lastSync.hidden = false;
  }

  function saveLastValidSnapshot(data, syncedAt) {
    lastValidSnapshot = {
      venues: data.venues,
      bulletins: Array.isArray(data.bulletins) ? data.bulletins : [],
      syncedAt,
    };
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        localStorage.setItem(snapshotKey, JSON.stringify(lastValidSnapshot));
      }
    } catch {
      // Storage may be unavailable in private browsing or restricted WebViews.
    }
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
      const maintenance = card.querySelector('.venue-maintenance-note');
      if (maintenance) {
        const restoreAt = Number(maintenance.dataset.restoreAt);
        const expired = restoreAt && restoreAt <= now;
        maintenance.hidden = expired || !maintenance.textContent.trim();
        if (!maintenance.hidden && restoreAt) nextExpiry = Math.min(nextExpiry, restoreAt);
      }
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
      const label = (isFavorite ? words.unfavorite : words.favorite) + name;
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
    card.dataset.venueStatus = venue.display_status;

    const closed = venue.display_status === 'closed' || venue.display_status === 'maintenance';
    const suffix = closed ? words.people : ' / ' + venue.capacity + words.people;
    const summary = venue.name + words.separator + (closed ? words.presentNow : '') + venue.current_count + suffix;
    const count = card.querySelector('.venue-count');
    count.setAttribute('aria-label', summary);
    count.querySelector('strong').textContent = venue.current_count;
    count.querySelector('span').textContent = suffix;

    const meter = card.querySelector('meter');
    meter.max = venue.capacity;
    meter.value = Math.min(venue.current_count, venue.capacity);
    meter.textContent = venue.current_count + ' / ' + venue.capacity;

    card.querySelector('.crowd-label').textContent = venue.label;
    card.querySelector('.venue-admission').textContent = venue.admission;
    const closureReason = card.querySelector('.venue-closure-reason');
    closureReason.hidden = !venue.closure_reason;
    closureReason.textContent = venue.closure_reason ? words.closureReason + venue.closure_reason : '';
    const reopen = card.querySelector('.venue-reopen');
    reopen.dataset.reopenAt = venue.reopen_at || '';
    reopen.hidden = !venue.reopen_label;
    reopen.textContent = venue.reopen_label || '';
    const maintenance = card.querySelector('.venue-maintenance-note');
    if (maintenance) {
      maintenance.dataset.restoreAt = venue.temporary_capacity_until || '';
      maintenance.textContent = venue.temporary_capacity_label || '';
    }
    const changed = card.querySelector('.venue-changed');
    changed.hidden = !venue.availability_changed_label;
    changed.textContent = venue.availability_changed_label ? words.changedSince + venue.availability_changed_label : '';
    card.dataset.canEnter = String(venue.canEnter);
    // Waitlist (FP-51): the length is public; the join button shows only when the
    // venue is full and this student is not already waiting for it.
    card.querySelector('.waitlist-count').textContent = venue.waitlist_count;
    // Held places (FP-53): everyone sees how many places wait for a waitlisted student.
    const held = card.querySelector('.venue-held');
    held.hidden = !venue.held_count;
    held.textContent = venue.held_label;
    const join = card.querySelector('.waitlist-join');
    if (join) join.hidden = !venue.canJoinWaitlist || !card.querySelector('.waitlist-mine').hidden;
    const announcement = card.querySelector('.venue-announcement');
    announcement.dataset.expiresAt = venue.announcement_expires_at || '';
    announcement.textContent = venue.announcement || '';
  }

  function resetReconnectButton() {
    if (!reconnectBtn) return;
    reconnectBtn.disabled = false;
    reconnectBtn.textContent = words.reconnect;
  }

  function markDisconnected(customDetail) {
    clearTimeout(reconnectTimer);
    if (stale) stale.hidden = false;
    if (dashboard) dashboard.classList.add('is-stale');
    if (offlineBanner) offlineBanner.hidden = false;
    if (offlineDetail) {
      const syncedLabel = (syncTime && syncTime.textContent) || words.notSynced;
      offlineDetail.textContent = customDetail || words.staleDetail(syncedLabel);
    }
    resetReconnectButton();
    setStatus(words.disconnected, 'disconnected');
  }

  // A logged-in student's own queue positions are not in the public message, so ask
  // for them after each update (someone ahead may have left the queue).
  const isStudent = document.querySelector('.venue-dashboard').dataset.student === 'true';
  let latestVenues = [];
  let holdTimer = null;
  const noticeBox = document.getElementById('waitlist-notices');
  async function refreshMyWaitlist() {
    if (!isStudent) return;
    try {
      const response = await fetch('/waitlist/mine', { headers: { Accept: 'application/json' } });
      if (!response.ok) return;
      const { entries, notices, now } = await response.json();
      for (const card of cards) {
        const entry = entries.find(e => String(e.venue_id) === card.dataset.venueId);
        const mine = card.querySelector('.waitlist-mine');
        mine.hidden = !entry;
        const held = entry?.status === 'held';
        mine.querySelector('.waitlist-queued').hidden = held;
        mine.querySelector('.waitlist-held').hidden = !held;
        if (entry) mine.querySelector('.waitlist-position').textContent = entry.position;
        if (held) mine.querySelector('.waitlist-deadline').textContent = entry.held_until_label;
        const venue = latestVenues.find(v => String(v.venue_id) === card.dataset.venueId);
        if (venue) card.querySelector('.waitlist-join').hidden = !venue.canJoinWaitlist || Boolean(entry);
      }
      // In-app notices (FP-53): a place held for this student, or a hold that ran out.
      noticeBox.replaceChildren(...notices.map(notice => {
        const p = document.createElement('p');
        p.className = 'notice waitlist-notice waitlist-notice-' + notice.kind;
        p.textContent = notice.text;
        return p;
      }));
      // When a hold's 10 minutes are up, ask again: that request passes the hold on
      // (design rule 4, no timer on the server) and every dashboard is updated.
      clearTimeout(holdTimer);
      const deadlines = entries.filter(e => e.status === 'held').map(e => e.held_until - now);
      if (deadlines.length) holdTimer = setTimeout(refreshMyWaitlist, Math.max(0, Math.min(...deadlines)) + 1000);
    } catch {
      // Keep the last positions; the next update tries again.
    }
  }

  if (!('EventSource' in window)) {
    setStatus(words.reload, 'manual');
    return;
  }

  let source = null;
  let reconnectTimer = null;

  // EventSource reconnects automatically on transient drops; manual reconnect lets
  // users on unstable mobile networks re-establish a stalled stream immediately.
  function connectLive({ manual = false } = {}) {
    clearTimeout(reconnectTimer);
    if (source) {
      source.onerror = null;
      source.onmessage = null;
      source.close();
      source = null;
    }
    if (manual) {
      if (reconnectBtn) {
        reconnectBtn.disabled = true;
        reconnectBtn.textContent = words.connecting;
      }
      setStatus(words.reconnecting, 'reconnecting');
      reconnectTimer = setTimeout(() => {
        markDisconnected(words.stillOffline);
      }, 5000);
    }

    source = new EventSource(english ? '/events?lang=en' : '/events');
    source.onerror = () => {
      markDisconnected();
    };
    source.onmessage = event => {
      let data;
      try {
        data = JSON.parse(event.data);
      } catch {
        markDisconnected();
        return;
      }
      if (!data || !Array.isArray(data.venues)) {
        markDisconnected();
        return;
      }
      clearTimeout(reconnectTimer);
      const syncedAt = Date.now();
      latestVenues = data.venues;
      data.venues.forEach(updateCard);
      refreshMyWaitlist();
      saveLastValidSnapshot(data, syncedAt);
      document.dispatchEvent(new CustomEvent('dashboard-bulletins', { detail: data.bulletins }));
      applyFilter();
      updateAnnouncementVisibility();
      updateSyncTime(syncedAt);
      if (stale) stale.hidden = true;
      if (offlineBanner) offlineBanner.hidden = true;
      if (dashboard) dashboard.classList.remove('is-stale');
      resetReconnectButton();
      setStatus(words.live, 'live');
    };
  }

  if (reconnectBtn) {
    reconnectBtn.addEventListener('click', () => connectLive({ manual: true }));
  }
  window.addEventListener('offline', () => markDisconnected());
  window.addEventListener('online', () => {
    if (offlineBanner && !offlineBanner.hidden) connectLive({ manual: true });
  });

  connectLive();
})();
