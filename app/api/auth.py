from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy import Numeric, cast, func, select, update

from app.api.deps import CurrentUser, DbSession
from app.core.security import create_access_token, hash_password, verify_password
from app.models import User, Workout, WorkoutSet
from app.schemas.user import Token, UserCreate, UserRead, UserUpdate

router = APIRouter(tags=["auth"])


@router.post(
    "/auth/register", response_model=UserRead, status_code=status.HTTP_201_CREATED
)
async def register(data: UserCreate, db: DbSession) -> User:
    email = data.email.lower()
    existing = await db.scalar(select(User).where(User.email == email))
    if existing is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Email already registered")

    user = User(
        email=email,
        password_hash=hash_password(data.password),
        display_name=data.display_name,
        timezone=data.timezone,
        target_days_per_week=data.target_days_per_week,
    )

    db.add(user)
    await db.commit()
    await db.refresh(user)
    return user


@router.post("/auth/login", response_model=Token)
async def login(
    form: Annotated[OAuth2PasswordRequestForm, Depends()], db: DbSession
) -> Token:
    user = await db.scalar(select(User).where(User.email == form.username.lower()))
    if (
        user is None
        or user.password_hash is None
        or not verify_password(form.password, user.password_hash)
    ):
        raise HTTPException(
            status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )

    return Token(access_token=create_access_token(str(user.id)))


@router.get("/users/me", response_model=UserRead)
async def read_me(user: CurrentUser) -> User:
    return user


@router.patch("/users/me", response_model=UserRead)
async def update_me(data: UserUpdate, user: CurrentUser, db: DbSession) -> User:
    changes = data.model_dump(exclude_unset=True, exclude_none=True)

    unit = changes.get("weight_unit")
    if unit and unit != user.weight_unit:
        factor = 0.45359237 if unit == "kg" else 1 / 0.45359237
        await db.execute(
            update(WorkoutSet)
            .where(
                WorkoutSet.workout_id.in_(
                    select(Workout.id).where(Workout.user_id == user.id)
                ),
                WorkoutSet.weight.is_not(None),
            )
            .values(weight=func.round(WorkoutSet.weight * cast(factor, Numeric), 2))
        )

    for field, value in changes.items():
        setattr(user, field, value)
    await db.commit()
    await db.refresh(user)
    return user


@router.delete("/users/me", status_code=status.HTTP_204_NO_CONTENT)
async def delete_me(user: CurrentUser, db: DbSession) -> None:
    # workouts, sets and google links go with it (ON DELETE CASCADE)
    await db.delete(user)
    await db.commit()
