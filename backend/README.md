[README.md](https://github.com/user-attachments/files/36183386/README.md)
# Backend

## 1. Purpose

FastAPI server that stores each student's data, calls the ML model for study-time estimates, runs the scheduler, and serves the website from `frontend/`.

Stack: FastAPI, SQLAlchemy, SQLite (Postgres through `DATABASE_URL`), PyJWT, bcrypt.

## 2. Files

| File | What it does |
|---|---|
| `Main.py` | App setup and all `/api` routes. Serves `frontend/` at `/`. |
| `models.py` | Database tables: users, assignments, commitments, study blocks. |
| `schemas.py` | Request and response shapes, with input checks. |
| `auth.py` | Password hashing and login tokens. |
| `database.py` | Database connection. |
| `seed.py` | Demo account and sample semester. `python seed.py` creates it by hand. |
| `tests/test_api.py` | API tests (`pytest` from the repo root). |

## 3. Run

```bash
pip install -r requirements.txt   # from the repo root
cd backend
uvicorn Main:app --reload
```

## 4. API

All routes start with `/api`. Everything except health, register, and login needs the header `Authorization: Bearer <token>`.

| Method and route | Purpose |
|---|---|
| `GET /health` | Health check |
| `POST /register` | Create an account (`email`, `password`, JSON) |
| `POST /login` | Get a token (form fields `username` = email, `password`) |
| `GET /users/me` | Current user |
| `GET /planner` | User, assignments, commitments, and study blocks in one response |
| `GET/POST /assignments` | List or create. A new assignment gets `ai_prediction_hrs` from the model. |
| `PUT/DELETE /assignments/{id}` | Edit or delete. The estimate is refreshed if course, type, or difficulty changes. |
| `GET/POST /commitments`, `DELETE /commitments/{id}` | Weekly classes, work, and other fixed times |
| `POST /schedule/generate?start=YYYY-MM-DDTHH:MM` | Rebuild study blocks from `start`. Returns the planner plus `at_risk` items. |
| `POST /sample-data` | Replace the user's data with the sample semester |

Hours used for scheduling are the AI estimate minus `actual_hrs` already logged. `Done` assignments are skipped.
