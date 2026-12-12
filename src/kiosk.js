// Dedicated self-service kiosk station (FP-97 / S26): mounted at /kiosk behind
// requireKiosk so kiosk sessions cannot reach /staff admin routes while still sharing
// the core checkIn / checkOut transactions and SSE dashboard updates.
const express = require('express');
const { db } = require('./db');
const { listVenues } = require('./venues');
const { authenticate } = require('./users');
const { getVisit, checkIn, checkOut } = require('./visits');
const { findStudentByCardUid, findStudentByIdentifier, bindStudentCard } = require('./cards');

const VALID_MODES = ['card', 'account', 'bind'];
const VALID_ZONES = ['checkin', 'checkout', 'bind'];
const VALID_ZONE_MODES = ['card', 'account'];

function parseId(value) {
  const id = Number(value);
  return /^[1-9]\d*$/.test(String(value)) && Number.isSafeInteger(id) ? id : undefined;
}

function normalizeMode(raw) {
  return VALID_MODES.includes(raw) ? raw : 'card';
}

function normalizeZone(raw) {
  return VALID_ZONES.includes(raw) ? raw : 'checkin';
}

function normalizeZoneMode(raw) {
  return VALID_ZONE_MODES.includes(raw) ? raw : 'card';
}

function findOpenVisit(userId) {
  return db.prepare(`
    SELECT v.visit_id, v.venue_id, n.name AS venue_name
    FROM visits v
    JOIN venues n ON n.venue_id = v.venue_id
    WHERE v.user_id = ? AND v.checked_out_at IS NULL
  `).get(userId);
}

function performKioskCheckIn(student, venueId) {
  const open = findOpenVisit(student.user_id);
  if (open) {
    if (open.venue_id === venueId) {
      return {
        status: 409,
        error: `${student.display_name}（${student.username}）目前已在${open.venue_name}內，請切換至「Check-out 離場區」辦理離場。`,
      };
    }
    return {
      status: 409,
      error: `${student.display_name}（${student.username}）目前已在${open.venue_name}，請先辦理離場後再進場。`,
    };
  }

  const inResult = checkIn(student.username, venueId);
  if (inResult.visit) return { action: 'in', visit: inResult.visit };
  if (inResult.error === 'closed') {
    return { status: 409, error: `${inResult.venue.name}目前${inResult.venue.availability}，暫停入場。` };
  }
  if (inResult.error === 'daily-limit') {
    return {
      status: 409,
      error: `${inResult.user.display_name} 今天已 check-in ${inResult.used} 次，已達每日上限 ${inResult.limit} 次，明天才能再進場。`,
    };
  }
  if (inResult.error === 'reserved') {
    const [first] = inResult.holds || [];
    return {
      status: 409,
      error: `${inResult.venue.name}的空位保留給候補學生，${first ? first.held_until_label + ' 前未報到才會釋出' : '暫不開放現場進場'}（${inResult.venue.current_count} / ${inResult.venue.capacity} 人）。`,
    };
  }
  if (inResult.error === 'full') {
    return {
      status: 409,
      error: `${inResult.venue.name}已滿（${inResult.venue.current_count} / ${inResult.venue.capacity} 人），請先於首頁加入候補。`,
    };
  }
  if (inResult.error === 'already-inside') {
    return {
      status: 409,
      error: `${inResult.user.display_name} 目前已在${inResult.insideVenue}，請先辦理離場後再進場。`,
    };
  }
  return { status: 400, error: '無法完成入場登記，請通知櫃台人員協助。' };
}

function performKioskCheckOut(student) {
  const open = findOpenVisit(student.user_id);
  if (!open) {
    return {
      status: 409,
      error: `${student.display_name}（${student.username}）目前不在任何場地內，無法辦理離場。`,
    };
  }
  const outResult = checkOut(open.visit_id);
  if (outResult.error) {
    return { status: 409, error: '目前無法完成離場登記，請至櫃台協助處理。' };
  }
  return { action: 'out', visit: outResult.visit };
}

