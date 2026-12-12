// Live dashboard (FP-23): listens to GET /events and updates each venue card in
// place. The server sends the whole venue list with the crowd colour and label
// already worked out, so the colour thresholds live only in src/venues.js.
(function () {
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
      const maintenance = card.querySelector('.venue-maintenance-note');
      if (maintenance) {
        const restoreAt = Number(maintenance.dataset.restoreAt);
        const expired = restoreAt && restoreAt <= now;
        maintenance.hidden = expired || !maintenance.textContent.trim();
        if (!maintenance.hidden && restoreAt) nextExpiry = Math.min(nextExpiry, restoreAt);
      }
    }
    if (Number.isFinite(nextExpiry)) {
      expiryTimer = setTimeout(updateAnnouncementVisibility, Math.min(nextExpiry - now, 2147483647));
    }
  }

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
    const suffix = closed ? ' 人' : ' / ' + venue.capacity + ' 人';
    const summary = venue.name + '：' + (closed ? '目前在場 ' : '') + venue.current_count + suffix;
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
    closureReason.textContent = venue.closure_reason ? '停開原因：' + venue.closure_reason : '';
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
