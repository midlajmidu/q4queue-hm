"""
app/api/v1/endpoints/staff.py
Staff management endpoints — strictly scoped to the authenticated admin's org.

Routes (prefix: /staff):
  GET    /staff               — list staff in org (search + pagination + filter)
  POST   /staff               — create a new staff member (admin only)
  PATCH  /staff/{staff_id}    — update email / role / active / password (admin only)
  DELETE /staff/{staff_id}    — soft-deactivate staff member (admin only)

Security:
  - Every query hard-filters by User.org_id == current_user.org_id.
  - Admin-only mutations enforced via get_current_org_admin dependency.
  - super_admin users are never returned or modifiable through these routes.
  - An admin cannot demote themselves.
"""
import logging
import uuid as _uuid
from typing import Literal, Optional, Any, List

from fastapi import APIRouter, Depends, HTTPException, Query, status, BackgroundTasks
from sqlalchemy import func, select, and_
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.constants import (
    BRANCH_MANAGER_ROLES,
    BRANCH_STAFF_ROLES,
    RESTRICTED_BRANCH_ROLES,
    TIER2_MANAGER_ROLES,
)
from app.core.deps import get_current_active_user
from app.db.deps import get_db
from app.models.user import User
from app.core.security import hash_password
from app.audit.service import record_event
from app.schemas.user import StaffCreate, StaffUpdate, StaffResponse, PaginatedStaffResponse

logger = logging.getLogger(__name__)
router = APIRouter()


# ── Dependencies ───────────────────────────────────────────────────────────────

async def require_staff_manager(
    current_user: User = Depends(get_current_active_user),
) -> User:
    """Allows branch admins, head_staff/hospital_staff, organization admins, and super admins to manage team members."""
    if current_user.role not in (*BRANCH_MANAGER_ROLES, "organization_admin", "super_admin"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admin or Staff access required.",
        )
    if current_user.role == "organization_admin" and not current_user.org_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Branch context required for organization admin.",
        )
    return current_user


def _assert_can_manage_target(actor: User, target: User) -> None:
    """Enforce admin -> (hospital_staff|head_staff) -> (doctor|staff) hierarchy on mutations."""
    if actor.role in TIER2_MANAGER_ROLES and target.role not in RESTRICTED_BRANCH_ROLES:
        detail = (
            "Staff can only manage Doctor accounts."
            if actor.role == "hospital_staff"
            else "Head Staff can only manage regular Staff accounts."
        )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=detail,
        )
    if target.role not in BRANCH_STAFF_ROLES and actor.role not in {"super_admin", "organization_admin"}:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You cannot modify this account role from Staff Management.",
        )


# ── Internal helpers ───────────────────────────────────────────────────────────

async def _get_staff_or_404(
    db: AsyncSession,
    staff_id: _uuid.UUID,
    org_id: _uuid.UUID,
    include_deleted: bool = False,
) -> User:
    """Fetch a non-super_admin user in the same org, or raise 404."""
    filters = [
        User.id == staff_id,
        User.org_id == org_id,
        User.role != "super_admin",
    ]
    if not include_deleted:
        filters.append(User.is_deleted == False)

    result = await db.execute(
        select(User).where(and_(*filters))
    )
    user = result.scalar_one_or_none()
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Staff member not found.")
    return user


