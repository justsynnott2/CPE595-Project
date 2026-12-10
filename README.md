[README.md](https://github.com/user-attachments/files/36184115/README.md)
# CPE595 Project
AI-powered student planner that tracks assignments, predicts study time with machine learning, and auto-generates study schedules.

## 1. Repository Structure

```
CPE595-Project/
├── README.md
├── requirements.txt
├── Dockerfile
├── render.yaml
├── .gitignore
├── frontend/
├── backend/
├── ml/
│   ├── data/
│   └── notebooks/
├── scheduling/
└── docs/
    ├── presentations/
    └── report/
```

1.1 `frontend/` holds the user facing application.
1.2 `backend/` holds the server side APIs and data persistence.
1.3 `ml/` holds the machine learning work for study time prediction, split into `data/` and `notebooks/`.
1.4 `scheduling/` holds the logic for auto generating study schedules.
1.5 `docs/` holds project documentation, split into `presentations/` and `report/`.

## 2. Team
- Enoch Chan: TBD
- Michael Altamirano: TBD
- Justin Synnott: TBD

## 3. Tech Stack
- **Frontend:** plain HTML, CSS, and JavaScript (no build step), in `frontend/`.
- **Backend:** FastAPI, SQLAlchemy, SQLite (or Postgres through `DATABASE_URL`), JWT login with bcrypt, in `backend/`.
- **AI / ML:** scikit-learn log-linear regression that predicts study hours from course, type, and difficulty, in `ml/`.
- **Scheduling:** greedy earliest-deadline-first scheduler that turns predicted hours into study blocks, in `scheduling/`.
- **Deployment:** one Docker container (`Dockerfile`, `render.yaml`) that serves the API and the website from the same URL.

### How the pieces connect
```
Browser (frontend/)  ──fetch /api/...──▶  FastAPI (backend/Main.py)
                                            ├─ ml/src/predict.py      → AI study-time estimate for each assignment
                                            ├─ scheduling/scheduler.py → study blocks around weekly commitments
                                            └─ SQLite / Postgres       → users, assignments, commitments, blocks
```
1. A student adds an assignment. The backend asks the ML model for an hour estimate and saves it.
2. After every change, the browser calls `POST /api/schedule/generate`. The scheduler uses each estimate (minus hours already logged), skips classes and other commitments, and saves new study blocks.
3. If there is not enough free time before a deadline, the Study Schedule page shows a warning.

## 4. Setup

### Run locally
Needs Python 3.11 or newer. From the repository root:

```bash
python3 -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cd backend
uvicorn Main:app --reload
```

Open http://127.0.0.1:8000 and log in with the demo account **demo@student.edu / demo1234**, or create a new account. The API docs are at http://127.0.0.1:8000/docs.

The demo account is created on startup with a sample semester (dates relative to today). Any account can reload it with **Load sample semester** at the bottom of the page. Set `SEED_DEMO=0` to turn this off. Other settings are in `backend/.env.example`.

### Run the tests
```bash
pytest            # from the repository root: ML, scheduler, and API tests
```

### Deploy (live URL)
The repo includes a `Dockerfile` and a `render.yaml`:
1. Sign in to https://render.com with GitHub.
2. Choose **New > Blueprint**, pick this repository, and click **Apply**.
3. Wait for the build, then open the `onrender.com` URL it gives you.

Render's free plan sleeps after about 15 minutes without visits (the first visit then takes about a minute), and its disk resets on each deploy or restart, so accounts other than the demo account are not kept. For lasting data, add a Render Postgres database and set `DATABASE_URL`. Any host that runs a Dockerfile (Railway, Fly.io, Hugging Face Spaces) works the same way.

## 5. AI Tools Used
- **Claude (Anthropic):** helped finish the backend (login, assignment and commitment APIs, schedule endpoint), connect the frontend to the API, add the login screen, write the API tests, and add the Docker/Render deployment files.
- _Add the other AI tools the team used (for example, ChatGPT or GitHub Copilot) and what each one helped with._

## 6. Academic Integrity
I pledge to adhere to the Stevens Graduate Student Code of Academic Integrity.
