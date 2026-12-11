const taipeiOffsetMs = 8 * 60 * 60 * 1000;

function parseTaipeiMinute(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const time = Date.parse(value + ':00+08:00');
  return Number.isFinite(time) && taipeiMinute(time) === value ? time : null;
}

function taipeiMinute(time) {
  return new Date(time + taipeiOffsetMs).toISOString().slice(0, 16);
}

function displayTaipeiMinute(time) {
  return taipeiMinute(time).replace('T', ' ');
}

module.exports = { parseTaipeiMinute, taipeiMinute, displayTaipeiMinute };