function toggleStudentAtVenue(student, venueId) {
  const open = findOpenVisit(student.user_id);
  if (open) {
    if (open.venue_id === venueId) {
      return performKioskCheckOut(student);
    }
    return {
      status: 409,
      error: `${student.display_name}（${student.username}）目前已在${open.venue_name}，請先辦理離場後再進場。`,
    };
  }
  return performKioskCheckIn(student, venueId);
}

function renderKiosk(res, {
  status = 200,
  venueId = null,
  zone = 'checkin',
  checkinMode = 'card',
  checkoutMode = 'card',
  mode = null,
  feedback = null,
  message = null,
  error = null,
  values = {},
} = {}) {
  const venues = listVenues();
  const activeVenue = venues.find(v => v.venue_id === venueId) || venues[0];
  const resolvedZone = normalizeZone(zone);
  const resolvedCheckinMode = normalizeZoneMode(checkinMode);
  const resolvedCheckoutMode = normalizeZoneMode(checkoutMode);
  const resolvedMode = mode
    ? normalizeMode(mode)
    : (resolvedZone === 'bind' ? 'bind' : (resolvedZone === 'checkout' ? resolvedCheckoutMode : resolvedCheckinMode));

  res.status(status).render('kiosk/index', {
    title: '學生自助登記站',
    venues,
    activeVenue,
    zone: resolvedZone,
    checkinMode: resolvedCheckinMode,
    checkoutMode: resolvedCheckoutMode,
    mode: resolvedMode,
    feedback,
    message,
    error,
    values,
  });
}

function resolveVenue(req) {
  const venues = listVenues();
  const requested = parseId(req.body?.venue_id ?? req.query?.venue_id);
  const venue = requested ? venues.find(v => v.venue_id === requested) : venues[0];
  return { venue, requested };
}

function zoneRenderOpts(zone, zoneMode) {
  return {
    zone,
    checkinMode: zone === 'checkin' ? zoneMode : 'card',
    checkoutMode: zone === 'checkout' ? zoneMode : 'card',
  };
}

function cardRedirectUrl(venueId, zone, outcome, legacyRedirect) {
  if (legacyRedirect) {
    return `/kiosk?venue_id=${venueId}&mode=card&action=${outcome.action}&visit_id=${outcome.visit.visit_id}`;
  }
  if (zone === 'checkout') {
    return `/kiosk?zone=checkout&checkout_mode=card&action=${outcome.action}&visit_id=${outcome.visit.visit_id}`;
  }
  return `/kiosk?venue_id=${venueId}&zone=${zone}&checkin_mode=card&action=${outcome.action}&visit_id=${outcome.visit.visit_id}`;
}

function accountRedirectUrl(venueId, zone, outcome, legacyRedirect) {
  if (legacyRedirect) {
    return `/kiosk?venue_id=${venueId}&mode=account&action=${outcome.action}&visit_id=${outcome.visit.visit_id}`;
  }
  if (zone === 'checkout') {
    return `/kiosk?zone=checkout&checkout_mode=account&action=${outcome.action}&visit_id=${outcome.visit.visit_id}`;
  }
  return `/kiosk?venue_id=${venueId}&zone=${zone}&checkin_mode=account&action=${outcome.action}&visit_id=${outcome.visit.visit_id}`;
}

