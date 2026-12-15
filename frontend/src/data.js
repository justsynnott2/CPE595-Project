/* PlannerRepository keeps writes separate from schedule generation. */
window.PlannerRepository = (() => {
  const D = window.PlannerDates;
  const TOKEN_KEY = 'planner.token';
  // Same server by default. Set window.PLANNER_API_BASE to use a different backend URL.
  const BASE = (window.PLANNER_API_BASE || '') + '/api';

  class AuthError extends Error { constructor(message) { super(message); this.name = 'AuthError'; } }
  class StaleSessionError extends Error {}
  class RequestError extends Error {
    constructor(message, { fields = {}, uncertain = false } = {}) {
      super(message);
      this.fields = fields;
      this.uncertain = uncertain;
    }
  }

  let sessionVersion = 0;
  let memoryToken = null;
  let useMemory = false;
  const getToken = () => {
    if (useMemory) return memoryToken;
    try { return localStorage.getItem(TOKEN_KEY); } catch { return memoryToken; }
  };
  const setToken = token => {
    sessionVersion++;
    memoryToken = token;
    try { token ? localStorage.setItem(TOKEN_KEY, token) : localStorage.removeItem(TOKEN_KEY); }
    catch { useMemory = true; return; }
    useMemory = false;
  };
  function session() {
    const version = sessionVersion;
    const token = getToken();
    return { token, check() {
      if (version !== sessionVersion || token !== getToken()) throw new StaleSessionError();
    } };
  }

  function responseError(body, status) {
    const detail = body?.detail;
    if (status >= 500) return new RequestError('The server could not complete the request. Try again shortly.', { uncertain: true });
    if (typeof detail === 'string') return new RequestError(detail);
    if (Array.isArray(detail) && detail.length) {
      const fields = Object.fromEntries(detail.filter(d => d.loc?.length > 1)
        .map(d => [d.loc.at(-1), String(d.msg || 'Check this value.').replace(/^Value error, /, '')]));
      const general = detail.filter(d => !d.loc || d.loc.length <= 1)
        .map(d => String(d.msg || '').replace(/^Value error, /, '')).filter(Boolean);
      return new RequestError(general.join(' ') || 'Check the highlighted fields and try again.', { fields });
    }
    return new RequestError(`The request failed (HTTP ${status}).`);
  }

  async function request(path, { method = 'GET', body, form, auth = true, context = session() } = {}) {
    context.check();
    const headers = {};
    if (auth) {
      const { token } = context;
      if (!token) throw new AuthError('Please log in.');
      headers.Authorization = `Bearer ${token}`;
    }
    let payload;
    if (form) payload = new URLSearchParams(form);
    else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 60000);
    try {
      const response = await fetch(BASE + path, { method, headers, body: payload, signal: controller.signal });
      context.check();
      if (response.status === 401 && auth) {
        setToken(null);
        throw new AuthError('Your session ended. Please log in again.');
      }
      if (response.status === 204) return null;
      const data = await response.json().catch(error => {
        if (controller.signal.aborted) throw error;
        return null;
      });
      context.check();
      if (!response.ok) throw responseError(data, response.status);
      if (data === null) throw new RequestError('The server returned an unreadable response.', { uncertain: true });
      return data;
    } catch (error) {
      if (error instanceof AuthError) throw error;
      context.check();
      if (error instanceof RequestError) throw error;
      throw new RequestError(controller.signal.aborted
        ? 'The server took too long to respond.'
        : 'Could not reach the server. Check your connection and try again.', { uncertain: true });
    } finally {
      clearTimeout(timeout);
    }
  }

  // The API sends times as HH:MM:SS; the views use HH:MM.
  const hhmm = t => String(t).slice(0, 5);
  const timed = item => ({ ...item, start_time: hhmm(item.start_time), end_time: hhmm(item.end_time) });
  function normalize(planner) {
    if (!planner?.user || !['assignments', 'commitments', 'study_blocks'].every(key => Array.isArray(planner[key]))) {
      throw new RequestError('The server returned an incomplete planner.');
    }
    return {
      ...planner,
      commitments: planner.commitments.map(timed),
      study_blocks: planner.study_blocks.map(timed),
      at_risk: Array.isArray(planner.at_risk) ? planner.at_risk : [],
      personalization: planner.personalization ?? { factor: 1, completed_count: 0, k: 1 }
    };
  }

  // Plan from the browser's local "now", so blocks never start in the past.
  function localNow() {
    const now = new Date();
    return `${D.key(now)}T${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  }
  const regenerate = async () => normalize(await request(`/schedule/generate?start=${encodeURIComponent(localNow())}`, { method: 'POST' }));

  function assignmentBody(a) {
    return {
      course: (a.course || '').trim(), title: (a.title || '').trim(), type: a.type, difficulty: a.difficulty,
      due_date: a.due_date, status: a.status, actual_hrs: a.actual_hrs === '' || a.actual_hrs === undefined ? null : a.actual_hrs
    };
  }

  async function authenticate(email, password, context) {
    const data = await request('/login', { method: 'POST', form: { username: email, password }, auth: false, context });
    context.check();
    if (typeof data.access_token !== 'string' || !data.access_token) throw new RequestError('The server did not return a sign-in token.');
    setToken(data.access_token);
  }

  return {
    AuthError,
    StaleSessionError,
    session,
    isLoggedIn: () => Boolean(getToken()),
    async login(email, password) {
      sessionVersion++;
      await authenticate(email, password, session());
    },
    async register(email, password) {
      sessionVersion++;
      const context = session();
      await request('/register', { method: 'POST', body: { email, password }, auth: false, context });
      try { await authenticate(email, password, context); }
      catch (error) {
        if (error instanceof StaleSessionError) throw error;
        throw Object.assign(new RequestError(`Account created. Sign in to continue. ${error.message}`), { accountCreated: true });
      }
    },
    logout() { setToken(null); },
    async load() { return normalize(await request('/planner')); },
    regenerate,
    async saveAssignment(a) {
      const saved = await request(a.id ? `/assignments/${a.id}` : '/assignments', {
        method: a.id ? 'PUT' : 'POST', body: assignmentBody(a)
      });
      if (!Number.isSafeInteger(saved.id)) throw new RequestError('The server did not confirm which assignment was saved.', { uncertain: true });
      return saved;
    },
    deleteAssignment(id) { return request(`/assignments/${id}`, { method: 'DELETE' }); },
    async saveCommitment(c) {
      const saved = await request('/commitments', { method: 'POST', body: c });
      if (!Number.isSafeInteger(saved.id)) throw new RequestError('The server did not confirm which commitment was saved.', { uncertain: true });
      return timed(saved);
    },
    deleteCommitment(id) { return request(`/commitments/${id}`, { method: 'DELETE' }); },
    async reset() { return normalize(await request('/sample-data', { method: 'POST' })); }
  };
})();
