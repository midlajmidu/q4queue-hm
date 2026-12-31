"""
app/models/counter.py
Normalized assignment table for Counter System branches:
  - CounterStaffAssignment: maps a counter_staff user to specific (queue_id, line_number) counter(s).
"""
import uuid
from datetime import datetime

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base_class import Base


class CounterStaffAssignment(Base):
    __tablename__ = "counter_staff_assignments"

    __table_args__ = (
        UniqueConstraint("user_id", "queue_id", "line_number", name="uq_counter_staff_user_queue_line"),
        CheckConstraint("line_number >= 1", name="ck_counter_staff_line_positive"),
        Index("ix_counter_staff_assignments_org_id", "org_id"),
        Index("ix_counter_staff_assignments_user_id", "user_id"),
        Index("ix_counter_staff_assignments_queue_id", "queue_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    org_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("organizations.id", ondelete="CASCADE"),
        nullable=False,
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
    )
    queue_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("queues.id", ondelete="CASCADE"),
        nullable=False,
    )
    line_number: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
