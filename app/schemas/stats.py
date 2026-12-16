from datetime import date

from pydantic import BaseModel

from app.schemas.workout import ExerciseRead


class HeapmapDay(BaseModel):
    day: date
    count: int


class StreakStats(BaseModel):
    current_streak: int
    best_streak: int
    days_this_week: int
    target_days_per_week: int


class LoggedExercise(BaseModel):
    exercise: ExerciseRead
    last_on: date


class ProgressPoint(BaseModel):
    day: date
    weight: float | None
    reps: int


class LastSet(BaseModel):
    reps: int
    weight: float | None
