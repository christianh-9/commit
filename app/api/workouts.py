import uuid
from datetime import date, datetime
from zoneinfo import ZoneInfo

from fastapi import APIRouter, HTTPException, Query, status
from sqlalchemy import delete, func, or_, select
from sqlalchemy.orm import selectinload

from app.api.deps import CurrentUser, DbSession
from app.models import (
    Exercise,
    TemplateExercise,
    User,
    Workout,
    WorkoutSet,
    WorkoutTemplate,
)
from app.schemas.workout import (
    ExerciseCreate,
    ExerciseRead,
    ExerciseRename,
    WorkoutCreate,
    WorkoutRead,
)

router = APIRouter(tags=["workouts"])


async def get_workout_for_user(
    db: DbSession, workout_id: uuid.UUID, user_id: uuid.UUID
) -> Workout:
    stmt = (
        select(Workout)
        .where(Workout.id == workout_id, Workout.user_id == user_id)
        .options(selectinload(Workout.sets).selectinload(WorkoutSet.exercise))
        .execution_options(populate_existing=True)
    )
    workout = await db.scalar(stmt)
    if workout is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Workout not found")
    return workout


@router.get("/exercises", response_model=list[ExerciseRead])
async def list_exercises(user: CurrentUser, db: DbSession) -> list[Exercise]:
    result = await db.scalars(
        select(Exercise)
        .where(
            or_(Exercise.user_id.is_(None), Exercise.user_id == user.id),
            Exercise.archived_at.is_(None),
        )
        .order_by(Exercise.muscle_group, Exercise.name)
    )
    return list(result.all())


async def validate_workout(data: WorkoutCreate, user: User, db: DbSession) -> None:
    today = datetime.now(ZoneInfo(user.timezone)).date()
    if data.performed_on > today:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Workout date cannot be in the future",
        )
    await check_exercises({s.exercise_id for s in data.sets}, user, db)


def build_sets(data: WorkoutCreate) -> list[WorkoutSet]:
    return [
        WorkoutSet(
            exercise_id=s.exercise_id,
            set_number=i,
            reps=s.reps,
            weight=s.weight,
        )
        for i, s in enumerate(data.sets, start=1)
    ]


@router.post(
    "/workouts", response_model=WorkoutRead, status_code=status.HTTP_201_CREATED
)
async def create_workout(
    data: WorkoutCreate, user: CurrentUser, db: DbSession
) -> Workout:
    await validate_workout(data, user, db)
    workout = Workout(
        user_id=user.id,
        performed_on=data.performed_on,
        duration_min=data.duration_min,
        notes=data.notes,
        sets=build_sets(data),
    )

    db.add(workout)
    await db.commit()
    return await get_workout_for_user(db, workout.id, user.id)


@router.put("/workouts/{workout_id}", response_model=WorkoutRead)
async def update_workout(
    workout_id: uuid.UUID, data: WorkoutCreate, user: CurrentUser, db: DbSession
) -> Workout:
    workout = await get_workout_for_user(db, workout_id, user.id)
    await validate_workout(data, user, db)

    workout.performed_on = data.performed_on
    workout.duration_min = data.duration_min
    workout.notes = data.notes

    workout.sets = build_sets(data)

    await db.commit()
    return await get_workout_for_user(db, workout.id, user.id)


@router.get("/workouts", response_model=list[WorkoutRead])
async def list_workouts(
    user: CurrentUser,
    db: DbSession,
    start: date | None = None,
    end: date | None = None,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
) -> list[Workout]:
    stmt = select(Workout).where(Workout.user_id == user.id)
    if start is not None:
        stmt = stmt.where(Workout.performed_on >= start)
    if end is not None:
        stmt = stmt.where(Workout.performed_on <= end)
    stmt = (
        stmt.order_by(Workout.performed_on.desc(), Workout.created_at.desc())
        .limit(limit)
        .offset(offset)
    )
    result = await db.scalars(stmt)
    return list(result.all())


@router.get("/workouts/{workout_id}", response_model=WorkoutRead)
async def get_workout(
    workout_id: uuid.UUID, user: CurrentUser, db: DbSession
) -> Workout:
    return await get_workout_for_user(db, workout_id, user.id)


@router.delete("/workouts/{workout_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_workout(
    workout_id: uuid.UUID, user: CurrentUser, db: DbSession
) -> None:
    workout = await get_workout_for_user(db, workout_id, user.id)
    await db.delete(workout)
    await db.commit()


async def name_taken(
    db: DbSession, user: User, name: str, exclude_id: uuid.UUID | None = None
) -> bool:
    stmt = select(Exercise.id).where(
        func.lower(Exercise.name) == name.lower(),
        or_(Exercise.user_id.is_(None), Exercise.user_id == user.id),
    )
    if exclude_id:
        stmt = stmt.where(Exercise.id != exclude_id)
    return await db.scalar(stmt) is not None


@router.post(
    "/exercises", response_model=ExerciseRead, status_code=status.HTTP_201_CREATED
)
async def create_exercise(
    data: ExerciseCreate, user: CurrentUser, db: DbSession
) -> Exercise:
    archived = await db.scalar(
        select(Exercise).where(
            Exercise.user_id == user.id,
            Exercise.archived_at.is_not(None),
            func.lower(Exercise.name) == data.name.lower(),
        )
    )
    if archived is not None:
        archived.archived_at = None
        archived.name = data.name
        archived.muscle_group = data.muscle_group
        await db.commit()
        return archived

    if await name_taken(db, user, data.name):
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            detail="You already have an exercise with that name",
        )
    exercise = Exercise(name=data.name, muscle_group=data.muscle_group, user_id=user.id)
    db.add(exercise)
    await db.commit()
    return exercise


@router.patch("/exercises/{exercise_id}", response_model=ExerciseRead)
async def rename_exercise(
    exercise_id: uuid.UUID, data: ExerciseRename, user: CurrentUser, db: DbSession
) -> Exercise:
    exercise = await db.scalar(
        select(Exercise).where(Exercise.id == exercise_id, Exercise.user_id == user.id)
    )
    if exercise is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Exercise not found")
    if await name_taken(db, user, data.name, exclude_id=exercise.id):
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            detail="You already have an exercise with that name",
        )
    exercise.name = data.name
    await db.commit()
    return exercise


@router.delete("/exercises/{exercise_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_exercise(
    exercise_id: uuid.UUID, user: CurrentUser, db: DbSession
) -> None:
    exercise = await db.scalar(
        select(Exercise).where(
            Exercise.id == exercise_id,
            Exercise.user_id == user.id,
            Exercise.archived_at.is_(None),
        )
    )

    if exercise is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Exercisen not found")
    await db.execute(
        delete(TemplateExercise).where(TemplateExercise.exercise_id == exercise.id)
    )
    await db.execute(
        delete(WorkoutTemplate).where(
            WorkoutTemplate.user_id == user.id, ~WorkoutTemplate.exercises.any()
        )
    )
    used = await db.scalar(
        select(WorkoutSet.id).where(WorkoutSet.exercise_id == exercise.id).limit(1)
    )
    if used is None:
        await db.delete(exercise)
    else:
        exercise.archived_at = func.now()
    await db.commit()


async def check_exercises(
    exercise_ids: set[uuid.UUID], user: User, db: DbSession
) -> None:
    found = set(
        await db.scalars(
            select(Exercise.id).where(
                Exercise.id.in_(exercise_ids),
                or_(Exercise.user_id.is_(None), Exercise.user_id == user.id),
            )
        )
    )
    missing = exercise_ids - found
    if missing:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"Unknown exercise id(s) : {', '.join(str(m) for m in missing)}",
        )
