from datetime import date

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.auth import update_me
from app.models import Exercise, User, Workout, WorkoutSet
from app.schemas.user import UserUpdate


def make_user(email: str) -> User:
    return User(
        email=email,
        password_hash=None,
        display_name="Lifter",
        target_days_per_week=3,
        timezone="America/Los_Angeles",
    )


async def setup(db: AsyncSession) -> tuple[User, User]:
    me, other = make_user("me@example.com"), make_user("other@example.com")
    squat = Exercise(name="Back Squat", muscle_group="legs")
    db.add_all([me, other, squat])
    await db.flush()
    for user in (me, other):
        db.add(
            Workout(
                user_id=user.id,
                performed_on=date(2026, 1, 5),
                sets=[
                    WorkoutSet(exercise_id=squat.id, set_number=1, reps=5, weight=225),
                    WorkoutSet(
                        exercise_id=squat.id, set_number=2, reps=10, weight=None
                    ),
                ],
            )
        )
    await db.commit()
    await db.refresh(me)
    await db.refresh(other)
    return me, other


async def weights(db: AsyncSession, user: User) -> list[float | None]:
    result = await db.scalars(
        select(WorkoutSet.weight)
        .join(Workout)
        .where(Workout.user_id == user.id)
        .order_by(WorkoutSet.set_number)
    )
    return list(result.all())


async def test_new_users_use_lb(db: AsyncSession) -> None:
    me, _ = await setup(db)
    assert me.weight_unit == "lb"


async def test_switching_to_kg_converts_weights(db: AsyncSession) -> None:
    me, _ = await setup(db)
    updated = await update_me(UserUpdate(weight_unit="kg"), me, db)
    assert updated.weight_unit == "kg"
    assert await weights(db, me) == [102.0583, None]


async def test_switching_back_restores_weights(db: AsyncSession) -> None:
    me, _ = await setup(db)
    await update_me(UserUpdate(weight_unit="kg"), me, db)
    await update_me(UserUpdate(weight_unit="lb"), me, db)
    assert await weights(db, me) == [225.0, None]


async def test_same_unit_does_not_convert(db: AsyncSession) -> None:
    me, _ = await setup(db)
    await update_me(UserUpdate(weight_unit="lb"), me, db)
    assert await weights(db, me) == [225.0, None]


async def test_other_users_weights_untouched(db: AsyncSession) -> None:
    me, other = await setup(db)
    await update_me(UserUpdate(weight_unit="kg"), me, db)
    assert await weights(db, other) == [225.0, None]


async def test_405_survives_many_switches(db: AsyncSession) -> None:
    me, _ = await setup(db)
    sets = await db.scalars(select(WorkoutSet).where(WorkoutSet.weight.is_not(None)))
    for s in sets:
        s.weight = 405
    await db.commit()

    for _ in range(10):
        await update_me(UserUpdate(weight_unit="kg"), me, db)
        await update_me(UserUpdate(weight_unit="lb"), me, db)

    [weight, _] = await weights(db, me)
    assert weight == pytest.approx(405, abs=0.005)
