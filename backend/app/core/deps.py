"""
app/core/deps.py
FastAPI dependency functions for authentication and tenant isolation.

Security rules:
  - NEVER log raw tokens
  - NEVER expose internal errors to the client
  - Refresh user from DB on every request (catches deactivation mid-session)
  - ALL resource lookups MUST include org_id (multi-tenant isolation)
"""
import logging
import uuid
from datetime import datetime, timezone
from typing import Callable, TYPE_CHECKING

from fastapi import Depends, HTTPException, status, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jose import JWTError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

if TYPE_CHECKING:
    from app.models.queue import Queue
    from app.models.token import Token

from app.core.security import decode_access_token
from app.db.deps import get_db
from app.models.user import User

logger = logging.getLogger(__name__)

# Extracts the Bearer token from the Authorization header
_bearer = HTTPBearer(auto_error=False)

_CREDENTIALS_EXCEPTION = HTTPException(
    status_code=status.HTTP_401_UNAUTHORIZED,
    detail="Invalid or expired credentials",
    headers={"WWW-Authenticate": "Bearer"},
)

_INACTIVE_USER_EXCEPTION = HTTPException(
    status_code=status.HTTP_403_FORBIDDEN,
    detail="User account is deactivated",
)


async def get_current_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    db: AsyncSession = Depends(get_db),
) -> User:
    """
    Dependency: validates Bearer JWT and returns the live User row.

    Fails with 401 if:
      - No token provided
      - Signature invalid
      - Token expired
      - User not found in DB (deleted after token issuance)

    Fails with 403 if:
      - User.is_active == False (deactivated after token issuance)
    """
    token_str = None
    if credentials:
        token_str = credentials.credentials
    elif "token" in request.query_params:
        token_str = request.query_params["token"]

    if not token_str:
        logger.warning("Request with no Bearer token")
        raise _CREDENTIALS_EXCEPTION

    # ── Decode & validate signature / expiry ──────────────────────
    try:
        payload = decode_access_token(token_str)
        request.state.is_impersonating = payload.get("is_impersonating", False)
    except JWTError:
        raise _CREDENTIALS_EXCEPTION

    user_id_raw: str | None = payload.get("sub")
    role_raw: str | None = payload.get("role")
    org_id_raw: str | None = payload.get("org_id")
    iat_raw: int | None = payload.get("iat")

    if not user_id_raw or not role_raw:
        logger.warning("Token missing sub or role claim")
        raise _CREDENTIALS_EXCEPTION
        
    if role_raw == "super_admin":
        if org_id_raw is not None:
            logger.warning("Super admin token provided with org_id")
            raise _CREDENTIALS_EXCEPTION
    elif role_raw == "organization_admin":
        if org_id_raw is not None:
            logger.warning("Org admin token provided with org_id")
            raise _CREDENTIALS_EXCEPTION
    else:
        if org_id_raw is None:
            logger.warning("Normal token missing org_id claim")
            raise _CREDENTIALS_EXCEPTION

    # ── Parse UUIDs ────────────────────────────────────────────────
    try:
        user_id = uuid.UUID(user_id_raw)
        org_id = uuid.UUID(org_id_raw) if org_id_raw else None
    except ValueError:
        raise _CREDENTIALS_EXCEPTION

    # ── Fetch user from DB (always fresh — catches deactivation) ───
    if org_id:
        result = await db.execute(
            select(User).where(
                User.id == user_id,
                User.org_id == org_id,    # ← TENANT ISOLATION enforced
            )
        )
    elif role_raw == "organization_admin":
        parent_org_id_raw = payload.get("parent_org_id")
        if not parent_org_id_raw:
            raise _CREDENTIALS_EXCEPTION
        parent_org_id = uuid.UUID(parent_org_id_raw)
        result = await db.execute(
            select(User).where(
                User.id == user_id,
                User.parent_organization_id == parent_org_id,
            )
        )
    else:
        result = await db.execute(
            select(User).where(
                User.id == user_id,
                User.org_id.is_(None),    # ← Super admin case
            )
        )
    user: User | None = result.scalar_one_or_none()

    if user is None:
        logger.warning("Token refers to non-existent user | user_id=%s", user_id)
        raise _CREDENTIALS_EXCEPTION

    if not user.is_active:
        logger.warning("Token presented for inactive user | user_id=%s", user_id)
        raise _INACTIVE_USER_EXCEPTION
        
    # ── Branch Deactivation Check ──────────────────────────────────
    from app.core.constants import BRANCH_MEMBER_ROLES
    if user.org_id and user.role in BRANCH_MEMBER_ROLES:
        from app.models.organization import Organization
        org_res = await db.execute(select(Organization.is_active).where(Organization.id == user.org_id))
        org_is_active = org_res.scalar_one_or_none()
        if org_is_active is False:
            logger.warning("Token presented for inactive branch | user_id=%s org_id=%s", user_id, user.org_id)
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="This branch has been deactivated by the organization.",
                headers={"WWW-Authenticate": "Bearer"},
            )
        
    # ── JWT Revocation Check ───────────────────────────────────────
    if user.password_changed_at:
        if iat_raw is None:
            logger.warning("Token missing iat after password change | user_id=%s", user_id)
            raise _CREDENTIALS_EXCEPTION
        pwd_dt = user.password_changed_at
        if pwd_dt.tzinfo is None:
            pwd_dt = pwd_dt.replace(tzinfo=timezone.utc)

        if int(iat_raw) < int(pwd_dt.timestamp()):
            logger.warning("Token issued before last password change | user_id=%s", user_id)
            raise _CREDENTIALS_EXCEPTION

    # ── Read-Only Impersonation Enforcement ───────────────────────
    is_read_only = bool(payload.get("is_read_only", False))
    try:
        # Attached later on request.state inside get_current_active_user via flag on instance
        setattr(user, "_jwt_is_read_only", is_read_only)
    except Exception:
        pass
    return user


