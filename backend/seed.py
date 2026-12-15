
"""Sample data so the app has something to show in a demo.

Run from the backend folder to create the demo account:
    python seed.py
Login: demo@student.edu / demo1234
"""
from datetime import date, time, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

import models
from auth import hash_password

DEMO_EMAIL = "demo@student.edu"
DEMO_PASSWORD = "demo1234"

# (course, title, type, difficulty, days from today, status, actual hours)
SAMPLE_ASSIGNMENTS = [
    ("CPE 595", "Neural networks problem set", "Homework", "Hard", 3, "In Progress", 1.5),
    ("CS 546", "Build a REST API", "Project", "Hard", 16, "Not Started", None),
    ("CS 385", "Graph algorithms lab", "Lab", "Medium", 4, "In Progress", 1.0),
    ("CPE 595", "Read: attention mechanisms", "Reading", "Medium", 5, "Not Started", None),
    ("CS 546", "Database schema review", "Homework", "Easy", 1, "Done", 1.25),
    ("MA 222", "Midterm exam prep", "Exam", "Hard", 10, "Not Started", None),
    # Past work, so the demo's personal adjustment rests on four completed assignments.
    ("CPE 595", "Lab: gradient descent", "Lab", "Medium", -6, "Done", 4.5),
    ("CS 385", "Sorting homework", "Homework", "Medium", -9, "Done", 3.0),
    ("MA 222", "Read: chapter 4", "Reading", "Easy", -4, "Done", 1.0),
]

# (title, day_of_week 0=Mon, start, end)
SAMPLE_COMMITMENTS = [
    ("CPE 595 · Applied ML", 0, time(10, 0), time(11, 30)),
    ("CS 546 · Web Programming", 2, time(13, 0), time(14, 30)),
    ("CS 385 · Algorithms", 3, time(10, 0), time(11, 30)),
    ("Campus work shift", 4, time(9, 0), time(12, 0)),
]


def add_sample_data(db: Session, user: models.User, predict) -> None:
    """Replace the user's assignments and commitments with the sample set.

    predict is a function that returns AI-predicted hours for an assignment dict.
    """
    user.assignments.clear()
    user.commitments.clear()
    user.study_blocks.clear()
    db.flush()
    today = date.today()
    for course, title, kind, difficulty, days, status, actual in SAMPLE_ASSIGNMENTS:
        user.assignments.append(
            models.Assignment(
                course=course,
                title=title,
                type=kind,
                difficulty=difficulty,
                due_date=today + timedelta(days=days),
                status=status,
                actual_hrs=actual,
                ai_prediction_hrs=predict(
                    {"course": course, "type": kind, "difficulty": difficulty}
                ),
            )
        )
    for title, day, start, end in SAMPLE_COMMITMENTS:
        user.commitments.append(
            models.Commitment(title=title, day_of_week=day, start_time=start, end_time=end)
        )
    db.commit()


def ensure_demo_user(db: Session, predict) -> models.User:
    """Create the demo account with sample data if it does not exist yet."""
    user = db.scalar(select(models.User).where(models.User.email == DEMO_EMAIL))
    if user is None:
        user = models.User(email=DEMO_EMAIL, password_hash=hash_password(DEMO_PASSWORD))
        db.add(user)
        db.commit()
        add_sample_data(db, user, predict)
    return user


if __name__ == "__main__":
    from Main import predict_or_none
    from database import Base, SessionLocal, engine

    Base.metadata.create_all(bind=engine)
    with SessionLocal() as session:
        ensure_demo_user(session, predict_or_none)
    print(f"Demo account ready: {DEMO_EMAIL} / {DEMO_PASSWORD}")
