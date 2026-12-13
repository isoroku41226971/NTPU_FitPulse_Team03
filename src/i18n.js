// English / Chinese switch (FP-105 public pages, FP-108 staff and student pages).
// Chinese stays the default. `?lang=en` or `?lang=zh` sets a `lang` cookie for a year;
// the cookie keeps the choice on later pages. Every page follows the choice except the
// kiosk, which stays in Chinese until its English design is decided (FP-110).
// Data stays in Chinese in the database (venue names, the availability values used by
// the code); only what is shown is translated. Text typed by staff is shown as entered.
//
// t(key, vars) looks the key up in `strings` (named keys of the public pages), then in
// the Chinese -> English phrase table of src/i18n-phrases.js (the staff and student pages
// write the Chinese text itself as the key), then tries its patterns (messages and
// stored values with numbers or names in them). Unknown text is shown unchanged.
const { phrases, patterns } = require('./i18n-phrases');

const LANGS = ['zh', 'en'];
const LANG_COOKIE = 'lang';
const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;

// Paths that stay in Chinese (FP-110 decides the kiosk later).
const CHINESE_ONLY_PATHS = /^\/kiosk(\/|$)/;

const venueNames = {
  重訓室: 'Weight Room',
  羽球場: 'Badminton Courts',
  桌球室: 'Table Tennis Room',
  排球場: 'Volleyball Court',
};

function normalizeLang(value) {
  return LANGS.includes(value) ? value : null;
}

function readLangCookie(req) {
  for (const part of (req.headers.cookie || '').split(';')) {
    const index = part.indexOf('=');
    if (index !== -1 && part.slice(0, index).trim() === LANG_COOKIE) return normalizeLang(part.slice(index + 1).trim());
  }
  return null;
}

// Link to the same page in the other language, keeping the other query values.
function switchHref(req, lang) {
  const url = new URL(req.originalUrl, 'http://localhost');
  url.searchParams.set('lang', lang);
  return url.pathname + url.search;
}

function languageMiddleware(req, res, next) {
  const fromQuery = normalizeLang(req.query.lang);
  if (fromQuery) res.cookie(LANG_COOKIE, fromQuery, { maxAge: ONE_YEAR_MS, sameSite: 'lax', path: '/' });
  const preferred = fromQuery || readLangCookie(req) || 'zh';
  const translated = !CHINESE_ONLY_PATHS.test(req.path);
  req.lang = translated ? preferred : 'zh';
  res.locals.lang = req.lang;
  res.locals.t = (key, vars) => translate(req.lang, key, vars);
  res.locals.langSwitch = translated ? { lang: req.lang === 'en' ? 'zh' : 'en', href: switchHref(req, req.lang === 'en' ? 'zh' : 'en') } : null;
  next();
}

// The 404 page is public too: it follows the visitor's choice.
function useVisitorLanguage(req, res) {
  const preferred = normalizeLang(req.query.lang) || readLangCookie(req) || 'zh';
  req.lang = preferred;
  res.locals.lang = preferred;
  res.locals.t = (key, vars) => translate(preferred, key, vars);
  res.locals.langSwitch = { lang: preferred === 'en' ? 'zh' : 'en', href: switchHref(req, preferred === 'en' ? 'zh' : 'en') };
}

function venueName(name, lang) {
  return lang === 'en' ? venueNames[name] || name : name;
}