async def _sync_staff_queues(
    db: AsyncSession,
    org_id: _uuid.UUID,
    user_id: _uuid.UUID,
    queue_ids: list[_uuid.UUID],
) -> list[_uuid.UUID]:
    """Replace a staff member's assigned queues after validating same-org ownership."""
    from app.models.hospital import StaffQueueAssignment
    from app.models.queue import Queue

    unique_ids = list(dict.fromkeys(queue_ids))
    if unique_ids:
        valid_res = await db.execute(
            select(Queue.id).where(
                Queue.id.in_(unique_ids),
                Queue.org_id == org_id,
                Queue.is_deleted == False,
            )
        )
        valid_ids = set(valid_res.scalars().all())
        invalid = [str(qid) for qid in unique_ids if qid not in valid_ids]
        if invalid:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Invalid or unauthorized queue IDs: {', '.join(invalid)}",
            )

    existing_res = await db.execute(
        select(StaffQueueAssignment).where(
            StaffQueueAssignment.org_id == org_id,
            StaffQueueAssignment.user_id == user_id,
        )
    )
    for row in existing_res.scalars().all():
        await db.delete(row)
    await db.flush()

    for qid in unique_ids:
        db.add(StaffQueueAssignment(org_id=org_id, user_id=user_id, queue_id=qid))
    await db.flush()
    return unique_ids


async def _load_staff_assignments_map(
    db: AsyncSession,
    org_id: _uuid.UUID,
    user_ids: list[_uuid.UUID],
) -> dict[_uuid.UUID, list[_uuid.UUID]]:
    if not user_ids:
        return {}
    from app.models.hospital import StaffQueueAssignment

    res = await db.execute(
        select(StaffQueueAssignment.user_id, StaffQueueAssignment.queue_id).where(
            StaffQueueAssignment.org_id == org_id,
            StaffQueueAssignment.user_id.in_(user_ids),
        )
    )
    mapping: dict[_uuid.UUID, list[_uuid.UUID]] = {}
    for uid, qid in res.all():
        mapping.setdefault(uid, []).append(qid)
    return mapping


# ── Endpoints ──────────────────────────────────────────────────────────────────

@router.get(
    "",
    response_model=PaginatedStaffResponse,
    summary="List Staff Members",
    description="Returns all staff members belonging to the authenticated admin's organization.",
)
async def list_staff(
    search: str = Query(default="", description="Filter by email (case-insensitive)"),
    is_active: Optional[bool] = Query(default=None, description="Filter by active status"),
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    sort_order: Literal["asc", "desc"] = Query(default="asc"),
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
) -> PaginatedStaffResponse:
    """List all staff in the current user's org. Excludes super_admin entries."""
    if not current_user.org_id:
        return PaginatedStaffResponse(items=[], total=0, limit=limit, offset=offset)
    try:
        from sqlalchemy import asc, desc

        filters = [
            User.org_id == current_user.org_id,
            User.role.in_(BRANCH_STAFF_ROLES),  # show staff/doctors/managers — admins excluded from this view
            User.is_deleted == False,
        ]
        if search.strip():
            filters.append(User.email.ilike(f"%{search.strip()}%"))
        if is_active is not None:
            filters.append(User.is_active == is_active)

        where_clause = and_(*filters)

        total = await db.scalar(select(func.count(User.id)).where(where_clause)) or 0

        order_fn = asc if sort_order == "asc" else desc
        result = await db.execute(
            select(User)
            .where(where_clause)
            .order_by(order_fn(User.created_at))
            .limit(limit)
            .offset(offset)
        )
        members = result.scalars().all()
        assign_map = await _load_staff_assignments_map(
            db, current_user.org_id, [m.id for m in members]
        )
        items = []
        for m in members:
            resp = StaffResponse.model_validate(m)
            resp.assigned_queue_ids = assign_map.get(m.id, [])
            items.append(resp)

        return PaginatedStaffResponse(
            items=items,
            total=total,
            limit=limit,
            offset=offset,
        )
    except Exception as exc:
        logger.error("Failed to list staff: %s", exc, exc_info=True)
        return PaginatedStaffResponse(items=[], total=0, limit=limit, offset=offset)


