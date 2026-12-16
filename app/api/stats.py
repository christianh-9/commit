import uuid
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Query
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import distinct_on

from app.api.deps import CurrentUser, DbSession
from app.models import Exercise, User, Workout, WorkoutSet
from app.schemas.stats import (
    HeapmapDay,
    LoggedExercise,
    ProgressPoint,
    StreakStats,
    LastSet,
)
from app.schemas.workout import ExerciseRead
from app.services.streaks import compute_streaks

router = APIRouter(prefix="/stats", tags=["stats"])


def user_today(user: User) -> date:
    return datetime.now(ZoneInfo(user.timezone)).date()


@router.get("/heatmap", response_model=list[HeapmapDay])
async def heatmap(
    user: CurrentUser, db: DbSession, days: int = Query(default=365, ge=7, le=730)
) -> list[HeapmapDay]:
    start = user_today(user) - timedelta(days=days - 1)
    stmt = (
        select(Workout.performed_on, func.count(Workout.id))
        .where(Workout.user_id == user.id, Workout.performed_on >= start)
        .group_by(Workout.performed_on)
        .order_by(Workout.performed_on)
    )
    result = await db.execute(stmt)
    return [HeapmapDay(day=day, count=count) for day, count in result.all()]


@router.get("/streak", response_model=StreakStats)
async def streak(user: CurrentUser, db: DbSession) -> StreakStats:
    result = await db.scalars(
        select(Workout.performed_on).where(Workout.user_id == user.id).distinct()
    )
    return compute_streaks(
        set(result.all()), user.target_days_per_week, user_today(user)
    )


@router.get("/exercises", response_model=list[LoggedExercise])
async def logged_exercises(user: CurrentUser, db: DbSession) -> list[LoggedExercise]:
    last_on = func.max(Workout.performed_on).label("last_on")
    stmt = (
        select(Exercise, last_on)
        .join(WorkoutSet, WorkoutSet.exercise_id == Exercise.id)
        .join(Workout, Workout.id == WorkoutSet.workout_id)
        .where(Workout.user_id == user.id)
        .group_by(Exercise.id)
        .order_by(last_on.desc(), Exercise.name)
    )
    result = await db.execute(stmt)
    return [
        LoggedExercise(exercise=ExerciseRead.model_validate(ex), last_on=day)
        for ex, day in result.all()
    ]


@router.get("/exercises/{exercise_id}/progress", response_model=list[ProgressPoint])
async def exercise_progress(
    exercise_id: uuid.UUID, user: CurrentUser, db: DbSession
) -> list[ProgressPoint]:
    stmt = (
        select(Workout.performed_on, WorkoutSet.weight, WorkoutSet.reps)
        .join(Workout, Workout.id == WorkoutSet.workout_id)
        .where(Workout.user_id == user.id, WorkoutSet.exercise_id == exercise_id)
        .ext(distinct_on(Workout.performed_on))
        .order_by(
            Workout.performed_on,
            WorkoutSet.weight.desc().nulls_last(),
            WorkoutSet.reps.desc(),
        )
    )
    result = await db.execute(stmt)
    return [
        ProgressPoint(day=day, weight=weight, reps=reps)
        for day, weight, reps in result.all()
    ]


@router.get("/exercises/{exercise_id}/last", response_model=list[LastSet])
async def last_sets(
    exercise_id: uuid.UUID, user: CurrentUser, db: DbSession
) -> list[LastSet]:
    latest = (
        select(Workout.id)
        .join(WorkoutSet, WorkoutSet.workout_id == Workout.id)
        .where(Workout.user_id == user.id, WorkoutSet.exercise_id == exercise_id)
        .order_by(Workout.performed_on.desc(), Workout.created_at.desc())
        .limit(1)
        .scalar_subquery()
    )
    stmt = (
        select(WorkoutSet.reps, WorkoutSet.weight)
        .where(WorkoutSet.workout_id == latest, WorkoutSet.exercise_id == exercise_id)
        .order_by(WorkoutSet.set_number)
    )
    result = await db.execute(stmt)
    return [LastSet(reps=reps, weight=weight) for reps, weight in result.all()]
