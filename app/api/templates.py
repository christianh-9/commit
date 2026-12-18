import uuid

from fastapi import APIRouter, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import selectinload

from app.api.deps import CurrentUser, DbSession
from app.api.workouts import check_exercises
from app.models import TemplateExercise, User, WorkoutTemplate
from app.schemas.template import TemplateCreate, TemplateRead, TemplateRename

router = APIRouter(prefix="/templates", tags=["templates"])


async def get_template_for_user(
    db: DbSession, template_id: uuid.UUID, user_id: uuid.UUID
) -> WorkoutTemplate:
    stmt = (
        select(WorkoutTemplate)
        .where(WorkoutTemplate.id == template_id, WorkoutTemplate.user_id == user_id)
        .options(
            selectinload(WorkoutTemplate.exercises).selectinload(
                TemplateExercise.exercise
            )
        )
        .execution_options(populate_existing=True)
    )
    template = await db.scalar(stmt)
    if template is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Template not found")
    return template


async def template_name_taken(
    db: DbSession, user: User, name: str, exclude_id: uuid.UUID | None = None
) -> bool:
    stmt = select(WorkoutTemplate.id).where(
        WorkoutTemplate.user_id == user.id,
        func.lower(WorkoutTemplate.name) == name.lower(),
    )

    if exclude_id:
        stmt = stmt.where(WorkoutTemplate.id != exclude_id)
    return await db.scalar(stmt) is not None


@router.get("", response_model=list[TemplateRead])
async def list_templates(user: CurrentUser, db: DbSession) -> list[WorkoutTemplate]:
    result = await db.scalars(
        select(WorkoutTemplate)
        .where(WorkoutTemplate.user_id == user.id)
        .order_by(func.lower(WorkoutTemplate.name))
    )
    return list(result.all())


@router.post("", response_model=TemplateRead, status_code=status.HTTP_201_CREATED)
async def create_template(
    data: TemplateCreate, user: CurrentUser, db: DbSession
) -> WorkoutTemplate:
    if await template_name_taken(db, user, data.name):
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            detail="You already have a template with that name",
        )
    await check_exercises(set(data.exercise_ids), user, db)
    template = WorkoutTemplate(
        user_id=user.id,
        name=data.name,
        exercises=[
            TemplateExercise(exercise_id=ex_id, position=i)
            for i, ex_id in enumerate(data.exercise_ids, start=1)
        ],
    )
    db.add(template)
    await db.commit()
    return await get_template_for_user(db, template.id, user.id)


@router.patch("/{template_id}", response_model=TemplateRead)
async def rename_template(
    template_id: uuid.UUID, data: TemplateRename, user: CurrentUser, db: DbSession
) -> WorkoutTemplate:
    template = await get_template_for_user(db, template_id, user.id)
    if await template_name_taken(db, user, data.name, exclude_id=template.id):
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            detail="You already have a template with that name",
        )
    template.name = data.name
    await db.commit()
    return template


@router.put("/{template_id}", response_model=TemplateRead)
async def update_template(
    template_id: uuid.UUID, data: TemplateCreate, user: CurrentUser, db: DbSession
) -> WorkoutTemplate:
    template = await get_template_for_user(db, template_id, user.id)
    if await template_name_taken(db, user, data.name, exclude_id=template.id):
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            detail="You already have a template with that name",
        )
    await check_exercises(set(data.exercise_ids), user, db)

    template.name = data.name

    template.exercises.clear()
    await db.flush()
    template.exercises.extend(
        TemplateExercise(exercise_id=ex_id, position=i)
        for i, ex_id in enumerate(data.exercise_ids, start=1)
    )
    await db.commit()
    return await get_template_for_user(db, template.id, user.id)


@router.delete("/{template_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_template(
    template_id: uuid.UUID, user: CurrentUser, db: DbSession
) -> None:
    template = await get_template_for_user(db, template_id, user.id)
    await db.delete(template)
    await db.commit()