@router.post(
    "",
    response_model=StaffResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create Staff Member",
    description="Create a new staff member in the admin's organization.",
)
async def create_staff(
    body: StaffCreate,
    background_tasks: BackgroundTasks,
    current_admin: User = Depends(require_staff_manager),
    db: AsyncSession = Depends(get_db),
) -> StaffResponse:
    """Admin or Tier-2 Manager: create a team member scoped to the current branch."""
    from app.models.organization import Organization
    org = await db.scalar(select(Organization).where(Organization.id == current_admin.org_id))
    is_hospital = bool(org and org.branch_type == "hospital")

    if is_hospital:
        if body.role in ("hospital_staff", "head_staff"):
            requested_role = "hospital_staff"
        else:
            requested_role = "doctor"
    else:
        if body.role in ("head_staff", "hospital_staff"):
            requested_role = "head_staff"
        else:
            requested_role = "staff"

    if requested_role in TIER2_MANAGER_ROLES and current_admin.role in TIER2_MANAGER_ROLES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only branch admins can create Staff accounts." if is_hospital else "Only branch admins can create Head Staff accounts.",
        )

    # Enforce globally unique email
    clash = await db.execute(
        select(User).where(func.lower(User.email) == body.email.lower())
    )
    if clash.scalars().first() is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email address already exists.",
        )

    current_staff_count = await db.scalar(
        select(func.count(User.id)).where(
            and_(User.org_id == current_admin.org_id, User.role.in_(BRANCH_STAFF_ROLES), User.is_active == True)
        )
    ) or 0

    from app.services.entitlement_service import EntitlementError, assert_resource_capacity
    try:
        await assert_resource_capacity(db, current_admin.org_id, "staff_users.max", current_staff_count)
    except EntitlementError:
        raise
    
    if org and current_staff_count >= org.max_staff:
        from app.services.entitlement_service import format_limit_error_message, get_subscription_for_org
        sub = await get_subscription_for_org(db, current_admin.org_id)
        is_trial = sub.status == "trialing" if sub else False
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=format_limit_error_message("staff_users.max", org.max_staff, is_trial)
        )

    member = User(
        org_id=current_admin.org_id,
        email=body.email,
        first_name=body.first_name,
        last_name=body.last_name,
        password_hash=hash_password(body.password),
        role=requested_role,  # strictly validated per branch_type
        is_active=True,
        parent_organization_id=current_admin.parent_organization_id,
    )
    db.add(member)
    await db.flush()
    assigned_ids: list[_uuid.UUID] = []
    if requested_role in RESTRICTED_BRANCH_ROLES and body.assigned_queue_ids is not None:
        assigned_ids = await _sync_staff_queues(
            db, current_admin.org_id, member.id, body.assigned_queue_ids
        )
    await db.commit()
    await db.refresh(member)

    await record_event(
        event_type="CREATE_STAFF",
        org_id=current_admin.org_id,
        parent_org_id=current_admin.parent_organization_id,
        user_id=current_admin.id,
        resource_type="user",
        resource_id=str(member.id),
        details={"email": member.email, "role": requested_role, "assigned_queue_ids": [str(q) for q in assigned_ids]}
    )

    logger.info("Admin created staff | admin=%s new_user=%s org=%s", current_admin.id, member.id, current_admin.org_id)
    resp = StaffResponse.model_validate(member)
    resp.assigned_queue_ids = assigned_ids
    return resp


