"""AI Student Planner API.

Run from the backend folder:  uvicorn Main:app --reload
Then open http://127.0.0.1:8000 for the app and /docs for the API.
"""
import logging
import os
import sys
from contextlib import asynccontextmanager
from datetime import datetime
from pathlib import Path

from dotenv import load_dotenv
from fastapi import APIRouter, Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import OAuth2PasswordRequestForm
from fastapi.staticfiles import StaticFiles
from sqlalchemy import select
from sqlalchemy.orm import Session

import models
from auth import create_access_token, get_current_user, hash_password, verify_password
from database import Base, SessionLocal, engine, get_db
from schemas import (
    AssignmentIn,
    AssignmentOut,
    CommitmentIn,
    CommitmentOut,
    Personalization,
    Planner,
    Token,
    UserCreate,
    UserOut,
)
from seed import add_sample_data, ensure_demo_user

# The ML model and scheduler live at the repository root.
ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from ml.src.personalize import DEFAULT_K, correction_factor, personalize  # noqa: E402
from ml.src.predict import predict_hours  # noqa: E402
from scheduling.scheduler import (  # noqa: E402
    AssignmentInput,
    CommitmentInput,
    generate_schedule,
)

load_dotenv()
log = logging.getLogger("planner")
FRONTEND_DIR = ROOT / "frontend"


def predict_or_none(assignment: dict) -> float | None:
    """Ask the ML model for study hours. Never lets a model error break a save."""
    try:
        return predict_hours(assignment)
    except Exception:  # noqa: BLE001
        log.exception("Study-time prediction failed")
        return None


@asynccontextmanager
async def lifespan(app: FastAPI):
    Base.metadata.create_all(bind=engine)  # creates tables if missing
    if os.getenv("SEED_DEMO", "1") == "1":
        with SessionLocal() as db:
            ensure_demo_user(db, predict_or_none)
    yield


app = FastAPI(title="AI Student Planner API", lifespan=lifespan)

origins = [o.strip() for o in os.getenv("CORS_ORIGINS", "").split(",") if o.strip()]
if origins:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

api = APIRouter(prefix="/api")


@api.get("/health")
def health():
    return {"status": "ok"}


# ---------- Accounts ----------
@api.post("/register", response_model=UserOut, status_code=201)
def register(data: UserCreate, db: Session = Depends(get_db)):
    email = data.email.lower()
    if db.scalar(select(models.User).where(models.User.email == email)):
        raise HTTPException(status_code=400, detail="Email already registered")
    user = models.User(email=email, password_hash=hash_password(data.password))
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


