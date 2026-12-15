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
    await repository.load();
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