// Static page text. The Chinese values are the original wording of each page.
const strings = {
  zh: {
    htmlLang: 'zh-Hant',
    'nav.main': '主導覽',
    'nav.home': '首頁',
    'nav.login': '登入',
    'nav.logout': '登出',
    'nav.studentMenu': '學生選單',
    'nav.switchLabel': 'Switch to English',
    'nav.switchText': 'English',
    footer: 'NTPU FitPulse · NTPU Software Engineering Team 03 · Demo data only',
    'student.menuTitle': '學生選單',
    'student.close': '關閉',
    'student.nav': '學生功能',
    'student.reports': '回報場地問題',
    'student.card': '綁定學生證',
    'dashboard.title': '各場地人數看板',
    'dashboard.demo': 'Demo data · 虛構示範資料',
    'dashboard.subtitle': '出門前，先看看哪裡還有空間。免登入查看，櫃台 check-in / check-out 後自動更新。',
    'bulletin.title': '最新公告',
    'bulletin.manage': '管理公告',
    'bulletin.prev': '上一則公告',
    'bulletin.next': '下一則公告',
    'bulletin.pause': '暫停輪播',
    'bulletin.swipe': '可左右滑動，或按左右方向鍵切換公告',
    'bulletin.level.closure': '緊急休館',
    'bulletin.level.capacity': '容量調整',
    'bulletin.level.venue': '場地公告',
    'bulletin.level.campus': '一般資訊',
    'upcoming.title': '近期停開通知',
    'live.connecting': '○ 連線中…',
    'live.lastSync': '最後同步',
    'live.stale': '（資料可能已過期）',
    'filter.availableOnly': '只看現在可入場的場地',
    'offline.title': '連線中斷，資料可能已過期',
    'offline.detail': '目前保留最後一次有效人數，請勿視為即時資料。',
    'offline.reconnect': '重新連線',
    'legend.label': '擁擠度顏色說明',
    'legend.green': '低於 60%',
    'legend.yellow': '60% 至未滿 90%',
    'legend.red': '90% 以上',
    'empty.text': '目前沒有可入場的場地。查看全部可確認額滿或暫停開放的原因。',
    'empty.showAll': '查看全部',
    'venue.favorite': '收藏',
    'venue.paused': '暫停開放',
    'venue.maintenance': '維護停開',
    'venue.closureReason': '停開原因：',
    'venue.changedSince': '狀態自 ',
    'venue.presentNow': '目前在場 ',
    'venue.people': ' 人',
    'venue.usage': '使用人數',
    'venue.waitlistBefore': '候補 ',
    'venue.waitlistAfter': ' 人',
    'waitlist.positionBefore': '你排第 ',
    'waitlist.positionAfter': ' 位',
    'waitlist.heldBefore': '名額保留給你',
    'waitlist.heldMiddle': '，請在 ',
    'waitlist.heldAfter': ' 前到櫃台 check-in',
    'waitlist.cancel': '取消候補',
    'waitlist.cancelLabelBefore': '取消',
    'waitlist.cancelLabelAfter': '的候補',
    'waitlist.join': '加入候補',
    'waitlist.joinLabelBefore': '加入',
    'waitlist.joinLabelAfter': '的候補',
    'hours.title': '崇越館開放時段',
    'hours.badmintonTitle': '學期中羽球公益時段',
    'hours.weekdays': '週一至週五',
    'hours.badmintonNote': '學生使用第 3–8 場，教職員工使用第 1–2 場。',
    'hours.staffTitle': '教職員工公益時段',
    'hours.monday': '週一',
    'hours.staffNote': '開放籃球、桌球與羽球。',
    'hours.noteBefore': '國定假日不開放。寒暑假公益時段及付費場地預約，請查',
    'hours.noteLink': '國立臺北大學體育室',
    'hours.noteAfter': '當期公告。',
    'login.title': '登入',
    'login.lead': '櫃台人員登入後可管理 check-in / check-out；登記站帳號（<code>kiosk01</code>）可開啟學生自助報到畫面；學生登入後可加入候補與綁定學生證。查看各場地人數不需要登入。',
    'login.username': '帳號',
    'login.password': '密碼',
    'login.submit': '登入',
    'login.demo': '示範帳號（虛構資料）列在專案 README。',
    'login.missing': '請輸入帳號和密碼',
    'login.invalid': '帳號或密碼錯誤',
    'notFound.title': '找不到頁面',
    'notFound.home': '回到首頁',
  },
  en: {
    htmlLang: 'en',
    'nav.main': 'Main navigation',
    'nav.home': 'Home',
    'nav.login': 'Log in',
    'nav.logout': 'Log out',
    'nav.studentMenu': 'Student menu',
    'nav.switchLabel': '切換為中文',
    'nav.switchText': '中文',
    footer: 'NTPU FitPulse · NTPU Software Engineering Team 03 · Demo data only',
    'student.menuTitle': 'Student menu',
    'student.close': 'Close',
    'student.nav': 'Student features',
    'student.reports': 'Report a venue problem (Chinese)',
    'student.card': 'Link student ID card (Chinese)',
    'dashboard.title': 'Venue occupancy',
    'dashboard.demo': 'Demo data · fictional',
    'dashboard.subtitle': 'Check where there is room before you go. No login needed; counts update after each front-desk check-in or check-out.',
    'bulletin.title': 'Latest notices',
    'bulletin.manage': 'Manage notices',
    'bulletin.prev': 'Previous notice',
    'bulletin.next': 'Next notice',
    'bulletin.pause': 'Pause rotation',
    'bulletin.swipe': 'Swipe left or right, or use the arrow keys, to change notices',
    'bulletin.level.closure': 'Closure',
    'bulletin.level.capacity': 'Capacity change',
    'bulletin.level.venue': 'Venue notice',
    'bulletin.level.campus': 'General',
    'upcoming.title': 'Upcoming closures',
    'live.connecting': '○ Connecting…',
    'live.lastSync': 'Last updated',
    'live.stale': ' (data may be out of date)',
    'filter.availableOnly': 'Only venues open for entry now',
    'offline.title': 'Connection lost; data may be out of date',
    'offline.detail': 'Showing the last known counts. Do not treat them as live.',
    'offline.reconnect': 'Reconnect',
    'legend.label': 'Crowd colour key',
    'legend.green': 'Under 60%',
    'legend.yellow': '60% to under 90%',
    'legend.red': '90% or more',
    'empty.text': 'No venue is open for entry right now. Show all venues to see which are full or closed.',
    'empty.showAll': 'Show all',
    'venue.favorite': 'Favourite ',
    'venue.paused': 'Closed',
    'venue.maintenance': 'Closed for maintenance',
    'venue.closureReason': 'Reason: ',
    'venue.changedSince': 'Status since ',
    'venue.presentNow': 'Inside now ',
    'venue.people': '',
    'venue.usage': ' occupancy',
    'venue.waitlistBefore': 'Waitlist: ',
    'venue.waitlistAfter': '',
    'waitlist.positionBefore': 'You are number ',
    'waitlist.positionAfter': ' in the queue',
    'waitlist.heldBefore': 'A place is held for you',
    'waitlist.heldMiddle': '. Check in at the front desk before ',
    'waitlist.heldAfter': '',
    'waitlist.cancel': 'Leave waitlist',
    'waitlist.cancelLabelBefore': 'Leave the waitlist for ',
    'waitlist.cancelLabelAfter': '',
    'waitlist.join': 'Join waitlist',
    'waitlist.joinLabelBefore': 'Join the waitlist for ',
    'waitlist.joinLabelAfter': '',
    'hours.title': 'Chongyue Gym public hours',
    'hours.badmintonTitle': 'Term-time badminton public hours',
    'hours.weekdays': 'Monday to Friday',
    'hours.badmintonNote': 'Students use courts 3–8; faculty and staff use courts 1–2.',
    'hours.staffTitle': 'Faculty and staff public hours',
    'hours.monday': 'Monday',
    'hours.staffNote': 'Open for basketball, table tennis and badminton.',
    'hours.noteBefore': 'Closed on public holidays. For vacation public hours and paid court bookings, see the current notices from the ',
    'hours.noteLink': 'NTPU Physical Education Office',
    'hours.noteAfter': '.',
    'login.title': 'Log in',
    'login.lead': 'Front-desk staff log in to manage check-in and check-out; the kiosk account (<code>kiosk01</code>) opens the student self-service kiosk; students log in to join waitlists and link their student ID card. You do not need to log in to see venue occupancy. Pages after login are in Chinese.',
    'login.username': 'Username',
    'login.password': 'Password',
    'login.submit': 'Log in',
    'login.demo': 'Demo accounts (fictional) are listed in the project README.',
    'login.missing': 'Enter your username and password.',
    'login.invalid': 'Incorrect username or password.',
    'notFound.title': 'Page not found',
    'notFound.home': 'Back to home',
  },
};

