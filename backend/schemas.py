
"""Request and response shapes for the API."""
from datetime import date, time

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from models import AssignmentType, Difficulty, Status


class Token(BaseModel):
    access_token: str
    token_type: str = "bearer"


class UserCreate(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=6, max_length=128)

    @field_validator("email")
    @classmethod
    def looks_like_email(cls, value: str) -> str:
        value = value.strip()
        if "@" not in value or "." not in value.split("@")[-1]:
            raise ValueError("Enter a valid email address.")
        return value


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    email: str


class AssignmentIn(BaseModel):
    course: str = Field(min_length=1, max_length=60)
    title: str = Field(min_length=1, max_length=120)
    type: AssignmentType
    difficulty: Difficulty
    due_date: date
    status: Status = Status.not_started
    actual_hrs: float | None = Field(default=None, ge=0, le=1000)

    @field_validator("course", "title")
    @classmethod
    def strip_text(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("This field cannot be blank.")
        return value


class AssignmentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    course: str
    title: str
    type: str
    difficulty: str
    due_date: date
    status: str
    ai_prediction_hrs: float | None          # base model estimate
    personalized_hrs: float | None = None    # base estimate x the user's factor, not stored
    actual_hrs: float | None


class CommitmentIn(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    day_of_week: int = Field(ge=0, le=6)
    start_time: time
    end_time: time

    @model_validator(mode="after")
    def end_after_start(self):
        if self.end_time <= self.start_time:
            raise ValueError("End time must be after start time.")
        return self


class CommitmentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    title: str
    day_of_week: int
    start_time: time
    end_time: time


class StudyBlockOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    assignment_id: int
    date: date
    start_time: time
    end_time: time


class AtRisk(BaseModel):
    assignment_id: int
    title: str
    hours_scheduled: float
    hours_short: float
    reason: str  # "overdue" or "insufficient_time"


class Personalization(BaseModel):
    """How the user's completed assignments adjust the model's estimates."""
    factor: float
    completed_count: int
    k: float


class Planner(BaseModel):
    """Everything the frontend shows, in one response."""
    user: UserOut
    assignments: list[AssignmentOut]
    commitments: list[CommitmentOut]
    study_blocks: list[StudyBlockOut]
    at_risk: list[AtRisk] = []
    personalization: Personalization
