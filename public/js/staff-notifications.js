(function () {
  const indicator = document.getElementById('report-notification');
  const badge = document.getElementById('staff-pending-badge');
  if (!indicator) return;

  async function updateCount() {
    try {
      const response = await fetch('/staff/reports/pending-count', { redirect: 'manual' });
      if (!response.ok) return;
      const { count } = await response.json();
      if (indicator.dataset.count !== String(count)) {
        indicator.dataset.count = count;
        indicator.textContent = '（' + count + ' 件待處理）';
        badge.textContent = count > 0 ? count + ' 件待處理' : '';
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
