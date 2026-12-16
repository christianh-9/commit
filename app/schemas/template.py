import uuid

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.workout import ExerciseName, ExerciseRead


class TemplateCreate(BaseModel):
    name: ExerciseName
    exercise_ids: list[uuid.UUID] = Field(min_length=1, max_length=30)


class TemplateRename(BaseModel):
    name: ExerciseName


class TemplateExerciseRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    exercise: ExerciseRead


class TemplateRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    exercises: list[TemplateExerciseRead]