from fastapi import Request

async def get_current_active_user(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> User:
    """
    Convenience alias — handy for routes that want an explicit
    active-user dependency without the inline is_active check.
    Also blocks access if the user has not completed first-time password change.
    """
    if getattr(current_user, "_jwt_is_read_only", False) and request.method not in ("GET", "HEAD", "OPTIONS"):
        if not request.url.path.endswith("/users/me/heartbeat"):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Read-only administrative view: modifications are disabled.",
            )
    if current_user.is_first_login and not getattr(request.state, "is_impersonating", False):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="force_password_change"
        )
        
    # If organization_admin, allow them to view a branch by providing X-Org-Slug
    if current_user.role == "organization_admin":
        x_org_slug = request.headers.get("x-org-slug")
        if x_org_slug:
            from app.models.organization import Organization
            res = await db.execute(
                select(Organization).where(
                    Organization.slug == x_org_slug,
                    Organization.parent_organization_id == current_user.parent_organization_id
                )
            )
            branch = res.scalar_one_or_none()
            if branch:
                # We dynamically set org_id on this request's user instance
                # This works because we don't commit this user instance back to the DB
                current_user.org_id = branch.id

    # Managed customers are re-evaluated on every request so a JWT issued
    # before trial expiry cannot continue operating until the token expires.
    if current_user.parent_organization_id and current_user.role != "super_admin":
        from app.models.subscription import Subscription
        from app.services.entitlement_service import effective_status

        subscription = await db.scalar(select(Subscription).where(
            Subscription.parent_organization_id == current_user.parent_organization_id
        ))
        if subscription is not None:
            commercial_status = effective_status(subscription)
            if commercial_status not in {"trialing", "active"}:
                if commercial_status == "suspended":
                    message = "This account has been suspended by an administrator. Please contact support at contact@q4queue.com to restore access. Your data is safe."
                elif commercial_status == "expired":
                    message = "Your free trial has ended. Contact our sales team to continue using Q4Queue. Your data is safe."
                elif commercial_status == "cancelled":
                    message = "This subscription has been cancelled. Please contact support at contact@q4queue.com to reactivate your account."
                elif commercial_status == "archived":
                    message = "This account has been archived. Please contact support at contact@q4queue.com to restore access."
                else:
                    message = "This subscription is not active. Contact support at contact@q4queue.com to continue using Q4Queue. Your data is safe."
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=message)

    return current_user


async def get_current_admin_or_staff(
    current_user: User = Depends(get_current_active_user),
) -> User:
    """Allows access to branch admins, tier-2 managers, staff/doctors, super_admins, or impersonating org_admins."""
    from app.core.constants import BRANCH_MEMBER_ROLES
    if current_user.role not in (*BRANCH_MEMBER_ROLES, "super_admin", "organization_admin"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Authorized branch access required",
        )
    # If it's an org admin, they MUST have successfully injected an org_id via x-org-slug
    if current_user.role == "organization_admin" and not current_user.org_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Branch context required for organization admin",
        )
    return current_user


