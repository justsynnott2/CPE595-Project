/* Frontend contract checks. Test responses are confined to this page. */
(async () => {
  const output = document.querySelector('#results');
  const lines = [];
  const assert = (condition, message) => { if (!condition) throw new Error(message); lines.push(`PASS  ${message}`); };
  async function rejected(request) {
    try { await request; } catch (error) { return error; }
    throw new Error('Expected the request to fail.');
  }
  const storage = Object.getOwnPropertyDescriptor(window, 'localStorage');
  const originalFetch = window.fetch;
  try {
    const D = window.PlannerDates;
    assert(D.key(D.parse('2026-11-08')) === '2026-11-08', 'Date-only values retain their calendar day');
    assert(D.key(D.monday(D.parse('2026-11-08'))) === '2026-11-02', 'Sunday maps to the preceding Monday');
    assert(D.key(D.add(D.parse('2026-12-31'), 1)) === '2027-01-01', 'Week navigation crosses year boundaries');
    assert(D.duration({ start_time: '09:30', end_time: '11:00' }) === 1.5, 'Session duration handles half hours');
    assert(typeof window.PlannerRepository.login === 'function', 'API repository is loaded');
    const C = window.PlannerCalendar;
    const week = D.parse('2026-12-28');
    assert(C.weekDays(week).map(D.key).join() === '2026-12-28,2026-12-29,2026-12-30,2026-12-31,2027-01-01,2027-01-02,2027-01-03',
      'Calendar shows Monday through Sunday across a year boundary');
    const dstWeek = C.weekDays(D.parse('2026-03-08'));
    assert(D.key(dstWeek[0]) === '2026-03-02' && D.key(dstWeek[6]) === '2026-03-08'
      && D.key(C.moveWeek(dstWeek[0], 1)) === '2026-03-09', 'Week navigation keeps local dates across a daylight-saving boundary');
    assert(D.key(C.moveWeek(week, 1)) === '2027-01-04' && D.key(C.moveWeek(week, -1)) === '2026-12-21',
      'Previous and next week move by seven local calendar days');
    assert(C.minutes('06:15') === 375 && C.minutes('23:50:00') === 1430, 'Calendar converts clock times to local minutes');
    const range = C.timeRange([{ start: C.minutes('06:15'), end: C.minutes('23:50') }], 10);
    assert(range.start === 0 && range.end === 1440, 'Timeline accommodates early and late commitments and current time');
    const during = C.position({ start: 9 * 60 + 30, end: 10 * 60 + 30 }, { start: 9 * 60, end: 11 * 60 });
    const shorter = C.position({ start: 9 * 60 + 30, end: 10 * 60 }, { start: 9 * 60, end: 11 * 60 });
    assert(during.top === 25 && during.height === 50 && shorter.height === 25, 'Start offset and event height are proportional to local minutes');
    const overlapping = C.lanes([
      { id: 'long', start: 540, end: 630 }, { id: 'first', start: 555, end: 585 },
      { id: 'second', start: 585, end: 615 }, { id: 'later', start: 630, end: 660 }
    ]);
    assert(overlapping.map(e => e.lane).join() === '0,1,1,0' && overlapping.map(e => e.laneCount).join() === '2,2,2,1',
      'Overlaps get distinct lanes and adjacent events can reuse a lane');
    const chained = C.lanes([
      { start: 570, end: 630 }, { start: 540, end: 585 },
      { start: 580, end: 610 }, { start: 630, end: 645 }
    ]);
    assert(chained.map(e => e.lane).join() === '0,1,2,0' && chained.map(e => e.laneCount).join() === '3,3,3,1',
      'Three overlapping events share separate lanes without narrowing the following event');

    const V = window.PlannerValidation;
    const valid = { title: ' Lab ', course: ' CPE 595 ', due_date: '2026-12-16', actual_hrs: '0' };
    const blank = V.assignment({ ...valid, title: ' ', course: '\t' });
    assert(blank.title && blank.course, 'Whitespace-only title and course receive field errors');
    assert(Object.keys(V.assignment(valid)).length === 0 && Object.keys(V.assignment({ ...valid, actual_hrs: '' })).length === 0, 'Zero and blank actual hours are valid');
    assert(['-1', '1001', 'Infinity', 'hello'].every(actual_hrs => V.assignment({ ...valid, actual_hrs }).actual_hrs)
      && V.assignment({ ...valid, actual_hrs: '' }, true).actual_hrs, 'Invalid, out-of-range, and incomplete hours are rejected');
    assert(V.commitment({ title: 'Lab', start_time: '', end_time: '10:00' }).start_time
      && V.commitment({ title: 'Lab', start_time: '10:00', end_time: '10:00' }).end_time
      && V.commitment({ title: 'Lab', start_time: '11:00', end_time: '10:00' }).end_time, 'Commitment requires valid times in chronological order');

    const tokens = new Map([['planner.token', 'student-a']]);
    Object.defineProperty(window, 'localStorage', { configurable: true, value: {
      getItem: key => tokens.get(key) ?? null,
      setItem: (key, value) => tokens.set(key, value),
      removeItem: key => tokens.delete(key)
    } });
    const repository = window.PlannerRepository;
    const response = (status, body) => ({ status, ok: status < 400, json: async () => body });
    const snapshot = { user: { id: 1 }, assignments: [], commitments: [], study_blocks: [], at_risk: [] };
    const calls = [];
    window.fetch = async (url, options) => {
      calls.push([url, options.method]);
      if (url.endsWith('/assignments')) return response(201, { ...valid, id: 12, actual_hrs: 0, ai_prediction_hrs: null });
      if (url.includes('/schedule/generate') && calls.length === 2) return response(503);
      return response(200, snapshot);
    };
    const saved = await repository.saveAssignment(valid);
    assert(saved.id === 12 && saved.ai_prediction_hrs === null && calls.length === 1, 'Assignment storage returns the actual saved record independently of scheduling');
    const generationError = await rejected(repository.regenerate());
    assert(generationError.message.includes('could not complete'), 'A failed rebuild is reported separately');
    await repository.regenerate();
    assert(calls.filter(([url]) => url.endsWith('/assignments')).length === 1, 'Retrying generation does not write the assignment again');
    const loaded = await repository.load();
    assert(loaded.personalization.factor === 1 && loaded.personalization.completed_count === 0, 'A planner without personalization falls back to no adjustment');
    assert(calls.at(-1)[0].endsWith('/planner') && calls.at(-1)[1] === 'GET', 'Read-only loading can recover the stored planner');

    window.fetch = async () => response(422, { detail: [{ loc: ['body', 'actual_hrs'], msg: 'Out of range' }] });
    const invalid = await rejected(repository.saveAssignment(valid));
    assert(invalid.fields.actual_hrs === 'Out of range', 'Backend validation errors retain their field names');
    window.fetch = async () => { throw new TypeError('offline'); };
    const network = await rejected(repository.load());
    assert(network.message.includes('Could not reach the server'), 'Offline requests receive actionable feedback');

    let finish;
    window.fetch = () => new Promise(resolve => { finish = resolve; });
    const oldRequest = repository.load();
    repository.logout();
    window.fetch = async () => response(200, { access_token: 'student-b' });
    await repository.login('student-b@example.edu', 'password');
    finish(response(401));
    assert(await rejected(oldRequest) instanceof repository.StaleSessionError && tokens.get('planner.token') === 'student-b',
      'An old unauthorized response cannot sign out the next user');
    window.fetch = () => new Promise(resolve => { finish = resolve; });
    const oldSuccess = repository.load();
    repository.logout();
    finish(response(200, snapshot));
    assert(await rejected(oldSuccess) instanceof repository.StaleSessionError, 'Successful responses from an old session are ignored');
    window.fetch = async () => response(200, { access_token: 'student-c' });
    await repository.login('student-c@example.edu', 'password');
    window.fetch = async () => response(401);
    assert(await rejected(repository.load()) instanceof repository.AuthError && !repository.isLoggedIn(), 'An expired current session clears its token');

    lines.push('\nAll checks passed.');
  } catch (error) { lines.push(`FAIL  ${error.message}`); }
  finally {
    window.fetch = originalFetch;
    if (storage) Object.defineProperty(window, 'localStorage', storage);
    else delete window.localStorage;
  }
  output.textContent = lines.join('\n');
})();
