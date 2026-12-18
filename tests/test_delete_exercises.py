from datetime import date

import pytest
from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.templates import create_template, list_templates
from app.api.workouts import create_exercise, delete_exercise, list_exercises
from app.models import Exercise, User, Workout, WorkoutSet
from app.schemas.template import TemplateCreate
from app.schemas.workout import ExerciseCreate


def make_user(email: str) -> User:
    return User(
        email=email,
        password_hash=None,
        display_name="Lifter",
        target_days_per_week=3,
        timezone="America/Los_Angeles",
    )


async def setup(db: AsyncSession) -> tuple[User, User, Exercise, Exercise]:
    me, other = make_user("me@example.com"), make_user("other@example.com")
    bench = Exercise(name="Bench Press", muscle_group="chest")
    db.add_all([me, other, bench])
    await db.commit()
    fly = await create_exercise(
        ExerciseCreate(name="Cable Fly", muscle_group="chest"), me, db
    )
    return me, other, bench, fly


async def log(db: AsyncSession, user: User, exercise: Exercise) -> Workout:
    workout = Workout(
        user_id=user.id,
        performed_on=date(2026, 1, 5),
        sets=[WorkoutSet(exercise_id=exercise.id, set_number=1, reps=10, weight=30)],
    )
    db.add(workout)
    await db.commit()
    return workout


async def status_of(call) -> int:
    with pytest.raises(HTTPException) as err:
        await call
    return err.value.status_code


async def names(db: AsyncSession, user: User) -> list[str]:
    return [e.name for e in await list_exercises(user, db)]


async def test_unused_is_deleted(db: AsyncSession) -> None:
    me, _, _, fly = await setup(db)
    await delete_exercise(fly.id, me, db)
    assert await db.scalar(select(Exercise).where(Exercise.id == fly.id)) is None


async def test_used_is_hidden_but_history_stays(db: AsyncSession) -> None:
    me, _, _, fly = await setup(db)
    workout = await log(db, me, fly)
    await delete_exercise(fly.id, me, db)

    hidden = await db.scalar(select(Exercise).where(Exercise.id == fly.id))
    assert hidden is not None
    assert hidden.archived_at is not None
    assert "Cable Fly" not in await names(db, me)
    kept = await db.scalars(
        select(WorkoutSet.exercise_id).where(WorkoutSet.workout_id == workout.id)
    )
    assert kept.all() == [fly.id]


async def test_removed_from_templates(db: AsyncSession) -> None:
    me, _, bench, fly = await setup(db)
    chest = TemplateCreate(name="Chest", exercise_ids=[bench.id, fly.id])
    await create_template(chest, me, db)
    await create_template(
        TemplateCreate(name="Fly only", exercise_ids=[fly.id]), me, db
    )
    await delete_exercise(fly.id, me, db)

    templates = await list_templates(me, db)
    assert [t.name for t in templates] == ["Chest"]
    assert [te.exercise.name for te in templates[0].exercises] == ["Bench Press"]


async def test_adding_again_restores_it(db: AsyncSession) -> None:
    me, _, _, fly = await setup(db)
    await log(db, me, fly)
    await delete_exercise(fly.id, me, db)

    again = ExerciseCreate(name="cable fly", muscle_group="shoulders")
    restored = await create_exercise(again, me, db)
    assert restored.id == fly.id
    assert restored.archived_at is None
    assert restored.muscle_group == "shoulders"
    assert "cable fly" in await names(db, me)


async def test_builtin_and_others_are_404(db: AsyncSession) -> None:
    me, other, bench, fly = await setup(db)
    assert await status_of(delete_exercise(bench.id, me, db)) == 404
    assert await status_of(delete_exercise(fly.id, other, db)) == 404


async def test_deleting_twice_is_404(db: AsyncSession) -> None:
    me, _, _, fly = await setup(db)
    await log(db, me, fly)
    await delete_exercise(fly.id, me, db)
    assert await status_of(delete_exercise(fly.id, me, db)) == 404
