import pytest
from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.templates import (
    create_template,
    delete_template,
    list_templates,
    rename_template,
    update_template,
)
from app.models import Exercise, TemplateExercise, User
from app.schemas.template import TemplateCreate, TemplateRename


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
    squat = Exercise(name="Back Squat", muscle_group="legs")
    db.add_all([me, other, bench, squat])
    await db.commit()
    return me, other, bench, squat


def new(name: str, *exercises: Exercise) -> TemplateCreate:
    return TemplateCreate(name=name, exercise_ids=[ex.id for ex in exercises])


async def status_of(call) -> int:
    with pytest.raises(HTTPException) as err:
        await call
    return err.value.status_code


async def test_create_keeps_order(db: AsyncSession) -> None:
    me, _, bench, squat = await setup(db)
    template = await create_template(new("  Leg day ", squat, bench), me, db)
    assert template.name == "Leg day"
    assert [te.exercise.name for te in template.exercises] == [
        "Back Squat",
        "Bench Press",
    ]


async def test_list_only_mine_sorted(db: AsyncSession) -> None:
    me, other, bench, squat = await setup(db)
    await create_template(new("push day", bench), me, db)
    await create_template(new("Leg day", squat), me, db)
    await create_template(new("Arm day", bench), other, db)
    assert [t.name for t in await list_templates(me, db)] == ["Leg day", "push day"]


async def test_duplicate_name_any_case(db: AsyncSession) -> None:
    me, _, _, squat = await setup(db)
    await create_template(new("Leg day", squat), me, db)
    assert await status_of(create_template(new("leg DAY", squat), me, db)) == 409


async def test_others_can_reuse_name(db: AsyncSession) -> None:
    me, other, _, squat = await setup(db)
    await create_template(new("Leg day", squat), me, db)
    template = await create_template(new("Leg day", squat), other, db)
    assert template.user_id == other.id


async def test_cannot_use_others_exercise(db: AsyncSession) -> None:
    me, other, _, _ = await setup(db)
    theirs = Exercise(name="Cable Fly", muscle_group="chest", user_id=other.id)
    db.add(theirs)
    await db.commit()
    assert await status_of(create_template(new("Chest", theirs), me, db)) == 422


async def test_rename(db: AsyncSession) -> None:
    me, _, bench, squat = await setup(db)
    legs = await create_template(new("Leg day", squat), me, db)
    await create_template(new("Push day", bench), me, db)
    renamed = await rename_template(legs.id, TemplateRename(name="LEG DAY"), me, db)
    assert renamed.name == "LEG DAY"
    taken = rename_template(legs.id, TemplateRename(name="push day"), me, db)
    assert await status_of(taken) == 409


async def test_others_template_is_404(db: AsyncSession) -> None:
    me, other, _, squat = await setup(db)
    theirs = await create_template(new("Leg day", squat), other, db)
    rename = rename_template(theirs.id, TemplateRename(name="Mine"), me, db)
    assert await status_of(rename) == 404
    assert await status_of(delete_template(theirs.id, me, db)) == 404


async def test_delete_removes_exercises(db: AsyncSession) -> None:
    me, _, bench, squat = await setup(db)
    template = await create_template(new("Full body", squat, bench), me, db)
    await delete_template(template.id, me, db)
    left = await db.scalars(
        select(TemplateExercise).where(TemplateExercise.template_id == template.id)
    )
    assert left.all() == []
    assert await list_templates(me, db) == []


async def test_update_replaces_and_reorders(db: AsyncSession) -> None:
    me, _, bench, squat = await setup(db)
    template = await create_template(new("Leg day", squat, bench), me, db)
    updated = await update_template(template.id, new("Leg day", bench, squat), me, db)
    assert [te.exercise.name for te in updated.exercises] == [
        "Bench Press",
        "Back Squat",
    ]
    updated = await update_template(template.id, new("Leg day", bench), me, db)
    assert [te.exercise.name for te in updated.exercises] == ["Bench Press"]


async def test_update_renames(db: AsyncSession) -> None:
    me, _, _, squat = await setup(db)
    template = await create_template(new("Leg day", squat), me, db)
    updated = await update_template(template.id, new("  Lower body ", squat), me, db)
    assert updated.name == "Lower body"


async def test_update_keeps_own_name(db: AsyncSession) -> None:
    me, _, bench, squat = await setup(db)
    template = await create_template(new("Leg day", squat), me, db)
    updated = await update_template(template.id, new("LEG DAY", squat, bench), me, db)
    assert updated.name == "LEG DAY"


async def test_update_name_taken(db: AsyncSession) -> None:
    me, _, bench, squat = await setup(db)
    legs = await create_template(new("Leg day", squat), me, db)
    await create_template(new("Push day", bench), me, db)
    taken = update_template(legs.id, new("push day", squat), me, db)
    assert await status_of(taken) == 409


async def test_update_others_template_is_404(db: AsyncSession) -> None:
    me, other, _, squat = await setup(db)
    theirs = await create_template(new("Leg day", squat), other, db)
    assert (
        await status_of(update_template(theirs.id, new("Mine", squat), me, db)) == 404
    )


async def test_update_cannot_use_others_exercise(db: AsyncSession) -> None:
    me, other, _, squat = await setup(db)
    theirs = Exercise(name="Cable Fly", muscle_group="chest", user_id=other.id)
    db.add(theirs)
    await db.commit()
    template = await create_template(new("Leg day", squat), me, db)
    bad = update_template(template.id, new("Leg day", squat, theirs), me, db)
    assert await status_of(bad) == 422
