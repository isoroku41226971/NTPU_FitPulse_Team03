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
    const changed = card.querySelector('.venue-changed');
    changed.hidden = !venue.availability_changed_label;
    changed.textContent = venue.availability_changed_label ? '狀態自 ' + venue.availability_changed_label : '';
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
    latestVenues = data.venues;
    data.venues.forEach(updateCard);
    refreshMyWaitlist();
    document.dispatchEvent(new CustomEvent('dashboard-bulletins', { detail: data.bulletins }));
    applyFilter();
    updateAnnouncementVisibility();
    updateSyncTime();
    stale.hidden = true;
    setStatus('● 即時更新中', 'live');
  };
})();
