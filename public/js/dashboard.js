// Live dashboard (FP-23): listens to GET /events and updates each venue card in
// place. The server sends the whole venue list with the crowd colour and label
// already worked out, so the colour thresholds live only in src/venues.js.
(function () {
  if (!('EventSource' in window)) return; // very old browser: the page still works with reload

  const status = document.getElementById('live-status');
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
    meter.value = venue.current_count;
    meter.textContent = venue.current_count + ' / ' + venue.capacity;

    card.querySelector('.crowd-label').textContent = venue.label;
    card.querySelector('.venue-admission').textContent = venue.admission;
  }

  // EventSource reconnects by itself (the server asks for a 2 s retry); on every
  // (re)connect the server first sends the current list, so the page catches up.
  const source = new EventSource('/events');
  source.onopen = () => setStatus('● 即時更新中', 'live');
  source.onerror = () => setStatus('○ 重新連線中…', 'reconnecting');
  source.onmessage = event => {
    const data = JSON.parse(event.data);
    data.venues.forEach(updateCard);
    setStatus('● 即時更新中', 'live');
  };
})();
