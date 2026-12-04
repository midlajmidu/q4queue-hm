"""Add shared floor layouts to queues."""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "z033_add_queue_floor_layout"
down_revision = "z032_add_payment_status"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("queues", sa.Column("floor_layout", postgresql.JSONB(), nullable=True))


def downgrade() -> None:
    op.drop_column("queues", "floor_layout")
