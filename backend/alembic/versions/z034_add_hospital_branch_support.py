"""Add Hospital branch support: departments, floors, staff assignments, feedback, doctor/MR/cap fields."""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "z034_add_hospital_branch_support"
down_revision = "z033_add_queue_floor_layout"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # 1. Organization hospital_settings JSONB
    op.add_column(
        "organizations",
        sa.Column(
            "hospital_settings",
            postgresql.JSONB(),
            server_default=sa.text("'{}'::jsonb"),
            nullable=False,
        ),
    )

    # 2. hospital_departments
    op.create_table(
        "hospital_departments",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "org_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("organizations.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("name", sa.String(length=100), nullable=False),
        sa.Column("code", sa.String(length=16), nullable=True),
        sa.Column("sort_order", sa.Integer(), server_default="0", nullable=False),
        sa.Column("is_active", sa.Boolean(), server_default="true", nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
    )
    op.create_index("ix_hospital_departments_org_id", "hospital_departments", ["org_id"])
    op.execute(
        "CREATE UNIQUE INDEX uq_hospital_departments_org_lower_name "
        "ON hospital_departments (org_id, lower(name))"
    )

    # 3. hospital_floors
    op.create_table(
        "hospital_floors",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "org_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("organizations.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("name", sa.String(length=100), nullable=False),
        sa.Column("level", sa.Integer(), nullable=True),
        sa.Column("is_active", sa.Boolean(), server_default="true", nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
    )
    op.create_index("ix_hospital_floors_org_id", "hospital_floors", ["org_id"])
    op.execute(
        "CREATE UNIQUE INDEX uq_hospital_floors_org_lower_name "
        "ON hospital_floors (org_id, lower(name))"
    )

    # 4. staff_queue_assignments (many-to-many)
    op.create_table(
        "staff_queue_assignments",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "org_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("organizations.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "queue_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("queues.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.UniqueConstraint("user_id", "queue_id", name="uq_staff_queue_user_queue"),
    )
    op.create_index("ix_staff_queue_assignments_org_id", "staff_queue_assignments", ["org_id"])
    op.create_index("ix_staff_queue_assignments_user_id", "staff_queue_assignments", ["user_id"])
    op.create_index("ix_staff_queue_assignments_queue_id", "staff_queue_assignments", ["queue_id"])

    # 5. token_feedback (1-tap star rating after visit)
    op.create_table(
        "token_feedback",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "org_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("organizations.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "queue_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("queues.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "session_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("sessions.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "token_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("tokens.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("rating", sa.SmallInteger(), nullable=False),
        sa.Column(
            "tags",
            postgresql.JSONB(),
            server_default=sa.text("'[]'::jsonb"),
            nullable=False,
        ),
        sa.Column("comment", sa.String(length=500), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.UniqueConstraint("token_id", name="uq_token_feedback_token_id"),
        sa.CheckConstraint("rating >= 1 AND rating <= 5", name="ck_token_feedback_rating_range"),
    )
    op.create_index("ix_token_feedback_org_id", "token_feedback", ["org_id"])
    op.create_index("ix_token_feedback_queue_id", "token_feedback", ["queue_id"])
    op.create_index("ix_token_feedback_session_id", "token_feedback", ["session_id"])

    # 6. queues hospital columns (all nullable except default doctor_status)
    op.add_column(
        "queues",
        sa.Column(
            "department_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("hospital_departments.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.add_column(
        "queues",
        sa.Column(
            "floor_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("hospital_floors.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.add_column("queues", sa.Column("room_number", sa.String(length=30), nullable=True))
    op.add_column("queues", sa.Column("doctor_name", sa.String(length=150), nullable=True))
    op.add_column("queues", sa.Column("doctor_email", sa.String(length=255), nullable=True))
    op.add_column("queues", sa.Column("doctor_photo_url", sa.String(length=500), nullable=True))
    op.add_column("queues", sa.Column("session_token_cap", sa.Integer(), nullable=True))
    op.add_column(
        "queues",
        sa.Column("doctor_status", sa.String(length=24), server_default="available", nullable=True),
    )
    op.add_column("queues", sa.Column("last_notified_at", sa.DateTime(timezone=True), nullable=True))
    op.create_index("ix_queues_department_id", "queues", ["department_id"])
    op.create_index("ix_queues_floor_id", "queues", ["floor_id"])

    # 7. tokens & appointments MR No + external_patient_id
    op.add_column("tokens", sa.Column("mr_number", sa.String(length=64), nullable=True))
    op.add_column("tokens", sa.Column("external_patient_id", sa.String(length=128), nullable=True))
    op.create_index("ix_tokens_org_mr_number", "tokens", ["org_id", "mr_number"])

    op.add_column("appointments", sa.Column("mr_number", sa.String(length=64), nullable=True))
    op.add_column("appointments", sa.Column("external_patient_id", sa.String(length=128), nullable=True))
    op.create_index("ix_appointments_org_mr_number", "appointments", ["org_id", "mr_number"])


def downgrade() -> None:
    op.drop_index("ix_appointments_org_mr_number", table_name="appointments")
    op.drop_column("appointments", "external_patient_id")
    op.drop_column("appointments", "mr_number")

    op.drop_index("ix_tokens_org_mr_number", table_name="tokens")
    op.drop_column("tokens", "external_patient_id")
    op.drop_column("tokens", "mr_number")

    op.drop_index("ix_queues_floor_id", table_name="queues")
    op.drop_index("ix_queues_department_id", table_name="queues")
    op.drop_column("queues", "last_notified_at")
    op.drop_column("queues", "doctor_status")
    op.drop_column("queues", "session_token_cap")
    op.drop_column("queues", "doctor_photo_url")
    op.drop_column("queues", "doctor_email")
    op.drop_column("queues", "doctor_name")
    op.drop_column("queues", "room_number")
    op.drop_column("queues", "floor_id")
    op.drop_column("queues", "department_id")

    op.drop_index("ix_token_feedback_session_id", table_name="token_feedback")
    op.drop_index("ix_token_feedback_queue_id", table_name="token_feedback")
    op.drop_index("ix_token_feedback_org_id", table_name="token_feedback")
    op.drop_table("token_feedback")

    op.drop_index("ix_staff_queue_assignments_queue_id", table_name="staff_queue_assignments")
    op.drop_index("ix_staff_queue_assignments_user_id", table_name="staff_queue_assignments")
    op.drop_index("ix_staff_queue_assignments_org_id", table_name="staff_queue_assignments")
    op.drop_table("staff_queue_assignments")

    op.execute("DROP INDEX IF EXISTS uq_hospital_floors_org_lower_name")
    op.drop_index("ix_hospital_floors_org_id", table_name="hospital_floors")
    op.drop_table("hospital_floors")

    op.execute("DROP INDEX IF EXISTS uq_hospital_departments_org_lower_name")
    op.drop_index("ix_hospital_departments_org_id", table_name="hospital_departments")
    op.drop_table("hospital_departments")

    op.drop_column("organizations", "hospital_settings")