function handleCardRoute(req, res, { zone, perform, legacyRedirect = false, requireVenue = true }) {
  const { venue } = requireVenue ? resolveVenue(req) : { venue: null };
  if (requireVenue && !venue) {
    return renderKiosk(res, { status: 400, ...zoneRenderOpts(zone, 'card'), error: '請選擇有效的場地。' });
  }
  const venueId = venue?.venue_id ?? null;
  const cardUid = typeof req.body?.card_uid === 'string' ? req.body.card_uid : '';
  const values = zone === 'checkout' ? { checkout_card_uid: cardUid } : { checkin_card_uid: cardUid, card_uid: cardUid };
  if (!cardUid.trim()) {
    return renderKiosk(res, {
      status: 400,
      venueId,
      ...zoneRenderOpts(zone, 'card'),
      error: '請感應或輸入學生證卡號。',
    });
  }
  const student = findStudentByCardUid(cardUid);
  if (!student) {
    return renderKiosk(res, {
      status: 404,
      venueId,
      ...zoneRenderOpts(zone, 'card'),
      error: '查無此卡號，請先登入學生帳號至「綁定學生證」或下方「現場綁定卡片」完成綁卡。',
      values,
    });
  }

  const outcome = perform(student, venueId);
  if (outcome.error) {
    return renderKiosk(res, {
      status: outcome.status,
      venueId,
      ...zoneRenderOpts(zone, 'card'),
      error: outcome.error,
    });
  }
  res.redirect(303, cardRedirectUrl(venueId, zone, outcome, legacyRedirect));
}

function handleAccountRoute(req, res, { zone, perform, legacyRedirect = false, requireVenue = true }) {
  const { venue } = requireVenue ? resolveVenue(req) : { venue: null };
  if (requireVenue && !venue) {
    return renderKiosk(res, { status: 400, ...zoneRenderOpts(zone, 'account'), error: '請選擇有效的場地。' });
  }
  const venueId = venue?.venue_id ?? null;
  const identifier = typeof req.body?.identifier === 'string' ? req.body.identifier.trim() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const values = zone === 'checkout' ? { checkout_identifier: identifier } : { checkin_identifier: identifier, identifier };
  if (!identifier || !password) {
    return renderKiosk(res, {
      status: 400,
      venueId,
      ...zoneRenderOpts(zone, 'account'),
      error: '請輸入學生帳號（或學號）和密碼。',
      values,
    });
  }
  const student = findStudentByIdentifier(identifier);
  const verified = authenticate(student ? student.username : '', password);
  if (!student || !verified || verified.role !== 'student') {
    return renderKiosk(res, {
      status: 401,
      venueId,
      ...zoneRenderOpts(zone, 'account'),
      error: '學生帳號（或學號）或密碼錯誤。',
      values,
    });
  }

  const outcome = perform(student, venueId);
  if (outcome.error) {
    return renderKiosk(res, {
      status: outcome.status,
      venueId,
      ...zoneRenderOpts(zone, 'account'),
      error: outcome.error,
      values,
    });
  }
  res.redirect(303, accountRedirectUrl(venueId, zone, outcome, legacyRedirect));
}

const kioskRouter = express.Router();

kioskRouter.get('/', (req, res) => {
  const { venue, requested } = resolveVenue(req);
  if (requested && !venue) {
    return renderKiosk(res, { status: 404, error: '找不到指定的場地。' });
  }
  const action = req.query.action;
  const legacyMode = req.query.mode;
  let zone = req.query.zone;
  if (!VALID_ZONES.includes(zone)) {
    if (legacyMode === 'bind') zone = 'bind';
    else if (action === 'out') zone = 'checkout';
    else zone = 'checkin';
  }
  const checkinMode = normalizeZoneMode(req.query.checkin_mode || (zone === 'checkin' ? legacyMode : undefined));
  const checkoutMode = normalizeZoneMode(req.query.checkout_mode || (zone === 'checkout' ? legacyMode : undefined));

  const visitId = parseId(req.query.visit_id);
  const visit = visitId && getVisit(visitId);

  let feedback = null;
  let message = null;
  if (visit && action === 'in') {
    feedback = {
      kind: 'in',
      badge: '✓ 進場成功 · Check-in',
      headline: `${visit.display_name}（${visit.username}）已進入 ${visit.venue_name}`,
      detail: `已完成 Check-in 進場登記 · 進場時間：${visit.checked_in_at}`,
    };
    message = `${feedback.detail}（${feedback.headline}）`;
  } else if (visit && action === 'out') {
    feedback = {
      kind: 'out',
      badge: '✓ 離場成功 · Check-out',
      headline: `${visit.display_name}（${visit.username}）已離開 ${visit.venue_name}`,
      detail: `已完成 Check-out 離場登記 · 離場時間：${visit.checked_out_at}`,
    };
    message = `${feedback.detail}（${feedback.headline}）`;
  } else if (typeof req.query.bound === 'string' && req.query.bound.trim()) {
    const boundTarget = req.query.bound.trim();
    feedback = {
      kind: 'bind',
      badge: '✓ 綁卡成功',
      headline: `已為 ${boundTarget} 綁定卡片`,
      detail: '現在可直接選擇「進場登記」或「離場登記」刷卡使用。',
    };
    message = `${feedback.headline}，${feedback.detail}`;
  }

  renderKiosk(res, {
    venueId: venue?.venue_id ?? null,
    zone,
    checkinMode,
    checkoutMode,
    mode: legacyMode ? normalizeMode(legacyMode) : null,
    feedback,
    message,
  });
});

