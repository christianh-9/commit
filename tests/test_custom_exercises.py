import uuid
from datetime import date

import pytest
from fastapi import HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.workouts import (
    create_exercise,
    create_workout,
    list_exercises,
    rename_exercise,
)
from app.models import Exercise, User
from app.schemas.workout import ExerciseCreate, ExerciseRename, SetCreate, WorkoutCreate


def make_user(email: str) -> User:
    return User(
        email=email,
        password_hash=None,
        display_name="Lifter",
        target_days_per_week=3,
        timezone="America/Los_Angeles",
    )


async def setup(db: AsyncSession) -> tuple[User, User, Exercise]:
    me, other = make_user("me@example.com"), make_user("other@example.com")
    bench = Exercise(name="Bench Press", muscle_group="chest")
    db.add_all([me, other, bench])
    await db.commit()
    return me, other, bench


def new(name: str, group: str = "chest") -> ExerciseCreate:
    return ExerciseCreate(name=name, muscle_group=group)


async def status_of(call) -> int:
    with pytest.raises(HTTPException) as err:
        await call
    return err.value.status_code


async def test_create_belongs_to_creator(db: AsyncSession) -> None:
    me, _, _ = await setup(db)
    ex = await create_exercise(new("  Cable Fly "), me, db)
    assert ex.user_id == me.id
    assert ex.name == "Cable Fly"


async def test_cannot_reuse_builtin_name(db: AsyncSession) -> None:
    me, _, _ = await setup(db)
    assert await status_of(create_exercise(new("bench press"), me, db)) == 409


async def test_cannot_reuse_own_name_in_any_case(db: AsyncSession) -> None:
    me, _, _ = await setup(db)
    await create_exercise(new("Cable Fly"), me, db)
    assert await status_of(create_exercise(new("CABLE FLY"), me, db)) == 409


async def test_two_users_can_share_a_name(db: AsyncSession) -> None:
    me, other, _ = await setup(db)
    await create_exercise(new("Cable Fly"), me, db)
    ex = await create_exercise(new("Cable Fly"), other, db)
    assert ex.user_id == other.id


async def test_list_shows_builtins_and_own_only(db: AsyncSession) -> None:
    me, other, _ = await setup(db)
    await create_exercise(new("Cable Fly"), me, db)
    await create_exercise(new("Hack Squat", "legs"), other, db)

    names = {e.name for e in await list_exercises(me, db)}
    assert names == {"Bench Press", "Cable Fly"}


async def test_rename_own_exercise(db: AsyncSession) -> None:
    me, _, _ = await setup(db)
    ex = await create_exercise(new("Cabel Fly"), me, db)

    await rename_exercise(ex.id, ExerciseRename(name="Cable Fly"), me, db)
    assert "Cable Fly" in {e.name for e in await list_exercises(me, db)}

    # changing only the capitalization isn't a clash with itself
    renamed = await rename_exercise(ex.id, ExerciseRename(name="cable fly"), me, db)
    assert renamed.name == "cable fly"


async def test_cannot_rename_builtin_or_someone_elses(db: AsyncSession) -> None:
    me, other, bench = await setup(db)
    theirs = await create_exercise(new("Cable Fly"), other, db)
    rename = ExerciseRename(name="Mine Now")

    assert await status_of(rename_exercise(bench.id, rename, me, db)) == 404
    assert await status_of(rename_exercise(theirs.id, rename, me, db)) == 404
    assert await status_of(rename_exercise(uuid.uuid4(), rename, me, db)) == 404


async def test_cannot_rename_to_taken_name(db: AsyncSession) -> None:
    me, _, _ = await setup(db)
    await create_exercise(new("Cable Fly"), me, db)
    ex = await create_exercise(new("Pec Deck"), me, db)

    taken = ExerciseRename(name="cable fly")
    builtin = ExerciseRename(name="Bench Press")
    assert await status_of(rename_exercise(ex.id, taken, me, db)) == 409
    assert await status_of(rename_exercise(ex.id, builtin, me, db)) == 409


async def test_workout_rejects_someone_elses_exercise(db: AsyncSession) -> None:
    me, other, _ = await setup(db)
    theirs = await create_exercise(new("Cable Fly"), other, db)
    data = WorkoutCreate(
        performed_on=date(2026, 1, 5),
        sets=[SetCreate(exercise_id=theirs.id, reps=10)],
    )
    assert await status_of(create_workout(data, me, db)) == 422
