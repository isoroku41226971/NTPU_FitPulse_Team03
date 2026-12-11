(function () {
  const search = document.getElementById('student-number-search');
  const studentSelect = document.getElementById('username');
  const [placeholder, ...students] = studentSelect.options;
  const searchStatus = document.getElementById('student-search-status');

  search.addEventListener('input', () => {
    const query = search.value.trim();
    const previous = studentSelect.value;
    const matches = students.filter(student => student.dataset.studentNumber.includes(query));
    const exact = query && matches.find(student => student.dataset.studentNumber === query);
    const retained = matches.find(student => student.value === previous);
    studentSelect.replaceChildren(placeholder, ...matches);
    studentSelect.value = (exact || retained)?.value ?? '';
    searchStatus.hidden = matches.length > 0;
  });
  search.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    studentSelect.focus();
  });
  document.getElementById('check-in-search').hidden = false;

  const venueSelect = document.getElementById('open-visits-venue');
  if (!venueSelect) return;

  const list = document.getElementById('open-visits-list');
  const rows = Array.from(list.querySelectorAll('tr[data-venue-id]'));
  const empty = document.getElementById('open-visits-empty');
  venueSelect.addEventListener('change', () => {
    const venue = venueSelect.value;
    for (const row of rows) row.hidden = Boolean(venue) && row.dataset.venueId !== venue;
    list.hidden = rows.every(row => row.hidden);
    empty.hidden = !list.hidden;
  });
  document.getElementById('open-visits-filter').hidden = false;
})();
