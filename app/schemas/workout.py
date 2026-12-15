import uuid
from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

MuscleGroup = Literal["arms", "back", "chest", "core", "legs", "shoulders"]
ExerciseName = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)
]


class ExerciseRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    muscle_group: str
    user_id: uuid.UUID | None


class ExerciseCreate(BaseModel):
    name: ExerciseName
    muscle_group: MuscleGroup


class ExerciseRename(BaseModel):
    name: ExerciseName


class SetCreate(BaseModel):
    exercise_id: uuid.UUID
    reps: int = Field(ge=1, le=1000)
    weight: float | None = Field(default=None, ge=0, le=9999.99)


class WorkoutCreate(BaseModel):
    performed_on: date
    duration_min: int | None = Field(default=None, ge=1, le=600)
    notes: str | None = Field(default=None, max_length=2000)
    sets: list[SetCreate] = Field(min_length=1, max_length=100)


class SetRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    set_number: int
    reps: int
    weight: float | None
    exercise: ExerciseRead


class WorkoutRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    performed_on: date
    duration_min: int | None
    notes: str | None
    created_at: datetime
    sets: list[SetRead]