async def get_current_admin(
    current_user: User = Depends(get_current_active_user),
) -> User:
    """Allows access to branch admins, head_staff/hospital_staff, super_admins, or impersonating org_admins."""
    from app.core.constants import BRANCH_MANAGER_ROLES
    if current_user.role not in (*BRANCH_MANAGER_ROLES, "super_admin", "organization_admin"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admin access required",
        )
    if current_user.role == "organization_admin" and not current_user.org_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Branch context required for organization admin",
        )
    return current_user


async def get_current_super_admin(
    current_user: User = Depends(get_current_user),
) -> User:
    """
    Dependency: allows access ONLY to users with role == 'super_admin'.
    Raise 403 for any other authenticated user.
    """
    if current_user.role != "super_admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Super admin access required",
        )
    return current_user


async def get_current_org_admin(
    current_user: User = Depends(get_current_active_user),
) -> User:
    """Allows access only to organization_admin."""
    if current_user.role != "organization_admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Organization Admin access required",
        )
    return current_user


def require_super_admin() -> Callable:
    """
    Dependency that enforces the user has the 'super_admin' role.
    Usage:
        user = Depends(require_super_admin())
    """
    return get_current_super_admin

def require_organization_admin() -> Callable:
    """
    Dependency that enforces the user has the 'organization_admin' role.
    Usage:
        user = Depends(require_organization_admin())
    """
    return get_current_org_admin

def require_branch_admin() -> Callable:
    """
    Dependency that enforces the user has the 'admin' role at a branch level.
    """
    return get_current_admin

def require_branch_admin_or_staff() -> Callable:
    """
    Dependency that enforces the user has 'admin' or 'staff' role at a branch level.
    """
    return get_current_admin_or_staff


# ─────────────────────────────────────────────────────────────────────────────
# Tenant-scoped resource dependencies
# SECURITY: All resource fetches MUST go through these; they enforce
#           WHERE id = :id AND org_id = :org_id at the DB level.
# ─────────────────────────────────────────────────────────────────────────────

async def get_queue_for_org(
    queue_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
) -> "Queue":
    """
    Dependency: fetch a Queue by ID scoped to the authenticated org.
    Returns 404 for both "not found" AND "wrong org" — never leaks
    whether the resource exists in another tenant.
    """
    from app.models.queue import Queue as QueueModel
    from app.models.organization import Organization
    if current_user.role == "organization_admin":
        result = await db.execute(
            select(QueueModel).join(Organization, Organization.id == QueueModel.org_id).where(
                QueueModel.id == queue_id,
                Organization.parent_organization_id == current_user.parent_organization_id,
                QueueModel.is_deleted == False
            )
        )
    else:
        result = await db.execute(
            select(QueueModel).where(
                QueueModel.id == queue_id,
                QueueModel.org_id == current_user.org_id,  # TENANT ISOLATION
                QueueModel.is_deleted == False
            )
        )
    queue = result.scalar_one_or_none()
    if queue is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Queue not found",
        )
    await ensure_staff_can_access_queue(db, current_user, queue.id)
    return queue


async def get_admin_queue_for_org(
    queue_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_admin),
) -> "Queue":
    """
    Same as get_queue_for_org but restricted to admin-role users.
    Use this for destructive / mutating admin operations.
    """
    from app.models.queue import Queue as QueueModel
    from app.models.organization import Organization
    if current_user.role == "organization_admin":
        result = await db.execute(
            select(QueueModel).join(Organization, Organization.id == QueueModel.org_id).where(
                QueueModel.id == queue_id,
                Organization.parent_organization_id == current_user.parent_organization_id,
                QueueModel.is_deleted == False
            )
        )
    elif current_user.role == "super_admin":
        result = await db.execute(
            select(QueueModel).where(
                QueueModel.id == queue_id,
                QueueModel.is_deleted == False
            )
        )
    else:
        result = await db.execute(
            select(QueueModel).where(
                QueueModel.id == queue_id,
                QueueModel.org_id == current_user.org_id,
                QueueModel.is_deleted == False
            )
        )
    queue = result.scalar_one_or_none()
    if queue is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Queue not found",
        )
    await ensure_staff_can_access_queue(db, current_user, queue.id)
    return queue


