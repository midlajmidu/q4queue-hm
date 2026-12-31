"""
app/schemas/user.py
Pydantic schemas for user responses.
password_hash is DELIBERATELY excluded from all response schemas.
"""
import uuid
from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, EmailStr, Field


class UserResponse(BaseModel):
    """Safe public representation of a user — no password_hash."""

    id: uuid.UUID
    email: EmailStr
    first_name: str | None
    last_name: str | None
    org_id: uuid.UUID | None = None
    parent_organization_id: uuid.UUID | None = None
    role: str
    is_active: bool
    is_first_login: bool
    created_at: datetime
    access_token: str | None = None

    model_config = {"from_attributes": True}


class UserUpdateMe(BaseModel):
    """Payload for a user updating their own profile."""
    first_name: Optional[str] = None
    last_name: Optional[str] = None


class SuperAdminUserUpdate(BaseModel):
    """Payload for super admin updating any user profile."""
    first_name: Optional[str] = None
    last_name: Optional[str] = None
    email: Optional[EmailStr] = None
    new_password: Optional[str] = Field(default=None, min_length=8)


class OrganizationResponse(BaseModel):
    """Safe public representation of an organization."""

    id: uuid.UUID
    name: str
    slug: str
    is_active: bool
    created_at: datetime
    branch_type: str = "standard"
    appointment_feature_enabled: bool = False
    ai_overview_enabled: bool = False
    dine_3d_view_enabled: bool = True
    parent_organization_id: Optional[uuid.UUID] = None
    max_sessions: int = 10
    max_queues_per_session: int = 20
    max_staff: int = 5

    model_config = {"from_attributes": True}


# ── Staff Management Schemas ───────────────────────────────────────────────────

class CounterAssignmentItem(BaseModel):
    queue_id: uuid.UUID
    line_number: int = Field(..., ge=1, le=50)


class StaffCreate(BaseModel):
    """Payload for creating a new branch team member (doctor/hospital_staff on hospital; counter_staff on counter_system; staff otherwise)."""
    email: EmailStr
    first_name: str
    last_name: str
    password: str = Field(..., min_length=8, description="Minimum 8 characters")
    role: Literal["staff", "head_staff", "doctor", "hospital_staff", "counter_staff"] = "staff"
    assigned_queue_ids: Optional[list[uuid.UUID]] = None
    assigned_counters: Optional[list[CounterAssignmentItem]] = None


class StaffUpdate(BaseModel):
    """Payload for updating an existing staff member. Role is intentionally excluded."""
    email: Optional[EmailStr] = None
    first_name: Optional[str] = None
    last_name: Optional[str] = None
    is_active: Optional[bool] = None
    new_password: Optional[str] = Field(default=None, min_length=8)
    assigned_queue_ids: Optional[list[uuid.UUID]] = None
    assigned_counters: Optional[list[CounterAssignmentItem]] = None


class StaffResponse(BaseModel):
    """Safe staff member representation — no password_hash."""
    id: uuid.UUID
    email: EmailStr
    first_name: str | None
    last_name: str | None
    org_id: uuid.UUID
    role: str
    is_active: bool
    is_deleted: bool = False
    deleted_at: datetime | None = None
    is_first_login: bool
    last_active_at: datetime | None = None
    created_at: datetime
    assigned_queue_ids: list[uuid.UUID] = []
    assigned_counters: list[CounterAssignmentItem] = []

    model_config = {"from_attributes": True}


class PaginatedStaffResponse(BaseModel):
    items: list[StaffResponse]
    total: int
    limit: int
    offset: int