@router.patch(
    "/{staff_id}",
    response_model=StaffResponse,
    summary="Update Staff Member",
    description="Update email, role, active status, or password of a staff member.",
)
async def update_staff(
    staff_id: _uuid.UUID,
    body: StaffUpdate,
    background_tasks: BackgroundTasks,
    current_admin: User = Depends(require_staff_manager),
    db: AsyncSession = Depends(get_db),
) -> StaffResponse:
    """Admin or Head Staff: update email, active status, password, or assignments. Role is immutable."""
    member = await _get_staff_or_404(db, staff_id=staff_id, org_id=current_admin.org_id)
    _assert_can_manage_target(current_admin, member)

    # Check email uniqueness if changing
    if body.email is not None and body.email != member.email:
        clash = await db.execute(
            select(User).where(
                and_(
                    func.lower(User.email) == body.email.lower(),
                    User.id != staff_id,
                )
            )
        )
        if clash.scalars().first() is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Email '{body.email}' is already in use by another user in the system.",
            )
        member.email = body.email

    if body.first_name is not None:
        member.first_name = body.first_name
    if body.last_name is not None:
        member.last_name = body.last_name
    if body.is_active is not None:
        member.is_active = body.is_active
    if body.new_password is not None:
        member.password_hash = hash_password(body.new_password)

    if member.role in RESTRICTED_BRANCH_ROLES and body.assigned_queue_ids is not None:
        assigned_ids = await _sync_staff_queues(
            db, current_admin.org_id, member.id, body.assigned_queue_ids
        )
    elif member.role in TIER2_MANAGER_ROLES:
        assigned_ids = await _sync_staff_queues(db, current_admin.org_id, member.id, [])
    else:
        assign_map = await _load_staff_assignments_map(db, current_admin.org_id, [member.id])
        assigned_ids = assign_map.get(member.id, [])

    await db.commit()
    await db.refresh(member)

    await record_event(
        event_type="UPDATE_STAFF",
        org_id=current_admin.org_id,
        parent_org_id=current_admin.parent_organization_id,
        user_id=current_admin.id,
        resource_type="user",
        resource_id=str(member.id),
        details={"email": member.email, "is_active": member.is_active, "assigned_queue_ids": [str(q) for q in assigned_ids]}
    )

    logger.info("Admin updated staff | admin=%s staff=%s org=%s", current_admin.id, member.id, current_admin.org_id)
    resp = StaffResponse.model_validate(member)
    resp.assigned_queue_ids = assigned_ids
    return resp


@router.get(
    "/trash",
    response_model=list[StaffResponse],
    summary="List Deleted Staff in Trash",
    description="Returns all soft-deleted staff members in the authenticated admin's organization.",
)
async def list_trash_staff(
    current_admin: User = Depends(require_staff_manager),
    db: AsyncSession = Depends(get_db),
) -> list[StaffResponse]:
    """List soft-deleted team members in Trash (tier-2 managers see restricted staff/doctors only)."""
    if current_admin.role == "hospital_staff":
        allowed_roles = ["doctor", "staff"]
    elif current_admin.role == "head_staff":
        allowed_roles = ["staff"]
    else:
        allowed_roles = list(BRANCH_STAFF_ROLES)
    result = await db.execute(
        select(User).where(
            and_(
                User.org_id == current_admin.org_id,
                User.role.in_(allowed_roles),
                User.is_deleted == True,
            )
        ).order_by(User.deleted_at.desc())
    )
    members = result.scalars().all()
    return [StaffResponse.model_validate(m) for m in members]


@router.delete(
    "/{staff_id}",
    response_model=StaffResponse,
    summary="Move Staff Member to Trash (Soft Delete)",
    description="Soft-deletes a staff member into Trash (sets is_deleted = True, deleted_at = func.now(), is_active = False).",
)
async def delete_staff(
    staff_id: _uuid.UUID,
    background_tasks: BackgroundTasks,
    current_admin: User = Depends(require_staff_manager),
    db: AsyncSession = Depends(get_db),
) -> StaffResponse:
    """Admin or Head Staff: soft-delete a permitted staff member into Trash."""
    member = await _get_staff_or_404(db, staff_id=staff_id, org_id=current_admin.org_id)
    _assert_can_manage_target(current_admin, member)

    if member.id == current_admin.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="You cannot delete your own account.",
        )

    member.is_deleted = True
    member.deleted_at = func.now()
    member.is_active = False
    await db.commit()
    await db.refresh(member)

    await record_event(
        event_type="TRASH_STAFF",
        org_id=current_admin.org_id,
        parent_org_id=current_admin.parent_organization_id,
        user_id=current_admin.id,
        resource_type="user",
        resource_id=str(member.id),
        details={"email": member.email, "reason": "Admin moved staff account to trash"}
    )

    logger.info("Admin moved staff to trash | admin=%s staff=%s org=%s", current_admin.id, member.id, current_admin.org_id)
    return StaffResponse.model_validate(member)


