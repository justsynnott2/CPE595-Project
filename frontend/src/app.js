(() => {
  const D = window.PlannerDates, repository = window.PlannerRepository, validation = window.PlannerValidation;
  const C = window.PlannerCalendar;
  const compactCalendar = window.matchMedia('(max-width: 1000px)');
  let calendarMode;
  const main = document.querySelector('main');
  const dialog = document.querySelector('#assignment-dialog');
  const form = document.querySelector('#assignment-form');
  const deleteDialog = document.querySelector('#delete-dialog');
  const commitmentDialog = document.querySelector('#commitment-dialog');
  const commitmentForm = document.querySelector('#commitment-form');
  const workspaceStatus = document.querySelector('#workspace-status');
  const state = { data: null, page: 'overview', week: D.monday(new Date()), search: '', status: '', course: '', analyticsCourse: '', selectedDate: null, pendingDelete: null, operation: null, loadError: '', scheduleError: '', schedulePending: false };
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const hours = n => `${Number(n.toFixed(2))}h`;
  const estimateHours = assignment => assignment.personalized_hrs ?? assignment.ai_prediction_hrs;
  const remainingHours = assignment => estimateHours(assignment) == null ? null :
    assignment.status === 'Done' ? 0 : Math.max(0, estimateHours(assignment) - (assignment.actual_hrs ?? 0));
  // How the personal factor reads in plain words. Null when it rounds to no change.
  function paceAdjustment() {
    const { factor } = state.data.personalization;
    const pct = Math.round(Math.abs(1 - factor) * 100);
    if (!pct) return null;
    return {
      row: `you usually need ${pct}% ${factor < 1 ? 'less' : 'more'} time`,
      summary: `Your estimates are ${pct}% ${factor < 1 ? 'lower' : 'higher'} than the model’s (×${factor.toFixed(2)})`
    };
  }
  // The scheduler reports "overdue" when no study day is left, which includes work due today.
  const overdueReason = risk => state.data.assignments.find(a => a.id === risk.assignment_id)?.due_date >= D.key(new Date())
    ? 'due today, with no study days left' : 'already past its deadline';
  const statuses = ['Not Started', 'In Progress', 'Done'];
  const statusClass = s => s === 'Done' ? 'done' : s === 'In Progress' ? 'progress' : 'not-started';
  const activeBlocks = () => state.data.study_blocks.filter(b => state.data.assignments.some(a => a.id === b.assignment_id && a.status !== 'Done'));
  const empty = (title, description) => `<div class="empty"><span aria-hidden="true">✳</span><h3>${title}</h3><p>${description}</p></div>`;
  let toastTimer;
  const toast = document.querySelector('#toast');
  const toastError = document.querySelector('#toast-error');
  function clearNotification() {
    clearTimeout(toastTimer);
    toast.classList.remove('visible');
    toast.textContent = '';
    toastError.textContent = '';
  }
  function notify(message, type = 'success') {
    clearNotification();
    toast.dataset.type = type;
    toast.setAttribute('aria-live', type === 'error' ? 'off' : 'polite');
    toast.textContent = message;
    if (type === 'error') toastError.textContent = message;
    toast.classList.add('visible');
    toastTimer = setTimeout(clearNotification, type === 'success' ? 4500 : 8500);
  }
  function heading(title, subtitle, action = '') { return `<div class="page-heading"><div><span class="eyebrow">YOUR SEMESTER, IN FOCUS</span><h1>${title}</h1><p>${subtitle}</p></div>${action}</div>`; }
  function weekControls() { return `<div class="week-controls"><button class="icon-button" data-week="-1" aria-label="Previous week">←</button><strong>${D.format(state.week)} – ${D.format(D.add(state.week, 6), { month: 'short', day: 'numeric', year: 'numeric' })}</strong><button class="icon-button" data-week="1" aria-label="Next week">→</button><button class="button secondary small" data-today>Today</button></div>`; }
  function stats() {
    const assignments = state.data.assignments, open = assignments.filter(a => a.status !== 'Done');
    const weekEnd = D.key(D.add(D.monday(new Date()), 6)), weekStart = D.key(D.monday(new Date()));
    const cards = [ ['Open assignments', open.length, 'A little progress goes a long way', '▤'], ['Due this week', open.filter(a => a.due_date >= weekStart && a.due_date <= weekEnd).length, 'Keep your next deadlines in sight', '↗'], ['Completed', assignments.filter(a => a.status === 'Done').length, 'One step closer to your goals', '✓'] ];
    return `<div class="stats">${cards.map(([label, value, note, icon]) => `<div class="stat"><div><span>${label}</span><strong>${value}</strong><small>${note}</small></div><span class="stat-icon" aria-hidden="true">${icon}</span></div>`).join('')}</div>`;
  }
  function overviewPage() {
    const now = new Date();
    const today = D.key(now);
    const lastDay = D.key(D.add(now, 6));
    const { assignments, user, at_risk: risks } = state.data;
    const active = assignments.filter(a => a.status !== 'Done');
    const overdue = active.filter(a => a.due_date < today);
    const completed = assignments.length - active.length;
    const completion = assignments.length ? Math.round(100 * completed / assignments.length) : 0;
    const upcoming = active.filter(a => a.due_date >= today)
      .sort((a, b) => a.due_date.localeCompare(b.due_date) || a.id - b.id);
    const estimated = active.filter(a => a.ai_prediction_hrs != null);
    const missing = active.length - estimated.length;
    const remaining = estimated.reduce((sum, a) => sum + remainingHours(a), 0);
    const cards = [
      ['Active assignments', active.length, '▤'],
      ['Due in the next 7 days', upcoming.filter(a => a.due_date <= lastDay).length, '↗'],
      ['Remaining estimated study time', missing && !estimated.length ? '—' : hours(remaining), '◷', missing ? `${missing} without an estimate` : ''],
      ['At-risk assignments', state.scheduleError || state.schedulePending ? '—' : risks.length, '!']
    ];
    const blocks = activeBlocks();
    const week = D.monday(now);
    const days = Array.from({ length: 7 }, (_, index) => {
      const date = D.add(week, index);
      const total = blocks.filter(block => block.date === D.key(date)).reduce((sum, block) => sum + D.duration(block), 0);
      return { label: D.format(date, { weekday: 'short' }), total };
    });
    const peak = Math.max(1, ...days.map(day => day.total));
    const currentTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const todaySessions = blocks.filter(block => block.date === today && block.end_time > currentTime)
      .sort((a, b) => a.start_time.localeCompare(b.start_time));
    const assignmentById = new Map(active.map(a => [a.id, a]));
    const assignmentLink = a => `<button class="assignment-title" data-edit="${a.id}">${escape(a.title)}</button><small class="muted">${escape(a.course)}</small>`;

    return heading('Overview', `Welcome, ${escape(user.email)}.`) +
      `<div class="stats overview-stats">${cards.map(([label, value, icon, note]) => `<div class="stat"><div><span>${label}</span><strong>${value}</strong>${note ? `<p class="overview-estimate-note">${note}</p>` : ''}</div><span class="stat-icon" aria-hidden="true">${icon}</span></div>`).join('')}</div>
      <div class="overview-grid">
        ${overdue.length ? `<section class="panel overview-panel overview-risk"><h2>Overdue assignments</h2><ul class="overview-list">${overdue.map(a => `<li><div>${assignmentLink(a)}</div><time class="overdue" datetime="${a.due_date}">${D.format(a.due_date)}</time></li>`).join('')}</ul></section>` : ''}
        <section class="panel overview-panel">
          <h2>Upcoming assignments</h2>
          ${upcoming.length ? `<ul class="overview-list">${upcoming.map(a => `<li><div>${assignmentLink(a)}</div><time datetime="${a.due_date}">${D.format(a.due_date)}</time></li>`).join('')}</ul>` : '<p class="muted">No upcoming assignments.</p>'}
        </section>
        <section class="panel overview-panel">
          <h2>Weekly study workload</h2>
          <p class="muted">${D.format(week)} – ${D.format(D.add(week, 6))} · Planned study hours</p>
          <ul class="workload-chart" aria-label="Planned study hours by day">
            ${days.map(day => `<li><span>${day.label}</span><span class="workload-track" aria-hidden="true"><span style="width: ${100 * day.total / peak}%"></span></span><strong>${hours(day.total)}</strong></li>`).join('')}
          </ul>
          ${days.every(day => day.total === 0) ? '<p class="muted">No study sessions scheduled this week.</p>' : ''}
        </section>
        <section class="panel overview-panel">
          <h2>Assignment completion</h2>
          ${assignments.length ? `<label class="overview-completion">${completed} of ${assignments.length} completed (${completion}%)<progress value="${completed}" max="${assignments.length}"></progress></label>` : '<p class="muted">Add an assignment to start tracking completion.</p>'}
        </section>
        <section class="panel overview-panel">
          <h2>Today's study sessions</h2>
          ${todaySessions.length ? `<ul class="overview-list">${todaySessions.map(block => `<li><div>${assignmentLink(assignmentById.get(block.assignment_id))}</div><span>${block.start_time}–${block.end_time}${block.start_time <= currentTime ? '<small>In progress</small>' : ''}</span></li>`).join('')}</ul>` : '<p class="muted">No study sessions left today.</p>'}
        </section>
        <section class="panel overview-panel overview-risk">
          <h2>At-risk assignments</h2>
          ${state.schedulePending ? '<p class="muted">Checking deadlines…</p>' : state.scheduleError ? '<p class="muted">Rebuild the schedule to check which deadlines are at risk.</p>' : risks.length ? `<ul class="overview-list">${risks.map(risk => `<li><button class="assignment-title" data-edit="${risk.assignment_id}">${escape(risk.title)}</button><span>${risk.reason === 'overdue' ? overdueReason(risk) : `${hours(risk.hours_short)} short`}</span></li>`).join('')}</ul>` : '<p class="muted">The scheduler flagged no assignments.</p>'}
        </section>
      </div>`;
  }
  function analyticsBar(value, peak, label, kind = '') {
    return `<div class="analytics-bar ${kind}"><span class="analytics-bar-label">${label}</span><span class="workload-track" aria-hidden="true"><span style="width: ${100 * value / peak}%"></span></span><strong>${kind === 'status-bar' ? value : hours(value)}</strong></div>`;
  }
  function analyticsPage() {
    const all = state.data.assignments;
    const courses = [...new Set(all.map(a => a.course))].sort((a, b) => a.localeCompare(b));
    if (!courses.includes(state.analyticsCourse)) state.analyticsCourse = '';
    const assignments = all.filter(a => !state.analyticsCourse || a.course === state.analyticsCourse);
    const completed = assignments.filter(a => a.status === 'Done');
    const validHours = value => Number.isFinite(value) && value >= 0;
    const pairs = completed.filter(a => validHours(a.ai_prediction_hrs) && validHours(a.actual_hrs))
      .sort((a, b) => a.due_date.localeCompare(b.due_date) || a.id - b.id);
    const totals = { predicted: 0, actual: 0, absoluteError: 0 };
    let comparisonPeak = 0;
    for (const a of pairs) {
      totals.predicted += a.ai_prediction_hrs;
      totals.actual += a.actual_hrs;
      totals.absoluteError += Math.abs(a.ai_prediction_hrs - a.actual_hrs);
      comparisonPeak = Math.max(comparisonPeak, a.ai_prediction_hrs, a.actual_hrs);
    }
    const count = pairs.length;
    const adjustedFrom = state.data.personalization.completed_count;
    const pace = paceAdjustment();
    const mae = count ? hours(totals.absoluteError / count) : '—';
    const bias = count ? (totals.predicted - totals.actual) / count : 0;
    const tendency = hours(Math.abs(bias)) === '0h' ? 'Predicted and actual hours were equal on average to two decimal places.' :
      `The model ${bias > 0 ? 'overestimated' : 'underestimated'} your study time by ${hours(Math.abs(bias))} per assignment on average.`;
    const byCourse = new Map();
    const completion = new Map(statuses.map(status => [status, 0]));
    for (const a of assignments) {
      completion.set(a.status, completion.get(a.status) + 1);
      if (validHours(a.actual_hrs)) byCourse.set(a.course, (byCourse.get(a.course) ?? 0) + a.actual_hrs);
    }
    const courseTotals = [...byCourse].sort(([nameA, totalA], [nameB, totalB]) => totalB - totalA || nameA.localeCompare(nameB));
    const coursePeak = courseTotals[0]?.[1] || 1;
    const stats = [
      ['AI-predicted study time', count ? hours(totals.predicted) : '—', 'Evaluated assignments'],
      ['Actual study time', count ? hours(totals.actual) : '—', 'Evaluated assignments'],
      ['Completed assignments', completed.length],
      ['Personal mean absolute error', mae]
    ];
    const courseFilter = `<label class="analytics-filter" for="analytics-course">Course<select id="analytics-course"><option value="">All courses</option>${courses.map(course => `<option value="${escape(course)}"${course === state.analyticsCourse ? ' selected' : ''}>${escape(course)}</option>`).join('')}</select></label>`;
    return heading('Analytics', 'Compare AI study-time estimates with the hours you’ve logged.', courseFilter) +
      `<div class="stats overview-stats analytics-stats">${stats.map(([label, value, scope]) => `<div class="stat"><div><span>${label}</span><strong>${value}</strong>${scope ? `<small>${scope}</small>` : ''}</div></div>`).join('')}</div>
      <div class="overview-grid">
        <section class="panel overview-panel analytics-wide">
          <h2>Predicted vs. actual study time</h2>
          ${count ? `<p class="muted">Completed assignments with both values recorded. Bars share the same scale.</p>
          <ul class="analytics-comparison">${pairs.map(a => `<li><div><button class="assignment-title" data-edit="${a.id}">${escape(a.title)}</button><small class="muted">${escape(a.course)}</small></div>
            ${analyticsBar(a.ai_prediction_hrs, comparisonPeak || 1, 'Predicted', 'predicted')}
            ${analyticsBar(a.actual_hrs, comparisonPeak || 1, 'Actual')}</li>`).join('')}</ul>` : '<p class="muted">Complete an assignment with an AI estimate and log its actual hours to see a comparison.</p>'}
        </section>
        <section class="panel overview-panel">
          <h2>Actual study time by course</h2>
          ${courseTotals.length ? `<p class="muted">Includes logged hours from assignments in every status.</p><ul class="analytics-bars">${courseTotals.map(([course, total]) => `<li>${analyticsBar(total, coursePeak, escape(course))}</li>`).join('')}</ul>` : '<p class="muted">No study hours recorded for the selected courses.</p>'}
        </section>
        <section class="panel overview-panel">
          <h2>Assignment status breakdown</h2>
          ${assignments.length ? `<ul class="analytics-bars">${statuses.map(status => `<li>${analyticsBar(completion.get(status), assignments.length, status, 'status-bar')}</li>`).join('')}</ul>` : '<p class="muted">No assignments for the selected courses.</p>'}
        </section>
        <section class="panel overview-panel analytics-wide">
          <h2>Personal adjustment</h2>
          <p>${adjustedFrom ? pace ? `${pace.summary}, based on ${adjustedFrom} completed ${adjustedFrom === 1 ? 'assignment' : 'assignments'}. New estimates are scaled to your pace.` : 'Your logged hours match the model’s estimates, so no adjustment is applied yet.' : 'The adjustment starts after your first completed assignment with logged hours.'}</p>
        </section>
        <section class="panel overview-panel analytics-wide analytics-insights">
          <h2>Prediction insights</h2>
          <p><strong>${count} of ${completed.length} completed assignments evaluated.</strong> Evaluation includes assignments with both a prediction and logged hours.</p>
          <p>${count ? `Your predictions differed from logged study time by ${mae} per assignment on average (MAE). ${tendency}` : 'Personal prediction error and bias are unavailable until there is a completed assignment with both values.'}</p>
          <p class="muted">These figures measure predictions against your logged hours. The model’s training and test metrics come from its original synthetic dataset. Predicted hours here are the model’s original estimates, before your personal adjustment.</p>
        </section>
      </div>`;
  }
  function modelPage() {
    // Held-out test metrics from ml/models/model_meta.json, rounded to three decimals.
    // Cross-checked against the selected log_linear row in ml/models/results.csv.
    const metrics = [
      ['R² score', '0.837', 'The model explains about 84% of the variation in study hours on the synthetic test set. A score of 1 means a perfect fit.'],
      ['Mean absolute error (MAE)', '1.668 hours', 'The average size of the gap between a prediction and the simulated study time, regardless of which is larger.'],
      ['Root mean squared error (RMSE)', '3.041 hours', 'A measure of prediction error that gives larger misses more weight.']
    ];
    return heading('About the AI Model', 'How assignment details turn into a study-time estimate and a schedule.') +
      `<div class="overview-grid model-grid">
        <section class="panel overview-panel">
          <h2>Study-time prediction model</h2>
          <dl class="model-facts">
            <div><dt>Name and type</dt><dd><code>log_linear</code> · Log-linear regression</dd></div>
            <div><dt>Machine learning framework</dt><dd>scikit-learn</dd></div>
            <div><dt>Inputs</dt><dd>Course, assignment type, and difficulty</dd></div>
            <div><dt>Output</dt><dd>Estimated total study hours for one assignment, rounded to the nearest quarter hour with a quarter-hour minimum</dd></div>
          </dl>
          <p>Machine learning lets the planner estimate a starting workload from patterns across assignment categories. This model learns those patterns on a logarithmic scale and converts its estimate back to hours.</p>
        </section>
        <section class="panel overview-panel">
          <h2>Training data</h2>
          <p>The checked-in dataset contains 1,373 simulated assignments for 50 synthetic students. The generator varies study time by course, assignment type, difficulty, and simulated student pace, with some random variation.</p>
          <p>Training and testing used separate groups of students. The training script held out 20% of simulated students for the test set.</p>
        </section>
        <section class="panel overview-panel model-wide">
          <h2>Model performance on the synthetic test set</h2>
          <dl class="model-metrics">
            ${metrics.map(([label, score, description]) => `<div><dt>${label}</dt><dd><strong>${score}</strong><p>${description}</p></dd></div>`).join('')}
          </dl>
          <p class="muted">Source: <code>ml/models/model_meta.json</code>, rounded to three decimals and checked against the selected <code>log_linear</code> row in <code>ml/models/results.csv</code>. These are test-set scores for the checked-in model.</p>
        </section>
        <section class="panel overview-panel model-wide">
          <h2>From assignment to study schedule</h2>
          <ol class="model-flow">
            <li><h3>Assignment inputs</h3><p>Course, assignment type, and difficulty.</p></li>
            <li><h3>Preprocessing</h3><p>Convert each category into numeric indicators the model can read.</p></li>
            <li><h3>ML prediction</h3><p>Estimate the total hours the assignment will take.</p></li>
            <li><h3>Scheduling algorithm</h3><p>Use the estimate minus logged hours. Fit the remaining work around commitments, giving earlier deadlines priority.</p></li>
            <li><h3>Your study schedule</h3><p>See dated study sessions and warnings when work won’t fit before a deadline.</p></li>
          </ol>
          <p>The model estimates <strong>how much time</strong> an assignment may take. The scheduler applies rules to decide <strong>when to study</strong>, using your deadlines, weekly commitments, and progress.</p>
        </section>
        <section class="panel overview-panel model-wide">
          <h2>Model limitations</h2>
          <ul class="model-limitations">
            <li>The model learned from simulated data and was evaluated on simulated data. Its test scores describe performance on that dataset. Real study times can differ.</li>
            <li>Use predictions as starting estimates. Your pace and the demands of an individual assignment can change how much time you need.</li>
            <li>Logging actual hours updates scheduling and your <a href="#analytics">personal analytics</a>. The planner also compares the model’s estimates with your logged hours on completed assignments and scales your estimates to your pace, between half and double the model’s value. The saved model itself does not change.</li>
            <li>Personal analytics compare predictions with your logged time on completed assignments that have both values. The test metrics above summarize the original synthetic evaluation.</li>
          </ul>
        </section>
      </div>`;
  }
  function studyProgress(a) {
    const base = a.ai_prediction_hrs;
    const done = a.status === 'Done'; // finished work is judged against the original model estimate
    const predicted = done ? base : estimateHours(a);
    const logged = a.actual_hrs;
    const remaining = remainingHours(a);
    const pace = predicted !== base ? paceAdjustment() : null;
    const over = predicted != null && logged != null && logged > predicted;
    return `<div class="study-progress">
      <dl>
        <div><dt>${done ? 'AI predicted' : 'Your estimate'}</dt><dd>${predicted == null ? 'Unavailable' : hours(predicted)}</dd></div>
        <div><dt>Logged</dt><dd>${logged == null ? 'Not recorded' : hours(logged)}</dd></div>
        <div><dt>Est. remaining</dt><dd>${remaining == null ? 'Unavailable' : hours(remaining)}</dd></div>
      </dl>
      ${pace ? `<small>Typical: ${hours(base)} · ${pace.row}</small>` : ''}
      ${predicted > 0 ? `<progress value="${Math.min(logged ?? 0, predicted)}" max="${predicted}" aria-label="Logged study hours against ${done ? 'AI prediction' : 'your estimate'} for ${escape(a.title)}" aria-valuetext="${logged == null ? 'No hours recorded' : `${hours(logged)} logged of ${hours(predicted)} ${done ? 'predicted' : 'estimated'}`}"></progress>` : ''}
      ${over ? `<small>${hours(logged - predicted)} over estimate</small>` : ''}
      <button type="button" class="link-button" data-log-hours="${a.id}" aria-label="Update study hours for ${escape(a.title)}">Update hours</button>
    </div>`;
  }
  function assignmentRows() {
    const filtered = state.data.assignments.filter(a => (!state.search || `${a.title} ${a.course}`.toLowerCase().includes(state.search.toLowerCase())) && (!state.status || a.status === state.status) && (!state.course || a.course === state.course)).sort((a, b) => a.due_date.localeCompare(b.due_date) || a.id - b.id);
    if (!filtered.length) return empty(state.data.assignments.length ? 'No matching assignments.' : 'No assignments yet.', state.data.assignments.length ? 'No assignments match your filters. Try another search or clear the filters.' : 'Add your first assignment to start planning your week.');
    return `<div class="table-scroll"><table><thead><tr><th>Assignment</th><th>Due date</th><th>Difficulty</th><th>Study progress</th><th>Status</th><th><span class="sr-only">Actions</span></th></tr></thead><tbody>${filtered.map(a => {
      const overdue = a.status !== 'Done' && a.due_date < D.key(new Date());
      return `<tr><td><button class="assignment-title" data-edit="${a.id}">${escape(a.title)}</button><div class="assignment-meta"><span class="course-tag">${escape(a.course)}</span><span>${escape(a.type)}</span></div></td><td><span class="${overdue ? 'overdue' : ''}">${D.format(a.due_date, { month: 'short', day: 'numeric', year: 'numeric' })}</span>${overdue ? '<small class="overdue">Overdue</small>' : ''}</td><td><span class="difficulty ${a.difficulty.toLowerCase()}"><i></i>${a.difficulty}</span></td><td>${studyProgress(a)}</td><td><label class="sr-only" for="status-${a.id}">Status for ${escape(a.title)}</label><select id="status-${a.id}" class="status-select ${statusClass(a.status)}" data-status-id="${a.id}">${statuses.map(s => `<option${s === a.status ? ' selected' : ''}>${s}</option>`).join('')}</select></td><td><div class="row-actions"><button class="icon-button" data-edit="${a.id}" aria-label="Edit ${escape(a.title)}">✎</button><button class="icon-button delete-action" data-delete="${a.id}" aria-label="Delete ${escape(a.title)}">×</button></div></td></tr>`;
    }).join('')}</tbody></table></div>`;
  }
  function assignmentsPage() {
    return heading('Small steps. Big progress.', 'Everything on your plate, with a little more perspective.', '<button class="button primary" data-new>＋ New assignment</button>') + stats() + `<section class="panel"><div class="panel-heading"><div><h2>Your assignments <span class="count">${state.data.assignments.length}</span></h2><p>Plan the work. Make space for everything else.</p></div></div><div class="filters"><label class="search"><span aria-hidden="true">⌕</span><input id="search" placeholder="Search assignments or courses" aria-label="Search assignments or courses" value="${escape(state.search)}"></label><select id="course-filter" aria-label="Filter by course"><option value="">All courses</option>${[...new Set(state.data.assignments.map(a => a.course))].sort().map(c => `<option value="${escape(c)}"${c === state.course ? ' selected' : ''}>${escape(c)}</option>`).join('')}</select><select id="status-filter" aria-label="Filter by status"><option value="">All statuses</option>${statuses.map(s => `<option${s === state.status ? ' selected' : ''}>${s}</option>`).join('')}</select><button class="button subtle small" data-clear>Clear</button></div><div id="assignment-results">${assignmentRows()}</div><div class="panel-foot">Sorted by due date <span>Study-time estimates come from our machine-learning model, trained on course, type, and difficulty.</span></div></section><div class="tip"><span aria-hidden="true">✦</span><div><strong>A plan that leaves room to breathe.</strong><p>See how your deadlines and study sessions fit together in the weekly calendar.</p></div><a href="#calendar">View calendar →</a></div>`;
  }
  function eventsFor(date) {
    const key = D.key(date), day = (date.getDay() + 6) % 7;
    const today = D.key(new Date());
    const deadline = key < today ? 'Overdue' : key === today ? 'Due today' : 'Upcoming deadline';
    return [
      ...state.data.assignments.filter(a => a.due_date === key).map(a => ({ kind: 'deadline', title: a.title, subtitle: `${a.course} · ${a.status === 'Done' ? 'Completed' : deadline}`, id: a.id, time: '' })),
      ...state.data.commitments.filter(c => c.day_of_week === day).map(c => timedEvent(c, 'commitment', c.title, 'Weekly commitment')),
      ...activeBlocks().filter(b => b.date === key).map(b => {
        const a = state.data.assignments.find(a => a.id === b.assignment_id);
        return timedEvent(b, 'study', a.title, `${a.course} · Study session`, a.id);
      })
    ].sort((a, b) => (a.start ?? -1) - (b.start ?? -1));
  }
  function timedEvent(item, kind, title, subtitle, id) {
    return { kind, title, subtitle, id, start: C.minutes(item.start_time), end: C.minutes(item.end_time), time: `${item.start_time}–${item.end_time}` };
  }
  function eventCard(event) { return `<${event.id ? 'button' : 'div'} class="calendar-event ${event.kind}" ${event.id ? `data-edit="${event.id}"` : ''}><span class="event-kind">${event.kind === 'deadline' ? 'DEADLINE' : event.kind === 'study' ? 'STUDY' : 'COMMITMENT'}</span>${event.time ? `<span class="event-time">${event.time}</span>` : ''}<strong>${escape(event.title)}</strong><small>${escape(event.subtitle)}</small></${event.id ? 'button' : 'div'}>`; }
  function dayHeading(day) {
    return `<button class="day-heading ${day.key === state.selectedDate ? 'selected' : ''}" data-day="${day.key}" aria-label="${escape(D.format(day.date, { weekday: 'long', month: 'long', day: 'numeric' }))}" aria-pressed="${day.key === state.selectedDate}" ${day.today ? 'aria-current="date"' : ''}><span>${D.format(day.date, { weekday: 'short' })}</span><strong>${day.date.getDate()}</strong>${day.today ? '<small>Today</small>' : ''}</button>`;
  }
  function agendaWeek(days) {
    return `<div class="week-grid">${days.map(day => `<section class="day-column ${day.today ? 'today' : ''}">${dayHeading(day)}<div class="day-events">${day.events.length ? day.events.map(eventCard).join('') : '<p class="free-day">No events</p>'}</div></section>`).join('')}</div>`;
  }
  function hourlyWeek(days, now) {
    const minute = C.minutesNow(now);
    const range = C.timeRange(days.flatMap(day => day.events), days.some(day => day.today) ? minute : null);
    const hoursShown = (range.end - range.start) / 60;
    const columns = days.map(day => ({ ...day, lanes: C.lanes(day.events) }));
    const template = columns.map(day => `minmax(${Math.max(108, ...day.lanes.map(event => event.laneCount * 96))}px, 1fr)`).join(' ');
    const todayClass = day => day.today ? ' timeline-today' : '';
    const ticks = Array.from({ length: hoursShown }, (_, index) => `<div class="timeline-hour">${C.timeLabel(range.start + index * 60)}</div>`).join('');
    return `<div class="calendar-scroll" role="region" aria-label="Hourly weekly calendar" tabindex="0">
      <div class="timeline-grid" style="--timeline-columns: 3.5rem ${template}">
        <div class="timeline-heading-label">Time</div>
        ${columns.map(day => `<div class="timeline-heading${todayClass(day)}">${dayHeading(day)}</div>`).join('')}
        <div class="timeline-all-day-label">All day</div>
        ${columns.map(day => `<div class="timeline-all-day${todayClass(day)}">${day.events.filter(event => event.kind === 'deadline').map(eventCard).join('')}</div>`).join('')}
        <div class="timeline-hours">${ticks}</div>
        ${columns.map(day => `<div class="timeline-day${todayClass(day)}" aria-label="${escape(D.format(day.date, { weekday: 'long' }))}">
          ${day.lanes.map(event => timelineEvent(event, day, range)).join('')}
          ${day.today ? `<div class="current-time" data-time-line data-start="${range.start}" data-end="${range.end}" data-date="${day.key}" style="top:${C.position({ start: minute, end: minute }, range).top}%"><span>${C.timeLabel(minute)}</span></div>` : ''}
        </div>`).join('')}
      </div></div>`;
  }
  function timelineEvent(event, day, range) {
    const { top, height } = C.position(event, range);
    const label = escape(`${event.title} · ${event.time} · ${event.subtitle}`);
    return `<button type="button" class="calendar-event timeline-event ${event.kind}${event.end - event.start <= 30 ? ' timeline-short' : ''}" style="top:${top}%;height:${height}%;left:${100 * event.lane / event.laneCount}%;width:${100 / event.laneCount}%" ${event.id ? `data-edit="${event.id}"` : `data-calendar-details="${day.key}"`} aria-label="${label}" title="${label}"><strong>${escape(event.title)}</strong><span class="event-time">${event.time}</span></button>`;
  }
  function calendarPage() {
    const now = new Date(), today = D.key(now);
    const days = C.weekDays(state.week).map(date => ({ date, key: D.key(date), today: D.key(date) === today, events: eventsFor(date) }));
    const selected = days.find(day => day.key === state.selectedDate);
    const mode = calendarMode ?? (compactCalendar.matches ? 'agenda' : 'hourly');
    const modeButtons = `<div class="calendar-toggle" role="group" aria-label="Calendar view">${['hourly', 'agenda'].map(view => `<button type="button" class="button secondary small" data-calendar-view="${view}" aria-pressed="${mode === view}">${view === 'hourly' ? 'Hourly' : 'Agenda'}</button>`).join('')}</div>`;
    const dayAgenda = selected ? `<section id="calendar-day-agenda" class="panel day-agenda" tabindex="-1"><div class="panel-heading"><h2>${D.format(selected.date, { weekday: 'long', month: 'long', day: 'numeric' })}</h2></div><div class="agenda-events">${selected.events.map(eventCard).join('') || empty('Nothing planned.', 'This day has no deadlines, commitments, or study sessions.')}</div></section>` : '';
    return heading('Your week, at a glance.', 'Deadlines, commitments, and time to focus — all in one place.') +
      `<section class="panel calendar-panel calendar-panel-v2"><div class="calendar-toolbar">${weekControls()}${modeButtons}<div class="legend"><span class="deadline">Deadlines</span><span class="commitment">Commitments</span><span class="study">Study sessions</span></div></div><p class="calendar-hint">Select a date for full event details. Select a deadline or study session to edit its assignment.</p>${mode === 'hourly' ? hourlyWeek(days, now) : agendaWeek(days)}</section>${dayAgenda}${commitmentsPanel()}`;
  }
  function commitmentsPanel() {
    const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
    const items = state.data.commitments.map(c => `<li><span><strong>${escape(c.title)}</strong><br><span class="muted">${days[c.day_of_week]} · ${c.start_time}–${c.end_time}</span></span><button class="icon-button delete-action" data-delete-commitment="${c.id}" aria-label="Delete ${escape(c.title)}">×</button></li>`).join('');
    return `<section class="panel day-agenda"><div class="panel-heading"><div><h2>Weekly commitments <span class="count">${state.data.commitments.length}</span></h2><p>Classes, work, and other fixed times. Study sessions are planned around them.</p></div><button class="button secondary small" data-new-commitment>＋ Add commitment</button></div>${items ? `<ul class="commitment-list">${items}</ul>` : `<p class="calendar-hint">No commitments yet.</p>`}</section>`;
  }
  function atRiskNote() {
    if (state.scheduleError || state.schedulePending) return '';
    const list = state.data.at_risk || [];
    if (!list.length) return '';
    return `<div class="at-risk" role="alert"><strong>Heads up: ${list.some(r => r.reason === 'overdue') ? 'some deadlines need your attention' : 'not enough free time before some deadlines'}.</strong><ul>${list.map(r => r.reason === 'overdue' ? `<li>${escape(r.title)}: ${overdueReason(r)}.</li>` : `<li>${escape(r.title)}: ${hours(r.hours_scheduled)} planned, ${hours(r.hours_short)} short. Start earlier, free up time, or lower the workload.</li>`).join('')}</ul></div>`;
  }
  function missingEstimateNote() {
    const count = state.data.assignments.filter(a => a.status !== 'Done' && a.ai_prediction_hrs == null).length;
    if (!count) return '';
    return `<p class="schedule-disclaimer">${count} unfinished ${count === 1 ? 'assignment has' : 'assignments have'} no AI estimate. The scheduler needs an estimate to plan study sessions.</p>`;
  }
  function schedulePage() {
    const start = D.key(state.week), end = D.key(D.add(state.week, 6));
    const blocks = activeBlocks().filter(b => b.date >= start && b.date <= end).sort((a, b) => a.date.localeCompare(b.date) || a.start_time.localeCompare(b.start_time));
    const groups = [...new Set(blocks.map(b => b.date))];
    return heading('A little focus goes a long way.', 'Your study sessions, planned automatically from AI time estimates.', '<button class="button primary" data-regenerate>↻ Rebuild schedule</button>') + `<div class="schedule-banner"><span class="banner-icon" aria-hidden="true">✳</span><div><span class="eyebrow">YOUR FOCUS PLAN</span><h2>${hours(blocks.reduce((sum, b) => sum + D.duration(b), 0))} of planned study time</h2><p>${blocks.length} sessions this week. Take it one block at a time.</p></div><span class="sample-label">Auto-generated</span></div><section class="panel schedule-panel"><div class="calendar-toolbar">${weekControls()}<span class="muted">Grouped by date</span></div><div class="schedule-disclaimer">The planner takes each assignment's AI estimate (minus hours you've logged), then fills your free time earliest-deadline-first, from 9:00 to 22:00, at most 4 hours a day, with breaks, and finishing the day before each deadline. It updates every time you change an assignment or commitment.</div>${missingEstimateNote()}${atRiskNote()}${groups.length ? groups.map(date => `<section class="schedule-day"><div class="schedule-date"><span>${D.format(date, { weekday: 'short' })}</span><strong>${D.parse(date).getDate()}</strong><small>${D.format(date, { month: 'short' })}</small></div><div class="schedule-blocks">${blocks.filter(b => b.date === date).map(b => { const a = state.data.assignments.find(a => a.id === b.assignment_id); return `<article class="study-block"><div class="block-time"><strong>${b.start_time} – ${b.end_time}</strong><span>${hours(D.duration(b))} focus session</span></div><div class="block-detail"><span class="course-tag">${escape(a.course)}</span><h3>${escape(a.title)}</h3><p>Due ${D.format(a.due_date)} · ${escape(a.type)}</p></div><button class="button secondary small" data-edit="${a.id}">View assignment</button></article>`; }).join('')}</div></section>`).join('') : empty('No study sessions this week.', 'Browse another week or check Assignments for unfinished work with an AI estimate.')}</section>`;
  }
  const pages = {
    overview: { label: 'Overview', view: overviewPage },
    assignments: { label: 'Assignments', view: assignmentsPage },
    calendar: { label: 'Calendar', view: calendarPage },
    schedule: { label: 'Study Schedule', view: schedulePage },
    analytics: { label: 'Analytics', view: analyticsPage },
    'ai-model': { label: 'About the AI Model', view: modelPage }
  };
  function render() {
    document.querySelectorAll('[data-page]').forEach(a => { const active = a.dataset.page === state.page; a.classList.toggle('active', active); if (active) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    const page = pages[state.page];
    document.querySelector('#breadcrumb').textContent = page.label;
    const loadNotice = state.loadError ? `<section class="panel request-notice"><h2>${state.data ? 'Your planner needs a refresh' : 'We couldn’t load your planner'}</h2><p>${escape(state.loadError)}</p><button class="button primary" data-retry>Try loading again</button>${state.data ? '' : ' <button class="button secondary" data-logout>Log out</button>'}</section>` : '';
    if (!state.data) { main.innerHTML = loadNotice; return; }
    const scheduleNotice = state.scheduleError ? `<section class="panel request-notice"><h2>Schedule needs a rebuild</h2><p>${escape(state.scheduleError)} The displayed sessions may be out of date.</p><button class="button secondary" data-regenerate>Retry schedule rebuild</button></section>` : '';
    const calendarScroll = main.querySelector('.calendar-scroll')?.scrollLeft;
    main.innerHTML = loadNotice + scheduleNotice + page.view() + `<div class="demo-tools"><button class="button subtle small" data-reset>Load sample semester</button><button class="button subtle small mobile-logout" data-logout>Log out</button></div>`;
    const scroller = main.querySelector('.calendar-scroll');
    if (scroller && calendarScroll) scroller.scrollLeft = calendarScroll;
  }

  function endOperation(operation) {
    if (state.operation !== operation) return;
    operation.restore();
    state.operation = null;
    main.setAttribute('aria-busy', 'false');
    workspaceStatus.hidden = true;
    workspaceStatus.textContent = '';
  }

  async function operate(progress, task, { button, modal, onError } = {}) {
    if (state.operation) return;
    const context = repository.session();
    const buttonText = button?.textContent;
    const closeButtons = [...(modal?.querySelectorAll('[data-close], [data-close-commitment], [value="cancel"]') ?? [])];
    const operation = {
      check() {
        context.check();
        if (state.operation !== operation) throw new repository.StaleSessionError();
      },
      restore() {
        if (button) { button.disabled = false; button.textContent = buttonText; }
        closeButtons.forEach(control => { control.disabled = false; });
      }
    };
    state.operation = operation;
    if (button) { button.disabled = true; button.textContent = progress; }
    closeButtons.forEach(control => { control.disabled = true; });
    workspaceStatus.hidden = false;
    workspaceStatus.textContent = progress;
    main.setAttribute('aria-busy', 'true');
    try { await task(operation); }
    catch (error) {
      if (state.operation !== operation || error instanceof repository.StaleSessionError) return;
      if (!authFailed(error)) {
        if (onError) onError(error);
        else notify(error.message, 'error');
      }
    } finally {
      endOperation(operation);
    }
  }

  async function regenerate(operation) {
    state.schedulePending = true;
    state.scheduleError = '';
    render();
    try {
      const planner = await repository.regenerate();
      operation.check();
      state.data = planner;
      state.scheduleError = '';
    } catch (error) {
      if (error instanceof repository.AuthError || error instanceof repository.StaleSessionError) throw error;
      operation.check();
      state.scheduleError = error.message;
    }
    state.schedulePending = false;
    render();
    return !state.scheduleError;
  }

  async function load() {
    return operate('Loading your planner…', async operation => {
      const planner = await repository.load();
      operation.check();
      state.data = planner;
      state.loadError = '';
      workspaceStatus.textContent = 'Rebuilding schedule…';
      showUser();
      const rebuilt = await regenerate(operation);
      operation.check();
      if (!rebuilt) notify('Planner loaded. The schedule could not be rebuilt.', 'warning');
    }, { onError(error) { state.loadError = error.message; render(); notify(error.message, 'error'); } });
  }
  function openForm(id, focusHours = false) {
    form.reset();
    const a = state.data.assignments.find(a => a.id === id);
    document.querySelector('#form-title').textContent = a ? 'Edit assignment' : 'New assignment';
    form.elements.id.value = a?.id ?? '';
    ['title', 'course', 'type', 'difficulty', 'due_date', 'status', 'actual_hrs'].forEach(k => { if (a) form.elements[k].value = a[k] ?? ''; });
    if (!a) form.elements.due_date.value = D.key(new Date());
    clearFormErrors(form, '#form-error');
    dialog.showModal();
    if (focusHours) form.elements.actual_hrs.focus();
  }
  function route() {
    const requested = location.hash.slice(1);
    state.page = Object.hasOwn(pages, requested) ? requested : 'overview';
    render();
  }
  window.addEventListener('hashchange', route);
  compactCalendar.addEventListener('change', () => { if (state.page === 'calendar' && !calendarMode) render(); });
  setInterval(() => {
    if (state.page !== 'calendar' || !main.querySelector('.calendar-scroll')) return;
    const now = new Date(), today = D.key(now);
    const marker = main.querySelector('[data-time-line]');
    if (!marker && D.key(state.week) !== D.key(D.monday(now))) return;
    const minute = C.minutesNow(now);
    const range = { start: Number(marker?.dataset.start), end: Number(marker?.dataset.end) };
    if (marker?.dataset.date !== today || minute < range.start || minute >= range.end) { render(); return; }
    marker.style.top = `${C.position({ start: minute, end: minute }, range).top}%`;
    marker.firstElementChild.textContent = C.timeLabel(minute);
  }, 15000);
  main.addEventListener('click', async event => {
    const target = event.target.closest('button');
    if (!target) return;
    if (target.hasAttribute('data-logout')) { logout(); return; }
    if (state.operation) return;
    if (target.hasAttribute('data-new')) openForm();
    if (target.hasAttribute('data-edit')) openForm(Number(target.dataset.edit));
    if (target.hasAttribute('data-log-hours')) openForm(Number(target.dataset.logHours), true);
    if (target.hasAttribute('data-delete')) { state.pendingDelete = Number(target.dataset.delete); const a = state.data.assignments.find(a => a.id === state.pendingDelete); document.querySelector('#delete-description').textContent = a.title; document.querySelector('#delete-error').textContent = ''; deleteDialog.showModal(); }
    if (target.hasAttribute('data-week')) {
      state.week = C.moveWeek(state.week, Number(target.dataset.week));
      state.selectedDate = null;
      render();
      main.querySelector(`[data-week="${target.dataset.week}"]`)?.focus();
    }
    if (target.hasAttribute('data-today')) {
      const now = new Date();
      state.week = D.monday(now); state.selectedDate = D.key(now);
      render();
      main.querySelector('[data-today]')?.focus();
    }
    if (target.hasAttribute('data-calendar-view')) {
      calendarMode = target.dataset.calendarView;
      render();
      main.querySelector(`[data-calendar-view="${calendarMode}"]`)?.focus();
    }
    if (target.hasAttribute('data-day') || target.hasAttribute('data-calendar-details')) {
      state.selectedDate = target.dataset.day ?? target.dataset.calendarDetails;
      render();
      if (target.hasAttribute('data-calendar-details')) main.querySelector('#calendar-day-agenda')?.focus();
      else main.querySelector(`[data-day="${state.selectedDate}"]`)?.focus();
    }
    if (target.hasAttribute('data-clear')) { state.search = ''; state.status = ''; state.course = ''; render(); }
    if (target.hasAttribute('data-retry')) await load();
    if (target.hasAttribute('data-new-commitment')) openCommitmentForm();
    if (target.hasAttribute('data-delete-commitment') && window.confirm('Delete this weekly commitment?')) {
      const id = Number(target.dataset.deleteCommitment);
      await mutate({
        write: () => repository.deleteCommitment(id), apply: () => removeRecord('commitments', id),
        message: 'Commitment deleted.', button: target
      });
    }
    if (target.hasAttribute('data-regenerate') && !state.loadError) {
      await operate('Rebuilding schedule…', async operation => {
        const rebuilt = await regenerate(operation);
        operation.check();
        notify(rebuilt ? 'Schedule rebuilt.' : 'The schedule could not be rebuilt.', rebuilt ? 'success' : 'error');
      }, { button: target });
    }
    if (target.hasAttribute('data-reset') && window.confirm('Replace all of your assignments and commitments with the sample semester?')) {
      await mutate({
        write: repository.reset, apply: planner => {
          state.data = planner;
          Object.assign(state, { search: '', status: '', course: '', analyticsCourse: '', week: D.monday(new Date()), selectedDate: null });
        }, message: 'Sample semester loaded.', button: target
      });
    }
  });
  main.addEventListener('input', event => { if (event.target.id === 'search') { state.search = event.target.value; document.querySelector('#assignment-results').innerHTML = assignmentRows(); } });
  main.addEventListener('change', async event => {
    const target = event.target;
    if (target.id === 'analytics-course') {
      state.analyticsCourse = target.value;
      render();
      document.querySelector('#analytics-course').focus();
    }
    if (target.id === 'course-filter' || target.id === 'status-filter') { state[target.id === 'course-filter' ? 'course' : 'status'] = target.value; render(); }
    if (target.hasAttribute('data-status-id')) {
      if (state.operation || state.loadError) { render(); return; }
      const a = state.data.assignments.find(a => a.id === Number(target.dataset.statusId));
      await saveAssignment({ ...a, status: target.value }, { message: 'Assignment status updated.', onError: () => render() });
    }
  });
  for (const [modal, selector] of [[dialog, '[data-close]'], [commitmentDialog, '[data-close-commitment]']]) {
    modal.querySelectorAll(selector).forEach(button => button.addEventListener('click', () => { if (!state.operation) modal.close(); }));
  }
  [dialog, deleteDialog, commitmentDialog].forEach(el => el.addEventListener('cancel', event => { if (state.operation) event.preventDefault(); }));
  deleteDialog.querySelector('form').addEventListener('submit', event => { if (state.operation) event.preventDefault(); });

  function clearFormErrors(form, summary) {
    document.querySelector(summary).textContent = '';
    form.querySelectorAll('[data-field-error]').forEach(message => {
      const field = form.elements.namedItem(message.dataset.fieldError);
      field.removeAttribute('aria-invalid');
      field.removeAttribute('aria-describedby');
      message.remove();
    });
  }

  function formError(form, summary, fields, message = 'Check the highlighted fields.') {
    clearFormErrors(form, summary);
    document.querySelector(summary).textContent = message;
    let first;
    for (const [name, text] of Object.entries(fields)) {
      const field = form.elements.namedItem(name);
      if (!field?.closest('label')) continue;
      const error = document.createElement('span');
      error.className = 'field-error';
      error.dataset.fieldError = name;
      error.id = `${form.id}-${name}-error`;
      error.textContent = text;
      field.closest('label').append(error);
      field.setAttribute('aria-invalid', 'true');
      field.setAttribute('aria-describedby', error.id);
      first ??= field;
    }
    first?.focus();
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (state.operation) return;
    clearFormErrors(form, '#form-error');
    const values = Object.fromEntries(new FormData(form));
    const errors = validation.assignment(values, form.elements.actual_hrs.validity.badInput);
    if (Object.keys(errors).length) { formError(form, '#form-error', errors); return; }
    const assignment = { ...values, id: values.id ? Number(values.id) : undefined, actual_hrs: values.actual_hrs === '' ? null : Number(values.actual_hrs) };
    await saveAssignment(assignment, {
      message: values.id ? 'Assignment updated.' : 'Assignment created.',
      modal: dialog, button: document.querySelector('#save-button'),
      onError: error => formError(form, '#form-error', error.fields || {}, error.message)
    });
  });
  document.querySelector('#confirm-delete').addEventListener('click', async event => {
    const id = state.pendingDelete;
    document.querySelector('#delete-error').textContent = '';
    await mutate({
      write: () => repository.deleteAssignment(id), apply: () => {
        removeRecord('assignments', id);
        state.data.study_blocks = state.data.study_blocks.filter(block => block.assignment_id !== id);
      }, message: 'Assignment deleted.', modal: deleteDialog, button: event.currentTarget,
      onError: error => { document.querySelector('#delete-error').textContent = error.message; }
    });
  });
  // ---------- Accounts ----------
  const authScreen = document.querySelector('#auth-screen');
  const authForm = document.querySelector('#auth-form');
  const authSubmit = document.querySelector('#auth-submit');
  let registering = false;
  let authAttempt;
  function showAuth(message = '') {
    if (state.operation) endOperation(state.operation);
    authAttempt = null;
    authSubmit.disabled = false;
    authForm.setAttribute('aria-busy', 'false');
    Object.assign(state, { data: null, search: '', status: '', course: '', analyticsCourse: '', selectedDate: null, pendingDelete: null, loadError: '', scheduleError: '', schedulePending: false, week: D.monday(new Date()) });
    for (const modal of [dialog, deleteDialog, commitmentDialog]) if (modal.open) modal.close();
    clearNotification();
    showUser();
    main.innerHTML = '';
    authScreen.hidden = false;
    authForm.reset();
    setAuthMode(false);
    document.querySelector('#auth-error').textContent = message;
    authForm.elements.email.focus();
  }
  function authFailed(error) {
    if (error && error.name === 'AuthError') { showAuth(error.message === 'Please log in.' ? '' : error.message); return true; }
    return false;
  }
  function showUser() {
    const email = state.data?.user?.email || '';
    document.querySelector('#user-email').textContent = email || 'Student workspace';
    document.querySelector('#avatar').textContent = (email.slice(0, 2) || 'ST').toUpperCase();
  }
  function logout() { repository.logout(); showAuth(); }
  function setAuthMode(register) {
    registering = register;
    document.querySelector('#auth-title').textContent = register ? 'Create your account' : 'Welcome back';
    authSubmit.textContent = register ? 'Create account' : 'Log in';
    document.querySelector('#auth-switch-text').textContent = register ? 'Already have an account?' : 'New here?';
    document.querySelector('#auth-switch').textContent = register ? 'Log in' : 'Create an account';
    authForm.elements.password.autocomplete = register ? 'new-password' : 'current-password';
    clearFormErrors(authForm, '#auth-error');
  }
  document.querySelector('#auth-switch').addEventListener('click', () => { if (!authAttempt) setAuthMode(!registering); });
  document.querySelector('#auth-fill-demo').addEventListener('click', () => { if (!authAttempt) { setAuthMode(false); authForm.elements.email.value = 'demo@student.edu'; authForm.elements.password.value = 'demo1234'; } });
  document.querySelector('#logout').addEventListener('click', logout);
  window.addEventListener('storage', event => {
    if (event.key !== 'planner.token' && event.key !== null) return;
    showAuth();
    if (repository.isLoggedIn()) { authScreen.hidden = true; load(); }
  });
  authForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (authAttempt) return;
    const email = authForm.elements.email.value.trim(), password = authForm.elements.password.value;
    const errors = {};
    if (!email || authForm.elements.email.validity.typeMismatch) errors.email = 'Enter a valid email address.';
    if (!password) errors.password = 'Enter your password.';
    else if (registering && (password.length < 6 || password.length > 128)) errors.password = 'Use 6 to 128 characters.';
    if (Object.keys(errors).length) { formError(authForm, '#auth-error', errors); return; }
    clearFormErrors(authForm, '#auth-error');
    const attempt = {};
    const creating = registering;
    authAttempt = attempt;
    authSubmit.disabled = true;
    authSubmit.textContent = creating ? 'Creating account…' : 'Logging in…';
    authForm.setAttribute('aria-busy', 'true');
    try {
      await (creating ? repository.register(email, password) : repository.login(email, password));
      if (authAttempt !== attempt) return;
      authScreen.hidden = true;
      authForm.reset();
      if (creating) notify('Account created.');
      await load();
    } catch (error) {
      if (authAttempt === attempt && !(error instanceof repository.StaleSessionError)) {
        if (error.accountCreated) setAuthMode(false);
        formError(authForm, '#auth-error', error.fields || {}, error.message);
      }
    } finally {
      if (authAttempt === attempt) {
        authAttempt = null;
        authSubmit.disabled = false;
        authSubmit.textContent = registering ? 'Create account' : 'Log in';
        authForm.setAttribute('aria-busy', 'false');
      }
    }
  });

  // ---------- Commitments and other actions ----------
  function openCommitmentForm() { commitmentForm.reset(); clearFormErrors(commitmentForm, '#commitment-error'); commitmentDialog.showModal(); }
  commitmentForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (state.operation) return;
    clearFormErrors(commitmentForm, '#commitment-error');
    const v = Object.fromEntries(new FormData(commitmentForm));
    const errors = validation.commitment(v);
    if (Object.keys(errors).length) { formError(commitmentForm, '#commitment-error', errors); return; }
    await mutate({
      write: () => repository.saveCommitment({ ...v, title: v.title.trim(), day_of_week: Number(v.day_of_week) }),
      apply: saved => storeRecord('commitments', saved), message: 'Commitment added.',
      modal: commitmentDialog, button: document.querySelector('#commitment-save'),
      onError: error => formError(commitmentForm, '#commitment-error', error.fields || {}, error.message)
    });
  });

  function removeRecord(collection, id) {
    state.data[collection] = state.data[collection].filter(item => item.id !== id);
  }

  function storeRecord(collection, saved) {
    removeRecord(collection, saved.id);
    state.data[collection].push(saved);
  }

  function saveAssignment(assignment, options) {
    return mutate({
      ...options, write: () => repository.saveAssignment(assignment),
      apply: saved => storeRecord('assignments', saved),
      warning: saved => saved.ai_prediction_hrs == null ? 'An AI study-time estimate is unavailable for this assignment.' : ''
    });
  }

  function mutate({ write, apply, message, warning, modal, button, onError }) {
    if (state.loadError) {
      const error = new Error('Refresh the planner before making another change.');
      if (modal) onError(error);
      else notify(error.message, 'warning');
      return;
    }
    return operate('Saving changes…', async operation => {
      const saved = await write();
      operation.check();
      apply(saved);
      modal?.close();
      const predictionWarning = warning?.(saved);
      workspaceStatus.textContent = `${message} Rebuilding schedule…`;
      const rebuilt = await regenerate(operation);
      operation.check();
      notify([message, predictionWarning, rebuilt ? 'Schedule updated.' : 'The schedule could not be rebuilt.']
        .filter(Boolean).join(' '), rebuilt && !predictionWarning ? 'success' : 'warning');
    }, { button, modal, onError(error) {
      if (error.uncertain) {
        modal?.close();
        state.loadError = 'The server did not confirm this change. Reload your planner and check whether it was saved before trying again.';
        render();
        notify(`${error.message} ${state.loadError}`, 'error');
      } else {
        onError?.(error);
        if (!modal) notify(error.message, 'error');
      }
    } });
  }

  route();
  if (repository.isLoggedIn()) load(); else showAuth();
})();
