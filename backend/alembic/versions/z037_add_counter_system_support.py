"""Add Counter System support: queues.lane_config and counter_staff_assignments table."""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "z037_add_counter_system_support"
down_revision = "z036_widen_appt_actor_cols"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "queues",
        sa.Column("lane_config", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
    )

    op.create_table(
        "counter_staff_assignments",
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
        sa.Column("line_number", sa.Integer(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint("line_number >= 1", name="ck_counter_staff_line_positive"),
        sa.UniqueConstraint("user_id", "queue_id", "line_number", name="uq_counter_staff_user_queue_line"),
    )
    op.create_index("ix_counter_staff_assignments_org_id", "counter_staff_assignments", ["org_id"])
    op.create_index("ix_counter_staff_assignments_user_id", "counter_staff_assignments", ["user_id"])
    op.create_index("ix_counter_staff_assignments_queue_id", "counter_staff_assignments", ["queue_id"])


def downgrade() -> None:
    op.drop_index("ix_counter_staff_assignments_queue_id", table_name="counter_staff_assignments")
    op.drop_index("ix_counter_staff_assignments_user_id", table_name="counter_staff_assignments")
    op.drop_index("ix_counter_staff_assignments_org_id", table_name="counter_staff_assignments")
    op.drop_table("counter_staff_assignments")
    op.drop_column("queues", "lane_config")