async def get_allowed_queue_ids(
    db: AsyncSession,
    user: User,
) -> set[uuid.UUID] | None:
    """Return allowed queue UUIDs for restricted branch roles, or None for unrestricted access.

    - admin / branch_admin / organization_admin / super_admin: always None (all queues in scope).
    - staff in non-hospital branches (standard / dine / general): None (existing behavior unchanged).
    - doctor / staff in hospital branches: exact set from StaffQueueAssignment.
    - counter_staff in counter_system branches: exact set of queue_ids from CounterStaffAssignment.
    """
    if user.role not in ("doctor", "staff", "counter_staff") or not user.org_id:
        return None
    from app.models.organization import Organization

    branch_type = await db.scalar(
        select(Organization.branch_type).where(Organization.id == user.org_id)
    )
    if branch_type == "hospital" and user.role in ("doctor", "staff"):
        from app.models.hospital import StaffQueueAssignment
        res = await db.execute(
            select(StaffQueueAssignment.queue_id).where(
                StaffQueueAssignment.org_id == user.org_id,
                StaffQueueAssignment.user_id == user.id,
            )
        )
        return set(res.scalars().all())
    if branch_type == "counter_system" and user.role == "counter_staff":
        from app.models.counter import CounterStaffAssignment
        res = await db.execute(
            select(CounterStaffAssignment.queue_id).where(
                CounterStaffAssignment.org_id == user.org_id,
                CounterStaffAssignment.user_id == user.id,
            )
        )
        return set(res.scalars().all())
    return None


async def get_allowed_counter_lines(
    db: AsyncSession,
    user: User,
    queue_id: uuid.UUID,
) -> set[int] | None:
    """Return allowed lane numbers for counter_staff on queue_id, or None for unrestricted callers."""
    if user.role != "counter_staff" or not user.org_id:
        return None
    from app.models.counter import CounterStaffAssignment
    res = await db.execute(
        select(CounterStaffAssignment.line_number).where(
            CounterStaffAssignment.org_id == user.org_id,
            CounterStaffAssignment.user_id == user.id,
            CounterStaffAssignment.queue_id == queue_id,
        )
    )
    return set(res.scalars().all())


async def ensure_staff_can_access_counter_line(
    db: AsyncSession,
    user: User,
    queue_id: uuid.UUID,
    line_number: int | None,
) -> None:
    """Raise 403 if a counter_staff member tries to operate on an unassigned counter."""
    allowed_lines = await get_allowed_counter_lines(db, user, queue_id)
    if allowed_lines is None:
        return
    if line_number is None or line_number not in allowed_lines:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not assigned to this counter.",
        )


async def ensure_staff_can_access_queue(
    db: AsyncSession,
    user: User,
    queue_id: uuid.UUID,
) -> None:
    """Raise 403 if a hospital staff member is not assigned to queue_id."""
    allowed = await get_allowed_queue_ids(db, user)
    if allowed is not None and queue_id not in allowed:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not assigned to this queue.",
        )


async def get_admin_or_staff_queue_for_org(
    queue_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_admin_or_staff),
) -> "Queue":
    """
    Same as get_queue_for_org but restricted to admin or staff users.
    Allows operational updates to queue configuration like token settings and announcements.
    For hospital staff, also enforces StaffQueueAssignment scoping.
    """
    from app.models.queue import Queue as QueueModel
    from app.models.organization import Organization
    if current_user.role == "organization_admin":
        result = await db.execute(
            select(QueueModel).join(Organization, Organization.id == QueueModel.org_id).where(
                QueueModel.id == queue_id,
                Organization.parent_organization_id == current_user.parent_organization_id,
                QueueModel.is_deleted == False
            )
        )
    elif current_user.role == "super_admin":
        result = await db.execute(
            select(QueueModel).where(
                QueueModel.id == queue_id,
                QueueModel.is_deleted == False
            )
        )
    else:
        result = await db.execute(
            select(QueueModel).where(
                QueueModel.id == queue_id,
                QueueModel.org_id == current_user.org_id,
                QueueModel.is_deleted == False
            )
        )
    queue = result.scalar_one_or_none()
    if queue is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Queue not found",
        )
    await ensure_staff_can_access_queue(db, current_user, queue.id)
    return queue


async def get_token_for_org(
    token_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
) -> "Token":
    """
    Dependency: fetch a Token by ID scoped to the authenticated org.
    Returns 404 for both "not found" AND "wrong org".
    For hospital staff, enforces StaffQueueAssignment scoping (403 on unassigned queue).
    """
    from app.models.token import Token as TokenModel
    result = await db.execute(
        select(TokenModel).where(
            TokenModel.id == token_id,
            TokenModel.org_id == current_user.org_id,  # TENANT ISOLATION
        )
    )
    token = result.scalar_one_or_none()
    if token is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Token not found",
        )
    await ensure_staff_can_access_queue(db, current_user, token.queue_id)
    return token
