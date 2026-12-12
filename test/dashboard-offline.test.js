const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

process.env.DB_PATH = ':memory:';
const app = require('../src/app');
const { db } = require('../src/db');

let server;
let base;

before(async () => {
  server = await new Promise(resolve => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  base = 'http://127.0.0.1:' + server.address().port;
});

after(async () => {
  await new Promise(resolve => server.close(resolve));
  db.close();
});

function createClassList() {
  const set = new Set();
  return {
    add: (...names) => names.forEach(n => set.add(n)),
    remove: (...names) => names.forEach(n => set.delete(n)),
    toggle: (name, force) => (force ? set.add(name) : set.delete(name)),
    contains: name => set.has(name),
  };
}

function createElement({ id = '', classes = [], dataset = {}, attributes = {}, children = {} } = {}) {
  const listeners = new Map();
  let text = '';
  const el = {
    id,
    className: classes.join(' '),
    classList: createClassList(),
    dataset: { ...dataset },
    attributes: { ...attributes },
    hidden: false,
    disabled: false,
    checked: false,
    get textContent() {
      return text;
    },
    set textContent(value) {
      text = value == null ? '' : String(value);
    },
    max: 0,
    value: 0,
    dateTime: '',
    listeners,
    setAttribute(name, value) {
      this.attributes[name] = String(value);
    },
    getAttribute(name) {
      return this.attributes[name];
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatch(type, event = {}) {
      for (const fn of listeners.get(type) || []) fn(event);
    },
    focus() {},
    querySelector(selector) {
      return children[selector] || null;
    },
  };
  return el;
}

function setupDashboardVm() {
  const syncTime = createElement();
  const lastSync = createElement({ id: 'last-sync', children: { time: syncTime } });
  const liveStatus = createElement({ id: 'live-status', dataset: { state: 'loading' } });
  const staleData = createElement({ id: 'stale-data' });
  staleData.hidden = true;
  const offlineBanner = createElement({ id: 'offline-banner' });
  offlineBanner.hidden = true;
  const offlineDetail = createElement({ id: 'offline-banner-detail' });
  const reconnectBtn = createElement({ id: 'reconnect-live' });
  const availableOnly = createElement({ id: 'available-only' });
  const emptyBox = createElement({ id: 'no-available-venues' });
  emptyBox.hidden = true;
  const showAllBtn = createElement({ id: 'show-all-venues' });
  const venueFilter = createElement({ id: 'venue-filter' });
  venueFilter.hidden = true;
  const dashboard = createElement({ classes: ['venue-dashboard'] });

  const countStrong = createElement();
  countStrong.textContent = '0';
  const countSpan = createElement();
  countSpan.textContent = ' / 30 人';
  const countEl = createElement({ children: { strong: countStrong, span: countSpan } });
  const meterEl = createElement();
  const crowdLabel = createElement();
  const admissionEl = createElement();
  const changedEl = createElement();
  const announcementEl = createElement();
  // The waitlist length (FP-51) is on every card, also when nobody is logged in.
  const waitlistCountEl = createElement();
  // Held places (FP-53) are shown on every card too.
  const heldEl = createElement();
  // Expected reopening and favourite pinning (FP-78) are on every card too.
  const reopenEl = createElement();
  // Closure reason (FP-84) is on every card too.
  const closureReasonEl = createElement();
  const favoriteEl = createElement({ children: { span: createElement() } });
  const nameEl = createElement();
  nameEl.textContent = '重訓室';
  const venueGrid = createElement({ classes: ['venue-grid'] });
  venueGrid.appendChild = () => {};
  const card1 = createElement({
    classes: ['venue-card', 'crowd-green'],
    dataset: { venueId: '1', canEnter: 'true' },
    children: {
      '.venue-count': countEl,
      meter: meterEl,
      '.crowd-label': crowdLabel,
      '.venue-admission': admissionEl,
      '.venue-changed': changedEl,
      '.venue-announcement': announcementEl,
      '.waitlist-count': waitlistCountEl,
      '.venue-held': heldEl,
      '.venue-reopen': reopenEl,
      '.venue-closure-reason': closureReasonEl,
      '.venue-favorite': favoriteEl,
      h2: nameEl,
    },
  });

  const byId = new Map([
    ['live-status', liveStatus],
    ['last-sync', lastSync],
    ['stale-data', staleData],
    ['offline-banner', offlineBanner],
    ['offline-banner-detail', offlineDetail],
    ['reconnect-live', reconnectBtn],
    ['available-only', availableOnly],
    ['no-available-venues', emptyBox],
    ['show-all-venues', showAllBtn],
    ['venue-filter', venueFilter],
  ]);

  const docListeners = new Map();
  const winListeners = new Map();
  const storage = new Map();
  const createdSources = [];

  class MockEventSource {
    constructor(url) {
      this.url = url;
      this.closed = false;
      this.onerror = null;
      this.onmessage = null;
      createdSources.push(this);
    }
    close() {
      this.closed = true;
    }
  }

  const context = {
    Intl,
    Math,
    Date,
    JSON,
    Number,
    Array,
    setTimeout,
    clearTimeout,
    EventSource: MockEventSource,
    CustomEvent: class CustomEvent {
      constructor(type, init = {}) {
        this.type = type;
        this.detail = init.detail;
      }
    },
    localStorage: {
      getItem: key => (storage.has(key) ? storage.get(key) : null),
      setItem: (key, val) => storage.set(key, String(val)),
    },
    document: {
      getElementById: id => byId.get(id) || null,
      querySelector: selector => {
        if (selector === '.venue-dashboard') return dashboard;
        if (selector === '.venue-grid') return venueGrid;
        if (selector === '.venue-card[data-venue-id="1"]') return card1;
        return null;
      },
      querySelectorAll: selector => (selector === '.venue-card' ? [card1] : []),
      addEventListener: (type, fn) => {
        if (!docListeners.has(type)) docListeners.set(type, []);
        docListeners.get(type).push(fn);
      },
      dispatchEvent: () => {},
    },
    window: null,
  };
  context.window = {
    EventSource: MockEventSource,
    addEventListener: (type, fn) => {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    dispatch(type) {
      for (const fn of winListeners.get(type) || []) fn({});
    },
  };

  const scriptPath = path.join(__dirname, '..', 'public', 'js', 'dashboard.js');
  vm.runInNewContext(fs.readFileSync(scriptPath, 'utf8'), context);

  return {
    createdSources,
    liveStatus,
    staleData,
    offlineBanner,
    offlineDetail,
    reconnectBtn,
    dashboard,
    countStrong,
    countSpan,
    storage,
    window: context.window,
  };
}

test('FP-61: home page renders offline stale-data banner and reconnect button', async () => {
  const response = await fetch(base + '/');
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /id="offline-banner"[^>]*hidden/);
  assert.match(html, /連線中斷，資料可能已過期/);
  assert.match(html, /id="reconnect-live"[^>]*>重新連線<\/button>/);
  assert.match(html, /id="stale-data" hidden>（資料可能已過期）<\/span>/);
});

test('FP-61: disconnect preserves last valid headcount, shows stale warning, and reconnect recovers live updates', () => {
  const vmState = setupDashboardVm();
  assert.equal(vmState.createdSources.length, 1);
  assert.equal(vmState.createdSources[0].url, '/events');

  // 1. Live SSE update arrives with count = 12
  vmState.createdSources[0].onmessage({
    data: JSON.stringify({
      venues: [{
        venue_id: 1,
        name: '重訓室',
        current_count: 12,
        capacity: 30,
        crowd: 'green',
        label: '空間充裕',
        admission: '開放中 · 可入場',
        canEnter: true,
        availability_changed_label: null,
        announcement: null,
        announcement_expires_at: null,
      }],
      bulletins: [],
    }),
  });
  assert.equal(vmState.countStrong.textContent, '12');
  assert.equal(vmState.offlineBanner.hidden, true);
  assert.equal(vmState.staleData.hidden, true);
  assert.equal(vmState.dashboard.classList.contains('is-stale'), false);
  assert.equal(vmState.liveStatus.dataset.state, 'live');
  assert.ok(vmState.storage.has('fitpulse:last-valid-venues'));

  // 2. Network drops / SSE errors -> keep 12, show stale warning + reconnect button
  vmState.createdSources[0].onerror();
  assert.equal(vmState.countStrong.textContent, '12');
  assert.equal(vmState.countSpan.textContent, ' / 30 人');
  assert.equal(vmState.offlineBanner.hidden, false);
  assert.equal(vmState.staleData.hidden, false);
  assert.equal(vmState.dashboard.classList.contains('is-stale'), true);
  assert.equal(vmState.reconnectBtn.disabled, false);
  assert.match(vmState.offlineDetail.textContent, /保留最後一次有效人數/);
  assert.equal(vmState.liveStatus.dataset.state, 'disconnected');

  // 3. Manual click on 重新連線 opens a new EventSource and recovers live count = 15
  vmState.reconnectBtn.dispatch('click');
  assert.equal(vmState.createdSources[0].closed, true);
  assert.equal(vmState.createdSources.length, 2);
  assert.equal(vmState.reconnectBtn.disabled, true);
  assert.equal(vmState.liveStatus.dataset.state, 'reconnecting');

  vmState.createdSources[1].onmessage({
    data: JSON.stringify({
      venues: [{
        venue_id: 1,
        name: '重訓室',
        current_count: 15,
        capacity: 30,
        crowd: 'yellow',
        label: '較為擁擠',
        admission: '開放中 · 可入場',
        canEnter: true,
        availability_changed_label: null,
        announcement: null,
        announcement_expires_at: null,
      }],
      bulletins: [],
    }),
  });
  assert.equal(vmState.countStrong.textContent, '15');
  assert.equal(vmState.offlineBanner.hidden, true);
  assert.equal(vmState.staleData.hidden, true);
  assert.equal(vmState.dashboard.classList.contains('is-stale'), false);
  assert.equal(vmState.reconnectBtn.disabled, false);
  assert.equal(vmState.liveStatus.dataset.state, 'live');

  // 4. Malformed payload preserves last valid headcount (15) and warns user
  vmState.createdSources[1].onmessage({ data: 'not-json' });
  assert.equal(vmState.countStrong.textContent, '15');
  assert.equal(vmState.offlineBanner.hidden, false);
  assert.equal(vmState.staleData.hidden, false);
  vmState.createdSources[1].close();
});
