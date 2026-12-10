/* PlannerRepository talks to the FastAPI backend. Views never call fetch directly.
   Every method resolves to the full planner snapshot:
   { user, assignments, commitments, study_blocks, at_risk } */
window.PlannerRepository = (() => {
  const D = window.PlannerDates;
  const TOKEN_KEY = 'planner.token';
  // Same server by default. Set window.PLANNER_API_BASE to use a different backend URL.
  const BASE = (window.PLANNER_API_BASE || '') + '/api';

  class AuthError extends Error { constructor(message) { super(message); this.name = 'AuthError'; } }

  const getToken = () => { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } };
  const setToken = token => { try { token ? localStorage.setItem(TOKEN_KEY, token) : localStorage.removeItem(TOKEN_KEY); } catch { /* private mode */ } };

  function errorMessage(body, status) {
    const detail = body && body.detail;
    if (typeof detail === 'string') return detail;
    if (Array.isArray(detail) && detail.length) {
      return detail.map(d => `${(d.loc || []).slice(-1)[0] || 'value'}: ${String(d.msg || '').replace(/^Value error, /, '')}`).join(' ');
    }
    return `The server returned an error (${status}).`;
  }

  async function request(path, { method = 'GET', body, form, auth = true } = {}) {
    const headers = {};
    if (auth) {
      const token = getToken();
      if (!token) throw new AuthError('Please log in.');
      headers.Authorization = `Bearer ${token}`;
    }
    let payload;
    if (form) payload = new URLSearchParams(form);
    else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
    let response;
    try { response = await fetch(BASE + path, { method, headers, body: payload }); }
    catch { throw new Error('Cannot reach the server. Check your connection and try again.'); }
    if (response.status === 204) return null;
    const data = await response.json().catch(() => null);
    if (response.status === 401 && auth) { setToken(null); throw new AuthError('Your session ended. Please log in again.'); }
    if (!response.ok) throw new Error(errorMessage(data, response.status));
    return data;
  }

  // The API sends times as HH:MM:SS; the views use HH:MM.
  const hhmm = t => String(t).slice(0, 5);
  function normalize(planner) {
    return {
      ...planner,
      commitments: planner.commitments.map(c => ({ ...c, start_time: hhmm(c.start_time), end_time: hhmm(c.end_time) })),
      study_blocks: planner.study_blocks.map(b => ({ ...b, start_time: hhmm(b.start_time), end_time: hhmm(b.end_time) })),
      at_risk: planner.at_risk || []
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

  return {
    AuthError,
    isLoggedIn: () => Boolean(getToken()),
    async login(email, password) {
      const data = await request('/login', { method: 'POST', form: { username: email, password }, auth: false });
      setToken(data.access_token);
    },
    async register(email, password) {
      await request('/register', { method: 'POST', body: { email, password }, auth: false });
      await this.login(email, password);
    },
    logout() { setToken(null); },
    load: regenerate,
    regenerate,
    async saveAssignment(a) {
      if (a.id) await request(`/assignments/${a.id}`, { method: 'PUT', body: assignmentBody(a) });
      else await request('/assignments', { method: 'POST', body: assignmentBody(a) });
      return regenerate();
    },
    async deleteAssignment(id) { await request(`/assignments/${id}`, { method: 'DELETE' }); return regenerate(); },
    async saveCommitment(c) { await request('/commitments', { method: 'POST', body: c }); return regenerate(); },
    async deleteCommitment(id) { await request(`/commitments/${id}`, { method: 'DELETE' }); return regenerate(); },
    async reset() { await request('/sample-data', { method: 'POST' }); return regenerate(); }
  };
})();
