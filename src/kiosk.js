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

function parseId(value) {
  const id = Number(value);
  return /^[1-9]\d*$/.test(String(value)) && Number.isSafeInteger(id) ? id : undefined;
}

function normalizeMode(raw) {
  return VALID_MODES.includes(raw) ? raw : 'card';
}

function toggleStudentAtVenue(student, venueId) {
  const open = db.prepare(`
    SELECT v.visit_id, v.venue_id, n.name AS venue_name
    FROM visits v
    JOIN venues n ON n.venue_id = v.venue_id
    WHERE v.user_id = ? AND v.checked_out_at IS NULL
  `).get(student.user_id);

  if (open) {
    if (open.venue_id === venueId) {
      const outResult = checkOut(open.visit_id);
      if (outResult.error) {
        return { status: 409, error: '目前無法完成離場登記，請至櫃台協助處理。' };
      }
      return { action: 'out', visit: outResult.visit };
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

function renderKiosk(res, {
  status = 200,
  venueId = null,
  mode = 'card',
  message = null,
  error = null,
  values = {},
} = {}) {
  const venues = listVenues();
  const activeVenue = venues.find(v => v.venue_id === venueId) || venues[0];
  res.status(status).render('kiosk/index', {
    title: '學生自助登記站',
    venues,
    activeVenue,
    mode: normalizeMode(mode),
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

const kioskRouter = express.Router();

kioskRouter.get('/', (req, res) => {
  const { venue, requested } = resolveVenue(req);
  if (requested && !venue) {
    return renderKiosk(res, { status: 404, error: '找不到指定的場地。' });
  }
  const mode = normalizeMode(req.query.mode);
  const action = req.query.action;
  const visitId = parseId(req.query.visit_id);
  const visit = visitId && getVisit(visitId);

  let message = null;
  if (visit && action === 'in') {
    message = `已完成進場登記：${visit.display_name}（${visit.username}）進入 ${visit.venue_name}`;
  } else if (visit && action === 'out') {
    message = `已完成離場登記：${visit.display_name}（${visit.username}）離開 ${visit.venue_name}（${visit.checked_out_at}）`;
  } else if (typeof req.query.bound === 'string' && req.query.bound.trim()) {
    message = `已為 ${req.query.bound.trim()} 綁定卡片，現在可直接切換或掃描刷卡進出場。`;
  }

  renderKiosk(res, {
    venueId: venue?.venue_id ?? null,
    mode,
    message,
  });
});

kioskRouter.post('/card', (req, res) => {
  const { venue } = resolveVenue(req);
  if (!venue) {
    return renderKiosk(res, { status: 400, mode: 'card', error: '請選擇有效的場地。' });
  }
  const cardUid = typeof req.body?.card_uid === 'string' ? req.body.card_uid : '';
  if (!cardUid.trim()) {
    return renderKiosk(res, {
      status: 400,
      venueId: venue.venue_id,
      mode: 'card',
      error: '請感應或輸入學生證卡號。',
    });
  }
  const student = findStudentByCardUid(cardUid);
  if (!student) {
    return renderKiosk(res, {
      status: 404,
      venueId: venue.venue_id,
      mode: 'card',
      error: '查無此卡號，請先登入學生帳號至「綁定學生證」或切換至「現場綁定卡片」完成綁卡。',
      values: { card_uid: cardUid },
    });
  }

  const outcome = toggleStudentAtVenue(student, venue.venue_id);
  if (outcome.error) {
    return renderKiosk(res, {
      status: outcome.status,
      venueId: venue.venue_id,
      mode: 'card',
      error: outcome.error,
    });
  }
  res.redirect(303, `/kiosk?venue_id=${venue.venue_id}&mode=card&action=${outcome.action}&visit_id=${outcome.visit.visit_id}`);
});

kioskRouter.post('/account', (req, res) => {
  const { venue } = resolveVenue(req);
  if (!venue) {
    return renderKiosk(res, { status: 400, mode: 'account', error: '請選擇有效的場地。' });
  }
  const identifier = typeof req.body?.identifier === 'string' ? req.body.identifier.trim() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!identifier || !password) {
    return renderKiosk(res, {
      status: 400,
      venueId: venue.venue_id,
      mode: 'account',
      error: '請輸入學生帳號（或學號）和密碼。',
      values: { identifier },
    });
  }
  const student = findStudentByIdentifier(identifier);
  const verified = authenticate(student ? student.username : '', password);
  if (!student || !verified || verified.role !== 'student') {
    return renderKiosk(res, {
      status: 401,
      venueId: venue.venue_id,
      mode: 'account',
      error: '學生帳號（或學號）或密碼錯誤。',
      values: { identifier },
    });
  }

  const outcome = toggleStudentAtVenue(student, venue.venue_id);
  if (outcome.error) {
    return renderKiosk(res, {
      status: outcome.status,
      venueId: venue.venue_id,
      mode: 'account',
      error: outcome.error,
      values: { identifier },
    });
  }
  res.redirect(303, `/kiosk?venue_id=${venue.venue_id}&mode=account&action=${outcome.action}&visit_id=${outcome.visit.visit_id}`);
});

kioskRouter.post('/bind', (req, res) => {
  const { venue } = resolveVenue(req);
  if (!venue) {
    return renderKiosk(res, { status: 400, mode: 'bind', error: '請選擇有效的場地。' });
  }
  const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const cardUid = typeof req.body?.card_uid === 'string' ? req.body.card_uid : '';

  if (!username || !password || !cardUid.trim()) {
    return renderKiosk(res, {
      status: 400,
      venueId: venue.venue_id,
      mode: 'bind',
      error: '請填寫學生帳號、密碼與卡片內碼。',
      values: { bind_username: username, bind_card_uid: cardUid },
    });
  }

  const user = authenticate(username, password);
  if (!user || user.role !== 'student') {
    return renderKiosk(res, {
      status: 401,
      venueId: venue.venue_id,
      mode: 'bind',
      error: '學生帳號或密碼錯誤。',
      values: { bind_username: username, bind_card_uid: cardUid },
    });
  }

  const result = bindStudentCard(user.user_id, cardUid);
  if (result.error === 'invalid-card') {
    return renderKiosk(res, {
      status: 400,
      venueId: venue.venue_id,
      mode: 'bind',
      error: '請輸入有效的卡號（4–32 碼英數字）。',
      values: { bind_username: username, bind_card_uid: cardUid },
    });
  }
  if (result.error === 'card-in-use') {
    return renderKiosk(res, {
      status: 409,
      venueId: venue.venue_id,
      mode: 'bind',
      error: '這張卡片已綁定其他學生帳號。',
      values: { bind_username: username, bind_card_uid: cardUid },
    });
  }

  const boundLabel = encodeURIComponent(`${user.display_name}（${user.username}）`);
  res.redirect(303, `/kiosk?venue_id=${venue.venue_id}&mode=card&bound=${boundLabel}`);
});

module.exports = { kioskRouter, toggleStudentAtVenue };
