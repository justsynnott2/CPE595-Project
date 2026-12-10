[README.md](https://github.com/user-attachments/files/36183968/README.md)
# CPE 595 · AI-Powered Student Planner frontend

A responsive, dependency-free frontend using plain JavaScript, HTML, and CSS, with no build step. It talks to the FastAPI backend in `backend/`.

## Run locally

The frontend is served by the backend, so start the backend and open http://127.0.0.1:8000 (see the main README). Log in with demo@student.edu / demo1234.

To serve the frontend from a different address, set `window.PLANNER_API_BASE` (for example `'http://127.0.0.1:8000'`) before `src/data.js` loads, and add that address to the backend's `CORS_ORIGINS`.

## Components and responsibilities

- `index.html`: accessible navigation, page container, assignment form, deletion confirmation, and live notification region.
- `styles.css`: shared visual styles, responsive desktop/mobile layouts, focus indicators, and reduced-motion support. The desktop calendar is seven columns; phones show seven daily agenda rows.
- `src/app.js`: view components (`assignmentsPage`, `calendarPage`, `schedulePage`), shared view state, filters, calendar navigation, forms, and mutation feedback. Hash navigation supports browser back/forward and direct section links.
- `src/data.js`: API client (`login`, `register`, `load`, `saveAssignment`, `deleteAssignment`, `saveCommitment`, `deleteCommitment`, `regenerate`, `reset`). Each call returns the full planner snapshot.
- `src/dates.js`: local calendar-date formatting, Monday-based weeks, date arithmetic, and study duration calculations. Date-only strings are parsed as local dates to avoid UTC date shifts.
- `tests.html`: browser checks for the date helpers. Open it at http://127.0.0.1:8000/tests.html.

## Current behavior

**Accounts:** log in, create an account, log out. The login token is kept in this browser's local storage.

**Assignments:** create, edit, delete with confirmation, filter by text/course/status, and track status or actual hours. Each new assignment gets an AI study-time estimate from the backend.

**Calendar:** weekly view of deadlines, weekly commitments, and study sessions. Add or delete weekly commitments below the calendar.

**Study Schedule:** study blocks built by the scheduler from the AI estimates. The schedule is rebuilt after every change, or with **Rebuild schedule**. A warning lists assignments that do not fit before their deadline.

`src/data.js` is the only file that talks to the server; the views in `src/app.js` never call `fetch` directly. `tests.html` checks the date helpers; API behavior is tested in `backend/tests/test_api.py`.
