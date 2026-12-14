/* Browser checks for the date helpers. API behavior is tested in backend/tests/test_api.py. */
(() => {
  const output = document.querySelector('#results');
  const lines = [];
  const assert = (condition, message) => { if (!condition) throw new Error(message); lines.push(`PASS  ${message}`); };
  try {
    const D = window.PlannerDates;
    assert(D.key(D.parse('2026-11-08')) === '2026-11-08', 'Date-only values retain their calendar day');
    assert(D.key(D.monday(D.parse('2026-11-08'))) === '2026-11-02', 'Sunday maps to the preceding Monday');
    assert(D.key(D.add(D.parse('2026-12-31'), 1)) === '2027-01-01', 'Week navigation crosses year boundaries');
    assert(D.duration({ start_time: '09:30', end_time: '11:00' }) === 1.5, 'Session duration handles half hours');
    assert(typeof window.PlannerRepository.login === 'function', 'API repository is loaded');
    lines.push('\nAll checks passed.');
  } catch (error) { lines.push(`FAIL  ${error.message}`); }
  output.textContent = lines.join('\n');
})();