function fill(template, vars) {
  return vars ? template.replace(/\{(\w+)\}/g, (all, name) => (name in vars ? vars[name] : all)) : template;
}

function translate(lang, key, vars) {
  if (key === null || key === undefined) return key;
  key = String(key);
  if (lang !== 'en') return fill(strings[lang]?.[key] ?? strings.zh[key] ?? key, vars);
  const known = strings.en[key] ?? phrases[key] ?? venueNames[key];
  if (known !== undefined) return fill(known, vars && Object.fromEntries(
    Object.entries(vars).map(([name, value]) => [name, typeof value === 'string' ? translate(lang, value) : value])));
  for (const [pattern, replace] of patterns) {
    const match = key.match(pattern);
    if (match) return replace(match, value => translate(lang, value));
  }
  return fill(key, vars);
}

// Text built from data on the server: venue card labels, generated bulletins and the
// student's waitlist messages. Each language has the same functions.
const text = {
  zh: {
    openStatus: reduced => (reduced ? '維修縮減' : '開放中'),
    admissionClosed: (maintenance, hasReason) =>
      (maintenance ? '維護中 · 停止入場' : (hasReason ? '暫停開放' : '暫停開放 · 課程使用中')),
    admissionOpen: (status, state) => status + { enter: ' · 可入場', held: ' · 名額保留給候補', full: ' · 已滿' }[state],
    heldLabel: count => `${count} 個名額保留給候補中`,
    crowdLabel: key => ({
      closed: '暫停入場', full: '已達容量上限', held: '名額保留給候補',
      green: '空間充裕', yellow: '較為擁擠', red: '接近滿額',
    })[key],
    reducedCapacity: (capacity, reason, until) =>
      `暫時降容至 ${capacity} 人${reason ? `（${reason}）` : ''}${until ? ` · 預計 ${until} 自動恢復` : ''}`,
    reopen: when => `預計 ${when} 恢復開放`,
    closureBulletin: (name, maintenance, reason, until) =>
      `${name}${maintenance ? '維護中，暫停入場' : '暫停開放'}：${reason}（預計 ${until} 恢復開放）`,
    capacityBulletin: (name, temporary, capacity, reason, until) =>
      `${name}臨時容量調整為 ${temporary} 人（原容量 ${capacity} 人）${reason ? `（${reason}）` : ''}${until ? `，預計 ${until} 自動恢復` : ''}`,
    openBulletin: (name, capacity, until) => `${name}已正常開放（可用容量 ${capacity} 人，公告至 ${until}）`,
    upcomingBulletin: (name, maintenance, from, to, reason) =>
      `${name}預計${maintenance ? '維護停開' : '暫停開放'}（${from} ～ ${to}）：${reason}`,
    venueAnnouncement: (name, message, until) => `${name}公告：${message}（至 ${until}）`,
    scheduledClosure: (name, from, to, message) => `${name}可能暫停開放（${from} ～ ${to}）：${message}`,
    heldNotice: (name, time) => `${name}的名額保留給你，請在 ${time} 前到櫃台 check-in。`,
    expiredNotice: (name, time) => `${name}保留給你的名額已在 ${time} 過期，已讓給下一位。`,
    skippedNotice: (name, limit) => `你今天已 check-in ${limit} 次，已移出${name}的候補。`,
    waitlistError: {
      'unknown-venue': () => '請選擇有效的場地。',
      closed: (name, availability) => `${name}目前${availability}，暫停入場，不能加入候補。`,
      'not-full': name => `${name}還有空位，請直接到櫃台 check-in，不需要候補。`,
      inside: name => `你已經在${name}裡面，不需要候補。`,
      'already-waiting': name => `你已經在${name}的候補名單中。`,
      'daily-limit': (name, availability, limit) => `你今天已 check-in ${limit} 次，已達每日上限，今天不能再加入候補。`,
      'not-waiting': () => '你不在這個場地的候補名單中。',
    },
    joined: name => `已加入${name}的候補，你的排位顯示在場地卡片上。`,
    cancelled: name => `已取消${name}的候補。`,
  },
  en: {
    openStatus: reduced => (reduced ? 'Reduced capacity' : 'Open'),
    admissionClosed: (maintenance, hasReason) =>
      (maintenance ? 'Under maintenance · No entry' : (hasReason ? 'Closed' : 'Closed · In use for classes')),
    admissionOpen: (status, state) => status + { enter: ' · Entry open', held: ' · Places held for the waitlist', full: ' · Full' }[state],
    heldLabel: count => `${count} ${count === 1 ? 'place' : 'places'} held for the waitlist`,
    crowdLabel: key => ({
      closed: 'No entry', full: 'At capacity', held: 'Places held for the waitlist',
      green: 'Plenty of space', yellow: 'Getting busy', red: 'Nearly full',
    })[key],
    reducedCapacity: (capacity, reason, until) =>
      `Capacity reduced to ${capacity}${reason ? ` (${reason})` : ''}${until ? ` · back to normal at ${until}` : ''}`,
    reopen: when => `Expected to reopen at ${when}`,
    closureBulletin: (name, maintenance, reason, until) =>
      `${name} ${maintenance ? 'is under maintenance, no entry' : 'is closed'}: ${reason} (expected to reopen at ${until})`,
    capacityBulletin: (name, temporary, capacity, reason, until) =>
      `${name} capacity temporarily set to ${temporary} (normally ${capacity})${reason ? ` (${reason})` : ''}${until ? `, back to normal at ${until}` : ''}`,
    openBulletin: (name, capacity, until) => `${name} has reopened (capacity ${capacity}, notice until ${until})`,
    upcomingBulletin: (name, maintenance, from, to, reason) =>
      `${name} ${maintenance ? 'will close for maintenance' : 'will be closed'} (${from} – ${to}): ${reason}`,
    venueAnnouncement: (name, message, until) => `${name} notice: ${message} (until ${until})`,
    scheduledClosure: (name, from, to, message) => `${name} may be closed (${from} – ${to}): ${message}`,
    heldNotice: (name, time) => `A place at ${name} is held for you. Check in at the front desk before ${time}.`,
    expiredNotice: (name, time) => `The place held for you at ${name} expired at ${time} and went to the next person.`,
    skippedNotice: (name, limit) => `You have checked in ${limit} times today, so you were removed from the ${name} waitlist.`,
    waitlistError: {
      'unknown-venue': () => 'Choose a valid venue.',
      closed: name => `${name} is closed for entry now, so you cannot join its waitlist.`,
      'not-full': name => `${name} still has free places. Check in at the front desk; no waitlist needed.`,
      inside: name => `You are already inside ${name}; no waitlist needed.`,
      'already-waiting': name => `You are already on the ${name} waitlist.`,
      'daily-limit': (name, availability, limit) => `You have checked in ${limit} times today, the daily limit, so you cannot join a waitlist today.`,
      'not-waiting': () => 'You are not on the waitlist for this venue.',
    },
    joined: name => `You joined the ${name} waitlist. Your place in the queue is shown on the venue card.`,
    cancelled: name => `You left the ${name} waitlist.`,
  },
};

const textFor = lang => text[lang] || text.zh;

module.exports = {
  LANGS, languageMiddleware, useVisitorLanguage, translate, textFor, venueName, normalizeLang,
};