@api.post("/login", response_model=Token)
def login(form: OAuth2PasswordRequestForm = Depends(), db: Session = Depends(get_db)):
    # OAuth2 form calls the email field "username"
    user = db.scalar(
        select(models.User).where(models.User.email == form.username.strip().lower())
    )
    if not user or not verify_password(form.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Incorrect email or password")
    return Token(access_token=create_access_token(user.id))


@api.get("/users/me", response_model=UserOut)
def me(current_user: models.User = Depends(get_current_user)):
    return current_user


# ---------- Personalization ----------
def personalization_for(user: models.User) -> Personalization:
    """Learn the user's correction factor from completed assignments with logged hours.

    Compares against the base ai_prediction_hrs, never a personalized value, so the
    factor does not feed back into itself.
    """
    pairs = [
        (a.ai_prediction_hrs, a.actual_hrs)
        for a in user.assignments
        if a.status == models.Status.done.value
        and (a.ai_prediction_hrs or 0) > 0
        and (a.actual_hrs or 0) > 0
    ]
    return Personalization(
        factor=correction_factor(pairs, k=DEFAULT_K), completed_count=len(pairs), k=DEFAULT_K
    )


def assignments_out(
    assignments: list[models.Assignment], factor: float
) -> list[AssignmentOut]:
    """Build responses in due-date order with personalized_hrs filled in."""
    return [
        AssignmentOut.model_validate(a).model_copy(
            update={"personalized_hrs": personalize(a.ai_prediction_hrs, factor)}
        )
        for a in sorted(assignments, key=lambda a: (a.due_date, a.id))
    ]


# ---------- Planner snapshot ----------
def snapshot(user: models.User, at_risk: list[dict] | None = None) -> Planner:
    personalization = personalization_for(user)
    return Planner(
        user=user,
        assignments=assignments_out(user.assignments, personalization.factor),
        commitments=sorted(user.commitments, key=lambda c: (c.day_of_week, c.start_time)),
        study_blocks=sorted(user.study_blocks, key=lambda b: (b.date, b.start_time)),
        at_risk=at_risk or [],
        personalization=personalization,
    )


@api.get("/planner", response_model=Planner)
def planner(user: models.User = Depends(get_current_user)):
    return snapshot(user)


# ---------- Assignments ----------
def owned_assignment(db: Session, user: models.User, assignment_id: int) -> models.Assignment:
    assignment = db.get(models.Assignment, assignment_id)
    if assignment is None or assignment.user_id != user.id:
        raise HTTPException(status_code=404, detail="Assignment not found")
    return assignment


def model_input(data: AssignmentIn) -> dict:
    return {"course": data.course, "type": data.type.value, "difficulty": data.difficulty.value}


@api.get("/assignments", response_model=list[AssignmentOut])
def list_assignments(user: models.User = Depends(get_current_user)):
    return assignments_out(user.assignments, personalization_for(user).factor)


@api.post("/assignments", response_model=AssignmentOut, status_code=201)
def create_assignment(
    data: AssignmentIn,
    db: Session = Depends(get_db),
    user: models.User = Depends(get_current_user),
):
    assignment = models.Assignment(
        user_id=user.id,
        course=data.course,
        title=data.title,
        type=data.type.value,
        difficulty=data.difficulty.value,
        due_date=data.due_date,
        status=data.status.value,
        actual_hrs=data.actual_hrs,
        ai_prediction_hrs=predict_or_none(model_input(data)),
    )
    db.add(assignment)
    db.commit()
    db.refresh(user)  # the factor must see this change
    return assignments_out([assignment], personalization_for(user).factor)[0]


@api.put("/assignments/{assignment_id}", response_model=AssignmentOut)
def update_assignment(
    assignment_id: int,
    data: AssignmentIn,
    db: Session = Depends(get_db),
    user: models.User = Depends(get_current_user),
):
    assignment = owned_assignment(db, user, assignment_id)
    inputs_changed = (
        assignment.course != data.course
        or assignment.type != data.type.value
        or assignment.difficulty != data.difficulty.value
    )
    assignment.course = data.course
    assignment.title = data.title
    assignment.type = data.type.value
    assignment.difficulty = data.difficulty.value
    assignment.due_date = data.due_date
    assignment.status = data.status.value
    assignment.actual_hrs = data.actual_hrs
    if inputs_changed or assignment.ai_prediction_hrs is None:
        assignment.ai_prediction_hrs = predict_or_none(model_input(data))
    db.commit()
    db.refresh(user)  # the factor must see this change
    return assignments_out([assignment], personalization_for(user).factor)[0]


@api.delete("/assignments/{assignment_id}", status_code=204)
def delete_assignment(
    assignment_id: int,
    db: Session = Depends(get_db),
    user: models.User = Depends(get_current_user),
):
    db.delete(owned_assignment(db, user, assignment_id))
    db.commit()


# ---------- Weekly commitments ----------
@api.get("/commitments", response_model=list[CommitmentOut])
def list_commitments(user: models.User = Depends(get_current_user)):
    return sorted(user.commitments, key=lambda c: (c.day_of_week, c.start_time))


@api.post("/commitments", response_model=CommitmentOut, status_code=201)
def create_commitment(
    data: CommitmentIn,
    db: Session = Depends(get_db),
    user: models.User = Depends(get_current_user),
):
    commitment = models.Commitment(user_id=user.id, **data.model_dump())
    db.add(commitment)
    db.commit()
    db.refresh(commitment)
    return commitment


@api.delete("/commitments/{commitment_id}", status_code=204)
def delete_commitment(
    commitment_id: int,
    db: Session = Depends(get_db),
    user: models.User = Depends(get_current_user),
):
    commitment = db.get(models.Commitment, commitment_id)
    if commitment is None or commitment.user_id != user.id:
        raise HTTPException(status_code=404, detail="Commitment not found")
    db.delete(commitment)
    db.commit()


# ---------- Study schedule ----------
def hours_left(assignment: AssignmentOut) -> float:
    """Personalized estimate (or the base one if missing) minus hours already logged."""
    estimate = assignment.personalized_hrs
    if estimate is None:
        estimate = assignment.ai_prediction_hrs
    if estimate is None:
        return 0.0
    return max(0.0, estimate - (assignment.actual_hrs or 0.0))


@api.post("/schedule/generate", response_model=Planner)
def generate(
    start: datetime | None = None,
    db: Session = Depends(get_db),
    user: models.User = Depends(get_current_user),
):
    """Rebuild the user's study blocks from now (the browser sends its local time)."""
    start = (start or datetime.now()).replace(tzinfo=None, second=0, microsecond=0)
    result = generate_schedule(
        assignments=[
            AssignmentInput(
                id=a.id,
                title=a.title,
                due_date=a.due_date,
                hours_needed=hours_left(a),
                status=a.status,
            )
            for a in assignments_out(user.assignments, personalization_for(user).factor)
        ],
        commitments=[
            CommitmentInput(day_of_week=c.day_of_week, start_time=c.start_time, end_time=c.end_time)
            for c in user.commitments
        ],
        start=start,
    )
    user.study_blocks.clear()
    db.flush()
    for block in result.blocks:
        user.study_blocks.append(
            models.StudyBlock(
                assignment_id=block.assignment_id,
                date=block.date,
                start_time=block.start_time,
                end_time=block.end_time,
            )
        )
    db.commit()
    db.refresh(user)
    return snapshot(user, result.at_risk)


@api.post("/sample-data", response_model=Planner)
def load_sample_data(
    db: Session = Depends(get_db), user: models.User = Depends(get_current_user)
):
    """Replace this user's data with the sample semester (handy for demos)."""
    add_sample_data(db, user, predict_or_none)
    db.refresh(user)
    return snapshot(user)


app.include_router(api)

# Serve the frontend from the same server, so one URL runs the whole app.
if FRONTEND_DIR.exists():
    app.mount("/", StaticFiles(directory=FRONTEND_DIR, html=True), name="frontend")
