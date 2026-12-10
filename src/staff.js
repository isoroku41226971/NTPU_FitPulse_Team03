// Front-desk routes, mounted at /staff (FP-19 check-in). app.js puts the staff-only
// check (FP-15) in front of this router, so every route here needs a staff login.
// Check-out (FP-21) adds its route to this router.
const express = require('express');
const { listVenues } = require('./venues');
const { listStudents, listOpenVisits, getVisit, checkIn } = require('./visits');

const router = express.Router();

// Turn a form value ("3") into a positive integer, or undefined if it is not one.
function parseId(value) {
  const id = Number(value);
  return /^[1-9]\d*$/.test(String(value)) && Number.isSafeInteger(id) ? id : undefined;
}

// `values` keeps the staff member's choices when the page is shown again with an error.
function renderDesk(res, { status = 200, message = null, error = null, values = {} } = {}) {
  res.status(status).render('staff/index', {
    title: '櫃台專區',
    venues: listVenues(),
    students: listStudents(),
    openVisits: listOpenVisits(),
    message,
    error,
    values,
  });
}

// Front-desk page: check-in form, headcount per venue and who is inside now.
router.get('/', (req, res) => {
  const visitId = parseId(req.query.checked_in);
  const visit = visitId && getVisit(visitId);
  renderDesk(res, {
    message: visit ? `已為 ${visit.display_name}（${visit.username}）check-in 到${visit.venue_name}` : null,
  });
});

// Check a student in. Success redirects (303) so a refresh does not check in again.
// A rejected check-in shows the reason on the same page and saves nothing.
router.post('/check-in', (req, res) => {
  const username = typeof req.body.username === 'string' ? req.body.username.trim() : '';
  const venueId = parseId(req.body.venue_id);
  const values = { username, venueId };
  if (!username || !venueId) {
    return renderDesk(res, { status: 400, error: '請選擇學生和場地', values });
  }
  const result = checkIn(username, venueId);
  if (result.error === 'unknown-student') {
    return renderDesk(res, { status: 400, error: '找不到這位學生', values });
  }
  if (result.error === 'unknown-venue') {
    return renderDesk(res, { status: 400, error: '找不到這個場地', values });
  }
  if (result.error === 'already-inside') {
    return renderDesk(res, {
      status: 409,
      error: `${result.user.display_name} 目前已在${result.insideVenue}，需要先 check-out 才能再 check-in`,
      values,
    });
  }
  if (result.error === 'full') {
    return renderDesk(res, {
      status: 409,
      error: `${result.venue.name}已滿（${result.venue.capacity} / ${result.venue.capacity} 人），無法 check-in。請學生改為加入候補。`,
      values,
    });
  }
  res.redirect(303, '/staff?checked_in=' + result.visit.visit_id);
});

module.exports = router;
