(() => {
  const D = window.PlannerDates, repository = window.PlannerRepository;
  const main = document.querySelector('main');
  const dialog = document.querySelector('#assignment-dialog');
  const form = document.querySelector('#assignment-form');
  const deleteDialog = document.querySelector('#delete-dialog');
  const state = { data: null, page: 'overview', week: D.monday(new Date()), search: '', status: '', course: '', analyticsCourse: '', selectedDate: null, pendingDelete: null, busy: false };
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const hours = n => `${Number(n.toFixed(2))}h`;
  const remainingHours = assignment => assignment.ai_prediction_hrs == null ? null :
    assignment.status === 'Done' ? 0 : Math.max(0, assignment.ai_prediction_hrs - (assignment.actual_hrs ?? 0));
  const statuses = ['Not Started', 'In Progress', 'Done'];
  const statusClass = s => s === 'Done' ? 'done' : s === 'In Progress' ? 'progress' : 'not-started';
  const activeBlocks = () => state.data.study_blocks.filter(b => state.data.assignments.some(a => a.id === b.assignment_id && a.status !== 'Done'));
  const empty = (title, description) => `<div class="empty"><span aria-hidden="true">✳</span><h3>${title}</h3><p>${description}</p></div>`;
  let toastTimer;
  function toast(message) { const el = document.querySelector('#toast'); el.textContent = message; el.classList.add('visible'); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('visible'), 4500); }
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
      ['At-risk assignments', risks.length, '!']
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
          ${risks.length ? `<ul class="overview-list">${risks.map(risk => `<li><button class="assignment-title" data-edit="${risk.assignment_id}">${escape(risk.title)}</button><span>${hours(risk.hours_short)} short</span></li>`).join('')}</ul>` : '<p class="muted">The scheduler flagged no assignments.</p>'}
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
        <section class="panel overview-panel analytics-wide analytics-insights">
          <h2>Prediction insights</h2>
          <p><strong>${count} of ${completed.length} completed assignments evaluated.</strong> Evaluation includes assignments with both a prediction and logged hours.</p>
          <p>${count ? `Your predictions differed from logged study time by ${mae} per assignment on average (MAE). ${tendency}` : 'Personal prediction error and bias are unavailable until there is a completed assignment with both values.'}</p>
          <p class="muted">These figures measure predictions against your logged hours. The model’s training and test metrics come from its original synthetic dataset. The planner uses your logs for scheduling and uses the pre-trained model for predictions.</p>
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
            <li>Logging actual hours updates scheduling and your <a href="#analytics">personal analytics</a>. Predictions continue to use the saved model. Training runs separately.</li>
            <li>Personal analytics compare predictions with your logged time on completed assignments that have both values. The test metrics above summarize the original synthetic evaluation.</li>
          </ul>
        </section>
      </div>`;
  }
  function studyProgress(a) {
    const predicted = a.ai_prediction_hrs;
    const logged = a.actual_hrs;
    const remaining = remainingHours(a);
    const over = predicted != null && logged != null && logged > predicted;
    return `<div class="study-progress">
      <dl>
        <div><dt>AI predicted</dt><dd>${predicted == null ? 'Unavailable' : hours(predicted)}</dd></div>
        <div><dt>Logged</dt><dd>${logged == null ? 'Not recorded' : hours(logged)}</dd></div>
        <div><dt>Est. remaining</dt><dd>${remaining == null ? 'Unavailable' : hours(remaining)}</dd></div>
      </dl>
      ${predicted > 0 ? `<progress value="${Math.min(logged ?? 0, predicted)}" max="${predicted}" aria-label="Logged study hours against AI prediction for ${escape(a.title)}" aria-valuetext="${logged == null ? 'No hours recorded' : `${hours(logged)} logged of ${hours(predicted)} predicted`}"></progress>` : ''}
      ${over ? `<small>${hours(logged - predicted)} over estimate</small>` : ''}
      <button type="button" class="link-button" data-log-hours="${a.id}" aria-label="Update study hours for ${escape(a.title)}">Update hours</button>
    </div>`;
  }
  function assignmentRows() {
    const filtered = state.data.assignments.filter(a => (!state.search || `${a.title} ${a.course}`.toLowerCase().includes(state.search.toLowerCase())) && (!state.status || a.status === state.status) && (!state.course || a.course === state.course)).sort((a, b) => a.due_date.localeCompare(b.due_date) || a.id - b.id);
    if (!filtered.length) return empty('A clear desk, a clear mind.', state.data.assignments.length ? 'No assignments match your filters. Try another search or clear the filters.' : 'Add your first assignment to start planning your week.');
    return `<div class="table-scroll"><table><thead><tr><th>Assignment</th><th>Due date</th><th>Difficulty</th><th>Study progress</th><th>Status</th><th><span class="sr-only">Actions</span></th></tr></thead><tbody>${filtered.map(a => {
      const overdue = a.status !== 'Done' && a.due_date < D.key(new Date());
      return `<tr><td><button class="assignment-title" data-edit="${a.id}">${escape(a.title)}</button><div class="assignment-meta"><span class="course-tag">${escape(a.course)}</span><span>${escape(a.type)}</span></div></td><td><span class="${overdue ? 'overdue' : ''}">${D.format(a.due_date, { month: 'short', day: 'numeric', year: 'numeric' })}</span>${overdue ? '<small class="overdue">Overdue</small>' : ''}</td><td><span class="difficulty ${a.difficulty.toLowerCase()}"><i></i>${a.difficulty}</span></td><td>${studyProgress(a)}</td><td><label class="sr-only" for="status-${a.id}">Status for ${escape(a.title)}</label><select id="status-${a.id}" class="status-select ${statusClass(a.status)}" data-status-id="${a.id}">${statuses.map(s => `<option${s === a.status ? ' selected' : ''}>${s}</option>`).join('')}</select></td><td><div class="row-actions"><button class="icon-button" data-edit="${a.id}" aria-label="Edit ${escape(a.title)}">✎</button><button class="icon-button delete-action" data-delete="${a.id}" aria-label="Delete ${escape(a.title)}">×</button></div></td></tr>`;
    }).join('')}</tbody></table></div>`;
  }
  function assignmentsPage() {
    return heading('Small steps. Big progress.', 'Everything on your plate, with a little more perspective.', '<button class="button primary" data-new>＋ New assignment</button>') + stats() + `<section class="panel"><div class="panel-heading"><div><h2>Your assignments <span class="count">${state.data.assignments.length}</span></h2><p>Plan the work. Make space for everything else.</p></div></div><div class="filters"><label class="search"><span aria-hidden="true">⌕</span><input id="search" placeholder="Search assignments or courses" aria-label="Search assignments or courses" value="${escape(state.search)}"></label><select id="course-filter" aria-label="Filter by course"><option value="">All courses</option>${[...new Set(state.data.assignments.map(a => a.course))].sort().map(c => `<option${c === state.course ? ' selected' : ''}>${escape(c)}</option>`).join('')}</select><select id="status-filter" aria-label="Filter by status"><option value="">All statuses</option>${statuses.map(s => `<option${s === state.status ? ' selected' : ''}>${s}</option>`).join('')}</select><button class="button subtle small" data-clear>Clear</button></div><div id="assignment-results">${assignmentRows()}</div><div class="panel-foot">Sorted by due date <span>Study-time estimates come from our machine-learning model, trained on course, type, and difficulty.</span></div></section><div class="tip"><span aria-hidden="true">✦</span><div><strong>A plan that leaves room to breathe.</strong><p>See how your deadlines and study sessions fit together in the weekly calendar.</p></div><a href="#calendar">View calendar →</a></div>`;
  }
  function eventsFor(date) {
    const key = D.key(date), day = (date.getDay() + 6) % 7;
    return [
      ...state.data.assignments.filter(a => a.due_date === key).map(a => ({ kind: 'deadline', title: a.title, subtitle: `${a.course} · ${a.status === 'Done' ? 'Completed' : 'Due today'}`, id: a.id, time: '' })),
      ...state.data.commitments.filter(c => c.day_of_week === day).map(c => ({ kind: 'commitment', title: c.title, subtitle: 'Weekly commitment', time: `${c.start_time}–${c.end_time}` })),
      ...activeBlocks().filter(b => b.date === key).map(b => { const a = state.data.assignments.find(a => a.id === b.assignment_id); return { kind: 'study', title: a.title, subtitle: `${a.course} · Study session`, id: a.id, time: `${b.start_time}–${b.end_time}` }; })
    ].sort((a, b) => a.time.localeCompare(b.time));
  }
  function eventCard(event) { return `<${event.id ? 'button' : 'div'} class="calendar-event ${event.kind}" ${event.id ? `data-edit="${event.id}"` : ''}><span class="event-kind">${event.kind === 'deadline' ? 'DEADLINE' : event.kind === 'study' ? 'STUDY' : 'COMMITMENT'}</span>${event.time ? `<span class="event-time">${event.time}</span>` : ''}<strong>${escape(event.title)}</strong><small>${escape(event.subtitle)}</small></${event.id ? 'button' : 'div'}>`; }
  function calendarPage() {
    const days = Array.from({ length: 7 }, (_, i) => D.add(state.week, i));
    const selected = state.selectedDate && days.some(d => D.key(d) === state.selectedDate) ? D.parse(state.selectedDate) : null;
    return heading('Your week, at a glance.', 'Deadlines, commitments, and time to focus — all in one place.') + `<section class="panel calendar-panel"><div class="calendar-toolbar">${weekControls()}<div class="legend"><span class="deadline">Deadlines</span><span class="commitment">Commitments</span><span class="study">Study sessions</span></div></div><p class="calendar-hint">Select a day to see its agenda. Select a deadline or study session to edit its assignment.</p><div class="week-grid">${days.map(day => { const key = D.key(day), events = eventsFor(day); return `<section class="day-column ${key === D.key(new Date()) ? 'today' : ''}"><button class="day-heading ${key === state.selectedDate ? 'selected' : ''}" data-day="${key}" aria-pressed="${key === state.selectedDate}"><span>${D.format(day, { weekday: 'short' })}</span><strong>${day.getDate()}</strong>${key === D.key(new Date()) ? '<small>Today</small>' : ''}</button><div class="day-events">${events.length ? events.map(eventCard).join('') : '<p class="free-day">Room to breathe</p>'}</div></section>`; }).join('')}</div></section>${commitmentsPanel()}${selected ? `<section class="panel day-agenda"><div class="panel-heading"><h2>${D.format(selected, { weekday: 'long', month: 'long', day: 'numeric' })}</h2></div><div class="agenda-events">${eventsFor(selected).map(eventCard).join('') || empty('Nothing planned.', 'This day has no deadlines, commitments, or study sessions.')}</div></section>` : ''}`;
  }
  function commitmentsPanel() {
    const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
    const items = state.data.commitments.map(c => `<li><span><strong>${escape(c.title)}</strong><br><span class="muted">${days[c.day_of_week]} · ${c.start_time}–${c.end_time}</span></span><button class="icon-button delete-action" data-delete-commitment="${c.id}" aria-label="Delete ${escape(c.title)}">×</button></li>`).join('');
    return `<section class="panel day-agenda"><div class="panel-heading"><div><h2>Weekly commitments <span class="count">${state.data.commitments.length}</span></h2><p>Classes, work, and other fixed times. Study sessions are planned around them.</p></div><button class="button secondary small" data-new-commitment>＋ Add commitment</button></div>${items ? `<ul class="commitment-list">${items}</ul>` : `<p class="calendar-hint">No commitments yet.</p>`}</section>`;
  }
  function atRiskNote() {
    const list = state.data.at_risk || [];
    if (!list.length) return '';
    return `<div class="at-risk" role="alert"><strong>Heads up: not enough free time before some deadlines.</strong><ul>${list.map(r => `<li>${escape(r.title)}: ${hours(r.hours_scheduled)} planned, ${hours(r.hours_short)} short. Start earlier, free up time, or lower the workload.</li>`).join('')}</ul></div>`;
  }
  function schedulePage() {
    const start = D.key(state.week), end = D.key(D.add(state.week, 6));
    const blocks = activeBlocks().filter(b => b.date >= start && b.date <= end).sort((a, b) => a.date.localeCompare(b.date) || a.start_time.localeCompare(b.start_time));
    const groups = [...new Set(blocks.map(b => b.date))];
    return heading('A little focus goes a long way.', 'Your study sessions, planned automatically from AI time estimates.', '<button class="button primary" data-regenerate>↻ Rebuild schedule</button>') + `<div class="schedule-banner"><span class="banner-icon" aria-hidden="true">✳</span><div><span class="eyebrow">YOUR FOCUS PLAN</span><h2>${hours(blocks.reduce((sum, b) => sum + D.duration(b), 0))} of planned study time</h2><p>${blocks.length} sessions this week. Take it one block at a time.</p></div><span class="sample-label">Auto-generated</span></div><section class="panel schedule-panel"><div class="calendar-toolbar">${weekControls()}<span class="muted">Grouped by date</span></div><div class="schedule-disclaimer">The planner takes each assignment's AI estimate (minus hours you've logged), then fills your free time earliest-deadline-first, from 9:00 to 22:00, at most 4 hours a day, with breaks, and finishing the day before each deadline. It updates every time you change an assignment or commitment.</div>${atRiskNote()}${groups.length ? groups.map(date => `<section class="schedule-day"><div class="schedule-date"><span>${D.format(date, { weekday: 'short' })}</span><strong>${D.parse(date).getDate()}</strong><small>${D.format(date, { month: 'short' })}</small></div><div class="schedule-blocks">${blocks.filter(b => b.date === date).map(b => { const a = state.data.assignments.find(a => a.id === b.assignment_id); return `<article class="study-block"><div class="block-time"><strong>${b.start_time} – ${b.end_time}</strong><span>${hours(D.duration(b))} focus session</span></div><div class="block-detail"><span class="course-tag">${escape(a.course)}</span><h3>${escape(a.title)}</h3><p>Due ${D.format(a.due_date)} · ${escape(a.type)}</p></div><button class="button secondary small" data-edit="${a.id}">View assignment</button></article>`; }).join('')}</div></section>`).join('') : empty('A little room in your week.', 'No study sessions this week. Browse another week, or add an assignment to get a plan.')}</section>`;
  }
  function render() {
    document.querySelectorAll('[data-page]').forEach(a => { const active = a.dataset.page === state.page; a.classList.toggle('active', active); if (active) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    document.querySelector('#breadcrumb').textContent = { overview: 'Overview', assignments: 'Assignments', calendar: 'Calendar', schedule: 'Study Schedule', analytics: 'Analytics', 'ai-model': 'About the AI Model' }[state.page];
    if (!state.data) return;
    main.innerHTML = ({ overview: overviewPage, assignments: assignmentsPage, calendar: calendarPage, schedule: schedulePage, analytics: analyticsPage, 'ai-model': modelPage })[state.page]() + `<div class="demo-tools"><span>Your data is saved to your account.</span><button class="button subtle small" data-reset>Load sample semester</button></div>`;
    main.setAttribute('aria-busy', 'false');
  }
  async function load(reset = false) {
    main.setAttribute('aria-busy', 'true');
    main.innerHTML = '<div class="loading" role="status"><span class="spinner"></span>Getting your workspace ready…</div>';
    try { state.data = await repository[reset ? 'reset' : 'load'](); showUser(); render(); }
    catch (error) { if (authFailed(error)) return; main.setAttribute('aria-busy', 'false'); main.innerHTML = `<section class="panel error-panel" role="alert"><h1>We couldn’t load your planner.</h1><p>${escape(error.message)}</p><button class="button primary" data-retry>Try again</button> <button class="button secondary" data-logout>Log out</button></section>`; }
  }
  function openForm(id, focusHours = false) {
    form.reset();
    const a = state.data.assignments.find(a => a.id === id);
    document.querySelector('#form-title').textContent = a ? 'Edit assignment' : 'New assignment';
    form.elements.id.value = a?.id ?? '';
    ['title', 'course', 'type', 'difficulty', 'due_date', 'status', 'actual_hrs'].forEach(k => { if (a) form.elements[k].value = a[k] ?? ''; });
    if (!a) form.elements.due_date.value = D.key(new Date());
    document.querySelector('#form-error').textContent = '';
    dialog.showModal();
    if (focusHours) form.elements.actual_hrs.focus();
  }
  function route() { state.page = ['overview', 'assignments', 'calendar', 'schedule', 'analytics', 'ai-model'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'overview'; render(); }
  window.addEventListener('hashchange', route);
  main.addEventListener('click', async event => {
    const target = event.target.closest('button');
    if (!target || state.busy) return;
    if (target.hasAttribute('data-new')) openForm();
    if (target.hasAttribute('data-edit')) openForm(Number(target.dataset.edit));
    if (target.hasAttribute('data-log-hours')) openForm(Number(target.dataset.logHours), true);
    if (target.hasAttribute('data-delete')) { state.pendingDelete = Number(target.dataset.delete); const a = state.data.assignments.find(a => a.id === state.pendingDelete); document.querySelector('#delete-description').textContent = a.title; document.querySelector('#delete-error').textContent = ''; deleteDialog.showModal(); }
    if (target.hasAttribute('data-week')) { state.week = D.add(state.week, Number(target.dataset.week) * 7); state.selectedDate = null; render(); }
    if (target.hasAttribute('data-today')) { state.week = D.monday(new Date()); state.selectedDate = D.key(new Date()); render(); }
    if (target.hasAttribute('data-day')) { state.selectedDate = target.dataset.day; render(); }
    if (target.hasAttribute('data-clear')) { state.search = ''; state.status = ''; state.course = ''; render(); }
    if (target.hasAttribute('data-retry')) await load();
    if (target.hasAttribute('data-logout')) logout();
    if (target.hasAttribute('data-new-commitment')) openCommitmentForm();
    if (target.hasAttribute('data-delete-commitment') && window.confirm('Delete this weekly commitment?')) await mutate(() => repository.deleteCommitment(Number(target.dataset.deleteCommitment)), 'Commitment deleted. Schedule updated.');
    if (target.hasAttribute('data-regenerate')) await mutate(() => repository.regenerate(), 'Schedule rebuilt from now.');
    if (target.hasAttribute('data-reset') && window.confirm('Replace all of your assignments and commitments with the sample semester?')) { state.search = ''; state.status = ''; state.course = ''; state.week = D.monday(new Date()); state.selectedDate = null; await load(true); }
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
      if (state.busy) { render(); return; }
      const a = state.data.assignments.find(a => a.id === Number(target.dataset.statusId));
      state.busy = true; target.disabled = true;
      try { state.data = await repository.saveAssignment({ ...a, status: target.value }); toast('Assignment status updated.'); }
      catch (error) { if (!authFailed(error)) toast(error.message); }
      finally { state.busy = false; if (state.data) render(); }
    }
  });
  document.querySelectorAll('[data-close]').forEach(button => button.addEventListener('click', () => { if (!state.busy) dialog.close(); }));
  [dialog, deleteDialog].forEach(el => el.addEventListener('cancel', event => { if (state.busy) event.preventDefault(); }));
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (state.busy) return;
    if (!form.reportValidity()) return;
    const values = Object.fromEntries(new FormData(form));
    const assignment = { ...values, id: values.id ? Number(values.id) : undefined, actual_hrs: values.actual_hrs === '' ? null : Number(values.actual_hrs) };
    state.busy = true;
    const save = document.querySelector('#save-button'); save.disabled = true; save.textContent = 'Saving…';
    document.querySelectorAll('[data-close]').forEach(b => b.disabled = true);
    try { state.data = await repository.saveAssignment(assignment); dialog.close(); render(); toast(values.id ? 'Assignment updated. Schedule updated.' : 'Assignment added with an AI study-time estimate.'); }
    catch (error) { if (authFailed(error)) dialog.close(); else document.querySelector('#form-error').textContent = error.message; }
    finally { state.busy = false; save.disabled = false; save.textContent = 'Save assignment'; document.querySelectorAll('[data-close]').forEach(b => b.disabled = false); }
  });
  document.querySelector('#confirm-delete').addEventListener('click', async event => {
    if (state.busy) return;
    state.busy = true; event.target.disabled = true; event.target.textContent = 'Deleting…';
    deleteDialog.querySelector('[value="cancel"]').disabled = true;
    try { state.data = await repository.deleteAssignment(state.pendingDelete); deleteDialog.close(); render(); toast('Assignment deleted.'); }
    catch (error) { if (authFailed(error)) deleteDialog.close(); else document.querySelector('#delete-error').textContent = error.message; }
    finally { state.busy = false; event.target.disabled = false; event.target.textContent = 'Delete assignment'; deleteDialog.querySelector('[value="cancel"]').disabled = false; }
  });
  // ---------- Accounts ----------
  const authScreen = document.querySelector('#auth-screen');
  const authForm = document.querySelector('#auth-form');
  let registering = false;
  function showAuth(message = '') {
    state.data = null;
    state.analyticsCourse = '';
    main.innerHTML = '';
    authScreen.hidden = false;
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
    document.querySelector('#auth-submit').textContent = register ? 'Create account' : 'Log in';
    document.querySelector('#auth-switch-text').textContent = register ? 'Already have an account?' : 'New here?';
    document.querySelector('#auth-switch').textContent = register ? 'Log in' : 'Create an account';
    authForm.elements.password.autocomplete = register ? 'new-password' : 'current-password';
    document.querySelector('#auth-error').textContent = '';
  }
  document.querySelector('#auth-switch').addEventListener('click', () => setAuthMode(!registering));
  document.querySelector('#auth-fill-demo').addEventListener('click', () => { setAuthMode(false); authForm.elements.email.value = 'demo@student.edu'; authForm.elements.password.value = 'demo1234'; });
  document.querySelector('#logout').addEventListener('click', logout);
  authForm.addEventListener('submit', async event => {
    event.preventDefault();
    const email = authForm.elements.email.value.trim(), password = authForm.elements.password.value;
    const error = document.querySelector('#auth-error'), submit = document.querySelector('#auth-submit');
    if (!email || !password) { error.textContent = 'Enter your email and password.'; return; }
    if (registering && password.length < 6) { error.textContent = 'Use a password with at least 6 characters.'; return; }
    submit.disabled = true; error.textContent = '';
    try {
      await (registering ? repository.register(email, password) : repository.login(email, password));
      authScreen.hidden = true; authForm.reset(); await load();
      if (registering && state.data && !state.data.assignments.length) toast('Account created. Add an assignment, or use “Load sample semester” at the bottom.');
    } catch (e) { error.textContent = e.message; }
    finally { submit.disabled = false; }
  });

  // ---------- Commitments and other actions ----------
  const commitmentDialog = document.querySelector('#commitment-dialog');
  const commitmentForm = document.querySelector('#commitment-form');
  function openCommitmentForm() { commitmentForm.reset(); document.querySelector('#commitment-error').textContent = ''; commitmentDialog.showModal(); }
  document.querySelectorAll('[data-close-commitment]').forEach(b => b.addEventListener('click', () => { if (!state.busy) commitmentDialog.close(); }));
  commitmentForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (state.busy || !commitmentForm.reportValidity()) return;
    const v = Object.fromEntries(new FormData(commitmentForm));
    if (v.end_time <= v.start_time) { document.querySelector('#commitment-error').textContent = 'End time must be after start time.'; return; }
    const save = document.querySelector('#commitment-save');
    state.busy = true; save.disabled = true;
    try { state.data = await repository.saveCommitment({ title: v.title.trim(), day_of_week: Number(v.day_of_week), start_time: v.start_time, end_time: v.end_time }); commitmentDialog.close(); render(); toast('Commitment added. Schedule updated.'); }
    catch (error) { if (authFailed(error)) commitmentDialog.close(); else document.querySelector('#commitment-error').textContent = error.message; }
    finally { state.busy = false; save.disabled = false; }
  });
  async function mutate(action, message) {
    state.busy = true;
    try { state.data = await action(); render(); toast(message); }
    catch (error) { if (!authFailed(error)) toast(error.message); }
    finally { state.busy = false; }
  }

  route();
  if (repository.isLoggedIn()) load(); else showAuth();
})();
