"""add user_id to exercises

Revision ID: a38ef51371e2
Revises: 6041b0e1d541
Create Date: 2026-12-14 11:17:24.760124

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "a38ef51371e2"
down_revision: str | Sequence[str] | None = "6041b0e1d541"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("exercises", sa.Column("user_id", sa.Uuid(), nullable=True))
    op.create_foreign_key(
        op.f("fk_exercises_user_id_users"),
        "exercises",
        "users",
        ["user_id"],
        ["id"],
        ondelete="CASCADE",
    )
    op.create_index(op.f("ix_exercises_user_id"), "exercises", ["user_id"])
    op.drop_constraint(op.f("uq_exercises_name"), "exercises", type_="unique")
    op.create_index(
        "uq_exercises_builtin_name",
        "exercises",
        [sa.text("lower(name)")],
        unique=True,
        postgresql_where=sa.text("user_id IS NULL"),
    )
    op.create_index(
        "uq_exercises_user_id_name",
        "exercises",
        ["user_id", sa.text("lower(name)")],
        unique=True,
        postgresql_where=sa.text("user_id IS NOT NULL"),
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.execute(
        "DELETE FROM workout_sets WHERE exercise_id IN "
        "(SELECT id FROM exercises WHERE user_id IS NOT NULL)"
    )
    op.execute("DELETE FROM exercises WHERE user_id IS NOT NULL")
    op.drop_index("uq_exercises_user_id_name", table_name="exercises")
    op.drop_index("uq_exercises_builtin_name", table_name="exercises")
    op.create_unique_constraint(op.f("uq_exercises_name"), "exercises", ["name"])
    op.drop_index(op.f("ix_exercises_user_id"), table_name="exercises")
    op.drop_constraint(
        op.f("fk_exercises_user_id_users"), "exercises", type_="foreignkey"
    )
    op.drop_column("exercises", "user_id")
