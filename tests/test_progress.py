import uuid
from datetime import date

from sqlalchemy.ext.asyncio import AsyncSession

from app.api.stats import exercise_progress, logged_exercises, last_sets
from app.models import Exercise, User, Workout, WorkoutSet

DAY1 = date(2026, 1, 5)
DAY2 = date(2026, 1, 12)


def make_user(email: str) -> User:
    return User(
        email=email,
        password_hash=None,
        display_name="Lifter",
        target_days_per_week=3,
        timezone="America/Los_Angeles",
    )


def workout(
    user: User, day: date, *sets: tuple[Exercise, int, float | None]
) -> Workout:
    return Workout(
        user_id=user.id,
        performed_on=day,
        sets=[
            WorkoutSet(exercise_id=ex.id, set_number=n, reps=reps, weight=weight)
            for n, (ex, reps, weight) in enumerate(sets, start=1)
        ],
    )


async def setup(db: AsyncSession) -> tuple[User, User, Exercise, Exercise]:
    me, other = make_user("me@example.com"), make_user("other@example.com")
    bench = Exercise(name="Bench Press", muscle_group="chest")
    pullup = Exercise(name="Pull-up", muscle_group="back")
    db.add_all([me, other, bench, pullup])
    await db.flush()
    return me, other, bench, pullup


async def progress(db: AsyncSession, user: User, ex: Exercise) -> list[tuple]:
    points = await exercise_progress(ex.id, user, db)
    return [(p.day, p.weight, p.reps) for p in points]


async def test_keeps_heaviest_set_per_day_with_most_reps_on_ties(
    db: AsyncSession,
) -> None:
    me, _, bench, _ = await setup(db)
    db.add(workout(me, DAY1, (bench, 5, 100), (bench, 3, 110), (bench, 5, 110)))
    await db.commit()

    assert await progress(db, me, bench) == [(DAY1, 110, 5)]


async def test_ranks_by_reps_when_no_weight(db: AsyncSession) -> None:
    me, _, _, pullup = await setup(db)
    db.add(workout(me, DAY1, (pullup, 10, None), (pullup, 12, None), (pullup, 8, None)))
    await db.commit()

    assert await progress(db, me, pullup) == [(DAY1, None, 12)]


async def test_weighted_set_beats_unweighted_on_same_day(db: AsyncSession) -> None:
    me, _, _, pullup = await setup(db)
    db.add(workout(me, DAY1, (pullup, 15, None), (pullup, 5, 10)))
    await db.commit()

    assert await progress(db, me, pullup) == [(DAY1, 10, 5)]


async def test_two_workouts_on_one_day_give_one_point(db: AsyncSession) -> None:
    me, _, bench, _ = await setup(db)
    db.add_all(
        [
            workout(me, DAY1, (bench, 5, 100)),
            workout(me, DAY1, (bench, 5, 105)),
            workout(me, DAY2, (bench, 5, 107.5)),
        ]
    )
    await db.commit()

    assert await progress(db, me, bench) == [(DAY1, 105, 5), (DAY2, 107.5, 5)]


async def test_ignores_other_users(db: AsyncSession) -> None:
    me, other, bench, _ = await setup(db)
    db.add(workout(other, DAY1, (bench, 5, 200)))
    await db.commit()

    assert await progress(db, me, bench) == []
    assert await logged_exercises(me, db) == []


async def test_unknown_exercise_is_empty(db: AsyncSession) -> None:
    me, _, bench, _ = await setup(db)
    db.add(workout(me, DAY1, (bench, 5, 100)))
    await db.commit()

    assert await exercise_progress(uuid.uuid4(), me, db) == []


async def test_logged_exercises_most_recent_first(db: AsyncSession) -> None:
    me, _, bench, pullup = await setup(db)
    db.add_all(
        [
            workout(me, DAY1, (bench, 5, 100), (pullup, 10, None)),
            workout(me, DAY2, (bench, 5, 105)),
        ]
    )
    await db.commit()

    logged = await logged_exercises(me, db)
    assert [(e.exercise.name, e.last_on) for e in logged] == [
        ("Bench Press", DAY2),
        ("Pull-up", DAY1),
    ]


async def test_last_sets_comes_from_newest_workout(db: AsyncSession) -> None:
    me, other, bench, pullup = await setup(db)
    db.add_all(
        [
            workout(me, DAY1, (bench, 5, 100)),
            workout(me, DAY2, (bench, 5, 110), (bench, 3, 120)),
        ]
    )
    await db.flush()
    result = await last_sets(bench.id, me, db)
    assert [(s.reps, s.weight) for s in result] == [(5, 110), (3, 120)]


async def test_last_sets_only_that_exercise(db: AsyncSession) -> None:
    me, other, bench, pullup = await setup(db)
    db.add(workout(me, DAY1, (bench, 5, 100), (pullup, 10, None)))
    await db.flush()
    result = await last_sets(bench.id, me, db)
    assert [(s.reps, s.weight) for s in result] == [(5, 100)]


async def test_last_sets_never_logged(db: AsyncSession) -> None:
    me, other, bench, pullup = await setup(db)
    assert await last_sets(bench.id, me, db) == []


async def test_last_sets_ignores_other_users(db: AsyncSession) -> None:
    me, other, bench, pullup = await setup(db)
    db.add_all(
        [
            workout(me, DAY1, (bench, 5, 100)),
            workout(other, DAY2, (bench, 1, 200)),
        ]
    )
    await db.flush()
    result = await last_sets(bench.id, me, db)
    assert [(s.reps, s.weight) for s in result] == [(5, 100)]