kioskRouter.post('/check-in/card', (req, res) => {
  handleCardRoute(req, res, { zone: 'checkin', perform: performKioskCheckIn });
});

kioskRouter.post('/check-in/account', (req, res) => {
  handleAccountRoute(req, res, { zone: 'checkin', perform: performKioskCheckIn });
});

kioskRouter.post('/check-out/card', (req, res) => {
  handleCardRoute(req, res, { zone: 'checkout', perform: performKioskCheckOut, requireVenue: false });
});

kioskRouter.post('/check-out/account', (req, res) => {
  handleAccountRoute(req, res, { zone: 'checkout', perform: performKioskCheckOut, requireVenue: false });
});

kioskRouter.post('/card', (req, res) => {
  handleCardRoute(req, res, { zone: 'checkin', perform: toggleStudentAtVenue, legacyRedirect: true });
});

kioskRouter.post('/account', (req, res) => {
  handleAccountRoute(req, res, { zone: 'checkin', perform: toggleStudentAtVenue, legacyRedirect: true });
});

kioskRouter.post('/bind', (req, res) => {
  const { venue, requested } = resolveVenue(req);
  if (requested && !venue) {
    return renderKiosk(res, { status: 400, zone: 'bind', error: '請選擇有效的場地。' });
  }
  const venueId = requested && venue ? venue.venue_id : null;
  const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const cardUid = typeof req.body?.card_uid === 'string' ? req.body.card_uid : '';

  if (!username || !password || !cardUid.trim()) {
    return renderKiosk(res, {
      status: 400,
      venueId,
      zone: 'bind',
      error: '請填寫學生帳號、密碼與卡片內碼。',
      values: { bind_username: username, bind_card_uid: cardUid },
    });
  }

  const user = authenticate(username, password);
  if (!user || user.role !== 'student') {
    return renderKiosk(res, {
      status: 401,
      venueId,
      zone: 'bind',
      error: '學生帳號或密碼錯誤。',
      values: { bind_username: username, bind_card_uid: cardUid },
    });
  }

  const result = bindStudentCard(user.user_id, cardUid);
  if (result.error === 'invalid-card') {
    return renderKiosk(res, {
      status: 400,
      venueId,
      zone: 'bind',
      error: '請輸入有效的卡號（4–32 碼英數字）。',
      values: { bind_username: username, bind_card_uid: cardUid },
    });
  }
  if (result.error === 'card-in-use') {
    return renderKiosk(res, {
      status: 409,
      venueId,
      zone: 'bind',
      error: '這張卡片已綁定其他學生帳號。',
      values: { bind_username: username, bind_card_uid: cardUid },
    });
  }

  const boundLabel = encodeURIComponent(`${user.display_name}（${user.username}）`);
  const venueQuery = venueId ? `venue_id=${venueId}&` : '';
  res.redirect(303, `/kiosk?${venueQuery}zone=checkin&checkin_mode=card&bound=${boundLabel}`);
});

module.exports = { kioskRouter, toggleStudentAtVenue, performKioskCheckIn, performKioskCheckOut };
