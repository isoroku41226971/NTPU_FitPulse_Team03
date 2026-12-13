(function () {
  const indicator = document.getElementById('report-notification');
  const badge = document.getElementById('staff-pending-badge');
  if (!indicator) return;
  // English / Chinese (FP-108): the page's <html lang> picks the wording.
  const english = document.documentElement.lang === 'en';
  const pending = count => (english ? count + ' pending' : count + ' 件待處理');

  async function updateCount() {
    try {
      const response = await fetch('/staff/reports/pending-count', { redirect: 'manual' });
      if (!response.ok) return;
      const { count } = await response.json();
      if (indicator.dataset.count !== String(count)) {
        indicator.dataset.count = count;
        indicator.textContent = english ? ' (' + pending(count) + ')' : '（' + pending(count) + '）';
        badge.textContent = count > 0 ? pending(count) : '';
      }
      indicator.hidden = false;
      badge.hidden = count === 0;
    } catch {
      // Keep the last known count and try again on the next poll.
    } finally {
      setTimeout(updateCount, 5000);
    }
  }
  updateCount();
})();
