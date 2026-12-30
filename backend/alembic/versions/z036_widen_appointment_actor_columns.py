"""Widen appointments.booked_by and appointments.checked_in_by from VARCHAR(30) to VARCHAR(255)."""

from alembic import op
import sqlalchemy as sa

revision = "z036_widen_appt_actor_cols"
down_revision = "z035_rename_hospital_roles"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.alter_column(
        "appointments",
        "booked_by",
        existing_type=sa.String(length=30),
        type_=sa.String(length=255),
        existing_nullable=False,
        existing_server_default="customer_online",
    )
    op.alter_column(
        "appointments",
        "checked_in_by",
        existing_type=sa.String(length=30),
        type_=sa.String(length=255),
        existing_nullable=True,
    )


def downgrade() -> None:
    op.execute("UPDATE appointments SET booked_by = LEFT(booked_by, 30) WHERE LENGTH(booked_by) > 30")
    op.execute("UPDATE appointments SET checked_in_by = LEFT(checked_in_by, 30) WHERE checked_in_by IS NOT NULL AND LENGTH(checked_in_by) > 30")
    op.alter_column(
        "appointments",
        "booked_by",
        existing_type=sa.String(length=255),
        type_=sa.String(length=30),
        existing_nullable=False,
        existing_server_default="customer_online",
    )
    op.alter_column(
        "appointments",
        "checked_in_by",
        existing_type=sa.String(length=255),
        type_=sa.String(length=30),
        existing_nullable=True,
    )