@router.post(
    "/{staff_id}/restore",
    response_model=StaffResponse,
    summary="Restore Staff Member from Trash",
    description="Restores a soft-deleted staff member back to active status.",
)
async def restore_staff(
    staff_id: _uuid.UUID,
    background_tasks: BackgroundTasks,
    current_admin: User = Depends(require_staff_manager),
    db: AsyncSession = Depends(get_db),
) -> StaffResponse:
    """Admin or Head Staff: restore a soft-deleted staff member from Trash."""
    member = await _get_staff_or_404(db, staff_id=staff_id, org_id=current_admin.org_id, include_deleted=True)
    _assert_can_manage_target(current_admin, member)

    if not member.is_deleted:
        return StaffResponse.model_validate(member)

    # Check capacity limit
    current_staff_count = await db.scalar(
        select(func.count(User.id)).where(
            and_(
                User.org_id == current_admin.org_id,
                User.role.in_(BRANCH_STAFF_ROLES),
                User.is_deleted == False,
                User.is_active == True,
            )
        )
    ) or 0

    from app.services.entitlement_service import EntitlementError, assert_resource_capacity
    from app.models.organization import Organization
    org = await db.scalar(select(Organization).where(Organization.id == current_admin.org_id))
    try:
        await assert_resource_capacity(db, current_admin.org_id, "staff_users.max", current_staff_count)
    except EntitlementError:
        raise

    if org and current_staff_count >= org.max_staff:
        from app.services.entitlement_service import format_limit_error_message, get_subscription_for_org
        sub = await get_subscription_for_org(db, current_admin.org_id)
        is_trial = sub.status == "trialing" if sub else False
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=format_limit_error_message("staff_users.max", org.max_staff, is_trial)
        )

    member.is_deleted = False
    member.deleted_at = None
    member.is_active = True
    await db.commit()
    await db.refresh(member)

    await record_event(
        event_type="RESTORE_STAFF",
        org_id=current_admin.org_id,
        parent_org_id=current_admin.parent_organization_id,
        user_id=current_admin.id,
        resource_type="user",
        resource_id=str(member.id),
        details={"email": member.email, "reason": "Admin restored staff account from trash"}
    )

    logger.info("Admin restored staff from trash | admin=%s staff=%s org=%s", current_admin.id, member.id, current_admin.org_id)
    return StaffResponse.model_validate(member)


@router.delete(
    "/{staff_id}/hard",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Permanently Delete Staff Member",
    description="Hard-delete a staff member from the database.",
)
async def hard_delete_staff(
    staff_id: _uuid.UUID,
    background_tasks: BackgroundTasks,
    current_admin: User = Depends(require_staff_manager),
    db: AsyncSession = Depends(get_db),
) -> None:
    """Admin or Head Staff: permanently delete a permitted staff member in the same branch."""
    member = await _get_staff_or_404(db, staff_id=staff_id, org_id=current_admin.org_id, include_deleted=True)
    _assert_can_manage_target(current_admin, member)

    if member.id == current_admin.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="You cannot delete your own account.",
        )

    await db.delete(member)
    await db.commit()

    await record_event(
        event_type="PERMANENT_DELETE_STAFF",
        org_id=current_admin.org_id,
        parent_org_id=current_admin.parent_organization_id,
        user_id=current_admin.id,
        resource_type="user",
        resource_id=str(staff_id),
        details={"reason": "Admin permanently deleted staff account"}
    )

    logger.info("Admin hard-deleted staff | admin=%s staff=%s org=%s", current_admin.id, staff_id, current_admin.org_id)
