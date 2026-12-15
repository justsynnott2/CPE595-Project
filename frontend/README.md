# CPE 595 · AI-Powered Student Planner frontend

The planner uses vanilla HTML, CSS, and JavaScript. FastAPI serves the interface and JSON API. There is no frontend build step or package installation.

## Run locally

Use Python 3.11 or newer. From the repository root on Windows PowerShell, create an environment, install the project requirements, and start FastAPI.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn Main:app --app-dir backend --reload
```

On macOS or Linux, use `.venv/bin/python` in place of `.\.venv\Scripts\python.exe`. Open `http://127.0.0.1:8000/` and register an account, or use the seeded demo account shown on the sign-in screen when demo seeding is enabled. Add an assignment, then check the schedule. Use **Update hours** to record time and set the assignment status separately. **Load sample semester** replaces the signed-in account’s assignments and commitments after confirmation.

The frontend uses the same origin by default. For separate frontend hosting, set `window.PLANNER_API_BASE` before `src/data.js` loads and configure the frontend origin in the backend’s `CORS_ORIGINS` setting. See the [backend README](../backend/README.md) for server configuration.

## Architecture

| File | Responsibility |
| --- | --- |
| `index.html` | Sidebar navigation, sign-in, dialogs, and accessible status regions |
| `styles.css` | Green and cream theme, shared components, responsive layouts, and focus styles |
| `src/app.js` | Hash routing, views, UI state, and save/retry workflows |
| `src/data.js` | `PlannerRepository`, authenticated API requests, response handling, and session invalidation |
| `src/dates.js` | Local date parsing, Monday-based weeks, and time arithmetic |
| `src/calendar.js` | Hour ranges, event positions, and overlap lanes |
| `src/validation.js` | Shared assignment and commitment validation |
| `tests.html` and `src/tests.js` | Browser-runnable frontend checks |

## Features

- **Overview:** Active and completed assignments, upcoming and overdue deadlines, estimated hours remaining, weekly workload, today’s study blocks, and at-risk warnings.
- **Accounts:** Registration, sign-in, sign-out, and handling for expired sessions and late responses from previous sessions.
- **Assignments:** Create, edit, delete with confirmation, and filter by title, course, or status. Each assignment can show predicted, logged, and remaining hours with a progress bar. Status determines completion.
- **Calendar:** Monday–Sunday hourly calendar with an all-day deadline row, overlapping events in separate lanes, and a current-time marker. Agenda is the small-screen default. Both views support week navigation and assignment links. Weekly commitments can be added or deleted below the calendar.
- **Study Schedule:** Automatically generated study blocks, manual rebuild, and warnings for work that cannot fit before its deadline. A failed rebuild can be retried after the assignment or commitment has already been saved.
- **Analytics:** Course filters, paired predicted-versus-actual hours, personal MAE and bias, logged hours by course, and assignment status counts. Prediction accuracy uses completed assignments with both values recorded.
- **About the AI Model:** Inputs, training data, synthetic test metrics, limitations, and a diagram of how predictions feed the scheduling process.

## Backend and ML integration

`PlannerRepository` is the frontend’s API client. It loads `/api/planner` using a bearer token and sends assignment and commitment writes to their existing endpoints. The view applies confirmed changes, then calls `/api/schedule/generate` with a local start time. The server persists the data. Refreshing the page loads it again and rebuilds the schedule.

The backend runs a saved scikit-learn log-linear model using course, assignment type, and difficulty. The backend scales each prediction to the student's pace, learned from completed assignments with logged hours. The scheduler uses this personalized estimate minus logged hours and places blocks around weekly commitments before deadlines. The checked-in model information comes from [`model_meta.json`](../ml/models/model_meta.json) and the selected row in [`results.csv`](../ml/models/results.csv). Update the About page when replacing the saved model. Logged hours contribute to personal analytics, the personal adjustment, and scheduling. Training runs separately.

## Testing

- With the app running, open `http://127.0.0.1:8000/tests.html`. The checks exercise dates, layout calculations, validation, and API error/session handling with isolated test responses and in-memory token storage.
- From the repository root, run `python -m pytest` in the project environment for the API, ML, and scheduler suites.
- For a browser smoke test, use a disposable account against an isolated test database. Check registration and sign-in, assignment and commitment changes, schedule warnings, analytics after logging hours, refresh persistence, browser back/forward, and both calendar modes. Repeat at a phone width and check Developer Tools for page errors. Use network throttling or offline mode to check loading and recovery.

## Known limitations

- The model was trained and evaluated on synthetic data. Its original scores describe that dataset. Personal analytics depend on the completed assignments and actual hours each student records.
- The API does not provide an idempotency key for writes. A lost response can leave the outcome uncertain, so the interface asks the student to reload and check before trying again.
- The read-only planner response omits at-risk details. The interface displays updated risk after a successful rebuild.
- On narrow screens, dense hourly weeks scroll inside the calendar panel. The Agenda view presents the full event text.
- Sign-in persists in browser storage when available. Browsers that block storage keep sign-in only for the current page session.

## AI development tools

ChatGPT helped with frontend planning, implementation review, and student-facing explanations. Codex assisted with frontend implementation, automated testing, regression review, and documentation. See the [project README](../README.md) for AI tools used elsewhere in the project.
