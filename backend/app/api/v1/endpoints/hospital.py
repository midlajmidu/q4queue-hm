"""
app/api/v1/endpoints/hospital.py
Endpoints for Hospital branch configuration, doctor metadata, manual doctor email,
Master Lobby QR / Kiosk directory, aggregated TV displays, and feedback summary.
"""
import logging
import os
import uuid
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, BackgroundTasks, Depends, File, HTTPException, Query, Request, UploadFile, status
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import and_, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.constants import (
    DEFAULT_FEEDBACK_TAGS,
    DOCTOR_STATUSES,
    mask_mr_number,
    normalize_hospital_settings,
)
from app.core.deps import (
    get_allowed_queue_ids,
    get_current_active_user,
    require_branch_admin,
    require_branch_admin_or_staff,
)
from app.db.deps import get_db
from app.middleware.rate_limiter import join_rate_limit, kiosk_join_rate_limit
from app.models.appointment import Appointment, AppointmentStatus
from app.models.hospital import (
    HospitalDepartment,
    HospitalFloor,
    TokenFeedback,
)
from app.models.organization import Organization
from app.models.queue import Queue
from app.models.session import Session as SessionModel
from app.models.token import Token, TokenStatus
from app.models.user import User
from app.schemas.queue import JoinRequest, JoinResponse
from app.services import token_service
from app.services.email_service import send_doctor_queue_notification
from app.services.notification_service import notify_queue_event

logger = logging.getLogger(__name__)
router = APIRouter()
settings = get_settings()

MAX_PHOTO_BYTES = 2 * 1024 * 1024  # 2 MB
ALLOWED_PHOTO_TYPES = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
}


# ── Schemas ───────────────────────────────────────────────────────────────────

class DepartmentCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)
    code: Optional[str] = Field(None, max_length=16)
    sort_order: int = Field(default=0, ge=0, le=9999)


class DepartmentUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=100)
    code: Optional[str] = Field(None, max_length=16)
    sort_order: Optional[int] = Field(None, ge=0, le=9999)
    is_active: Optional[bool] = None


class DepartmentResponse(BaseModel):
    id: uuid.UUID
    org_id: uuid.UUID
    name: str
    code: Optional[str] = None
    sort_order: int = 0
    is_active: bool = True
    queue_count: int = 0
    created_at: datetime

    model_config = {"from_attributes": True}


class FloorCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)
    level: Optional[int] = Field(None, ge=-20, le=200)


class FloorUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=100)
    level: Optional[int] = Field(None, ge=-20, le=200)
    is_active: Optional[bool] = None


class FloorResponse(BaseModel):
    id: uuid.UUID
    org_id: uuid.UUID
    name: str
    level: Optional[int] = None
    is_active: bool = True
    queue_count: int = 0
    created_at: datetime

    model_config = {"from_attributes": True}


class HospitalSettingsUpdate(BaseModel):
    show_mr_no_on_display: Optional[bool] = None
    mask_mr_no_on_display: Optional[bool] = None
    show_patient_name_on_display: Optional[bool] = None
    mask_patient_name_on_display: Optional[bool] = None
    display_rotate_seconds: Optional[int] = Field(None, ge=4, le=120)
    show_qr_on_display: Optional[bool] = None
    enable_feedback_rating: Optional[bool] = None


class NotifyDoctorRequest(BaseModel):
    email: Optional[EmailStr] = None


class DoctorStatusUpdate(BaseModel):
    doctor_status: str = Field(..., min_length=1, max_length=24)


# ── Helpers ───────────────────────────────────────────────────────────────────

async def _require_hospital_org(db: AsyncSession, org_id: uuid.UUID | None) -> Organization:
    if not org_id:
        raise HTTPException(status_code=400, detail="User does not belong to a branch.")
    org = await db.get(Organization, org_id)
    if not org:
        raise HTTPException(status_code=404, detail="Branch not found.")
    if org.branch_type != "hospital":
        raise HTTPException(
            status_code=400,
            detail="This endpoint is only available for Hospital branches.",
        )
    return org


async def build_hospital_display_snapshot(
    db: AsyncSession,
    *,
    branch_slug: str,
    floor_id: Optional[uuid.UUID] = None,
    department_id: Optional[uuid.UUID] = None,
    include_private: bool = False,
) -> dict:
    """Build real-time snapshot for Overall / Floor / Department Hospital TV boards."""
    org = await db.scalar(
        select(Organization).where(
            Organization.slug == branch_slug,
            Organization.is_active == True,
        )
    )
    if not org or org.branch_type != "hospital":
        raise HTTPException(status_code=404, detail="Hospital branch not found.")

    h_settings = normalize_hospital_settings(getattr(org, "hospital_settings", None))

    depts = list(
        (
            await db.execute(
                select(HospitalDepartment)
                .where(HospitalDepartment.org_id == org.id, HospitalDepartment.is_active == True)
                .order_by(HospitalDepartment.sort_order.asc(), HospitalDepartment.name.asc())
            )
        ).scalars().all()
    )
    floors = list(
        (
            await db.execute(
                select(HospitalFloor)
                .where(HospitalFloor.org_id == org.id, HospitalFloor.is_active == True)
                .order_by(HospitalFloor.level.asc().nullslast(), HospitalFloor.name.asc())
            )
        ).scalars().all()
    )
    dept_map = {d.id: d for d in depts}
    floor_map = {f.id: f for f in floors}

    q_filters = [Queue.org_id == org.id, Queue.is_deleted == False, Queue.is_active == True]
    if floor_id:
        q_filters.append(Queue.floor_id == floor_id)
    if department_id:
        q_filters.append(Queue.department_id == department_id)

    queues = list(
        (
            await db.execute(
                select(Queue)
                .where(and_(*q_filters))
                .order_by(
                    Queue.room_number.asc().nullslast(),
                    Queue.doctor_name.asc().nullslast(),
                    Queue.name.asc(),
                )
            )
        ).scalars().all()
    )

    queue_ids = [q.id for q in queues]
    session_ids = [q.token_session_id for q in queues if q.token_session_id]

    active_session_ids: set[uuid.UUID] = set()
    if session_ids:
        sess_res = await db.execute(
            select(SessionModel.id).where(
                SessionModel.id.in_(session_ids),
                SessionModel.is_active == True,
            )
        )
        active_session_ids = set(sess_res.scalars().all())

    serving_by_queue: dict[uuid.UUID, Token] = {}
    waiting_counts: dict[uuid.UUID, int] = {}
    waiting_preview: dict[uuid.UUID, list[dict]] = {}
    cap_used_map: dict[uuid.UUID, int] = {}

    if queue_ids and active_session_ids:
        tok_res = await db.execute(
            select(Token)
            .where(
                Token.queue_id.in_(queue_ids),
                Token.session_id.in_(list(active_session_ids)),
                Token.status.in_([TokenStatus.waiting, TokenStatus.serving, TokenStatus.done]),
            )
            .order_by(Token.token_number.asc())
        )
        q_session_map = {q.id: q.token_session_id for q in queues}
        for tok in tok_res.scalars().all():
            if q_session_map.get(tok.queue_id) != tok.session_id:
                continue
            cap_used_map[tok.queue_id] = cap_used_map.get(tok.queue_id, 0) + 1
            if tok.status == TokenStatus.serving:
                prev = serving_by_queue.get(tok.queue_id)
                if prev is None or tok.token_number > prev.token_number:
                    serving_by_queue[tok.queue_id] = tok
            elif tok.status == TokenStatus.waiting:
                waiting_counts[tok.queue_id] = waiting_counts.get(tok.queue_id, 0) + 1
                preview = waiting_preview.setdefault(tok.queue_id, [])
                if len(preview) < 4:
                    preview.append({"token_number": tok.token_number})

    rows = []
    for q in queues:
        dept = dept_map.get(q.department_id) if q.department_id else None
        fl = floor_map.get(q.floor_id) if q.floor_id else None
        srv = serving_by_queue.get(q.id)
        is_session_open = bool(q.token_session_id and q.token_session_id in active_session_ids)
        display_mr = (
            mask_mr_number(
                srv.mr_number,
                show=h_settings["show_mr_no_on_display"] or include_private,
                mask=False if include_private and h_settings["show_mr_no_on_display"] and not h_settings["mask_mr_no_on_display"] else h_settings["mask_mr_no_on_display"],
            )
            if srv
            else None
        )
        cap_used = cap_used_map.get(q.id, 0)
        cap_limit = q.session_token_cap
        rows.append(
            {
                "queue_id": str(q.id),
                "queue_name": q.name,
                "doctor_name": (q.doctor_name or q.name).strip(),
                "doctor_photo_url": q.doctor_photo_url,
                "doctor_status": q.doctor_status or "available",
                "room_number": q.room_number,
                "prefix": q.prefix,
                "department_id": str(q.department_id) if q.department_id else None,
                "department_name": dept.name if dept else None,
                "department_code": dept.code if dept else None,
                "floor_id": str(q.floor_id) if q.floor_id else None,
                "floor_name": fl.name if fl else None,
                "floor_level": fl.level if fl else None,
                "is_paused": bool(q.is_paused),
                "is_session_open": is_session_open,
                "current_token_number": srv.token_number if srv else None,
                "mr_number_display": display_mr,
                "waiting_count": waiting_counts.get(q.id, 0),
                "waiting_preview": waiting_preview.get(q.id, []),
                "session_token_cap": cap_limit,
                "cap_used": cap_used,
                "cap_reached": bool(cap_limit is not None and cap_used >= cap_limit),
            }
        )

    active_floor = floor_map.get(floor_id) if floor_id else None
    active_dept = dept_map.get(department_id) if department_id else None

    return {
        "type": "hospital_display_snapshot",
        "branch_slug": org.slug,
        "branch_name": org.name,
        "floor_id": str(active_floor.id) if active_floor else None,
        "floor_name": active_floor.name if active_floor else None,
        "department_id": str(active_dept.id) if active_dept else None,
        "department_name": active_dept.name if active_dept else None,
        "hospital_settings": h_settings,
        "departments": [{"id": str(d.id), "name": d.name, "code": d.code} for d in depts],
        "floors": [{"id": str(f.id), "name": f.name, "level": f.level} for f in floors],
        "rows": rows,
        "total_waiting": sum(r["waiting_count"] for r in rows),
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }


# ── Departments CRUD ──────────────────────────────────────────────────────────

@router.get("/departments", response_model=list[DepartmentResponse])
async def list_departments(
    include_inactive: bool = Query(False),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_branch_admin_or_staff()),
):
    org = await _require_hospital_org(db, current_user.org_id)
    filters = [HospitalDepartment.org_id == org.id]
    if not include_inactive:
        filters.append(HospitalDepartment.is_active == True)
    res = await db.execute(
        select(HospitalDepartment)
        .where(and_(*filters))
        .order_by(HospitalDepartment.sort_order.asc(), HospitalDepartment.name.asc())
    )
    depts = res.scalars().all()
    counts_res = await db.execute(
        select(Queue.department_id, func.count(Queue.id))
        .where(Queue.org_id == org.id, Queue.is_deleted == False, Queue.department_id.isnot(None))
        .group_by(Queue.department_id)
    )
    count_map = dict(counts_res.all())
    out = []
    for d in depts:
        item = DepartmentResponse.model_validate(d)
        item.queue_count = int(count_map.get(d.id, 0))
        out.append(item)
    return out


@router.post("/departments", response_model=DepartmentResponse, status_code=status.HTTP_201_CREATED)
async def create_department(
    body: DepartmentCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_branch_admin()),
):
    org = await _require_hospital_org(db, current_user.org_id)
    name = body.name.strip()
    code = body.code.strip().upper() if body.code and body.code.strip() else None
    existing = await db.scalar(
        select(HospitalDepartment.id).where(
            HospitalDepartment.org_id == org.id,
            func.lower(HospitalDepartment.name) == name.lower(),
        )
    )
    if existing:
        raise HTTPException(status_code=409, detail=f"Department '{name}' already exists.")
    dept = HospitalDepartment(
        org_id=org.id,
        name=name,
        code=code,
        sort_order=body.sort_order,
        is_active=True,
    )
    db.add(dept)
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(status_code=409, detail=f"Department '{name}' already exists.")
    await db.refresh(dept)
    resp = DepartmentResponse.model_validate(dept)
    resp.queue_count = 0
    return resp


@router.patch("/departments/{dept_id}", response_model=DepartmentResponse)
async def update_department(
    dept_id: uuid.UUID,
    body: DepartmentUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_branch_admin()),
):
    org = await _require_hospital_org(db, current_user.org_id)
    dept = await db.scalar(
        select(HospitalDepartment).where(
            HospitalDepartment.id == dept_id,
            HospitalDepartment.org_id == org.id,
        )
    )
    if not dept:
        raise HTTPException(status_code=404, detail="Department not found.")
    if body.name is not None:
        clean_name = body.name.strip()
        clash = await db.scalar(
            select(HospitalDepartment.id).where(
                HospitalDepartment.org_id == org.id,
                func.lower(HospitalDepartment.name) == clean_name.lower(),
                HospitalDepartment.id != dept_id,
            )
        )
        if clash:
            raise HTTPException(status_code=409, detail=f"Department '{clean_name}' already exists.")
        dept.name = clean_name
    if body.code is not None:
        dept.code = body.code.strip().upper() or None
    if body.sort_order is not None:
        dept.sort_order = body.sort_order
    if body.is_active is not None:
        dept.is_active = body.is_active
    await db.commit()
    await db.refresh(dept)
    q_count = await db.scalar(
        select(func.count(Queue.id)).where(
            Queue.org_id == org.id, Queue.department_id == dept.id, Queue.is_deleted == False
        )
    ) or 0
    resp = DepartmentResponse.model_validate(dept)
    resp.queue_count = int(q_count)
    return resp


@router.delete("/departments/{dept_id}")
async def delete_department(
    dept_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_branch_admin()),
):
    org = await _require_hospital_org(db, current_user.org_id)
    dept = await db.scalar(
        select(HospitalDepartment).where(
            HospitalDepartment.id == dept_id,
            HospitalDepartment.org_id == org.id,
        )
    )
    if not dept:
        raise HTTPException(status_code=404, detail="Department not found.")
    linked = list(
        (
            await db.execute(
                select(Queue.name).where(
                    Queue.org_id == org.id,
                    Queue.department_id == dept.id,
                    Queue.is_deleted == False,
                )
            )
        ).scalars().all()
    )
    if linked:
        names = ", ".join(linked[:5]) + ("..." if len(linked) > 5 else "")
        raise HTTPException(
            status_code=409,
            detail=f"Cannot delete department '{dept.name}' because {len(linked)} active queue(s) use it: {names}. Reassign them first.",
        )
    await db.delete(dept)
    await db.commit()
    return {"deleted": True, "id": str(dept_id)}


# ── Floors CRUD ───────────────────────────────────────────────────────────────

@router.get("/floors", response_model=list[FloorResponse])
async def list_floors(
    include_inactive: bool = Query(False),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_branch_admin_or_staff()),
):
    org = await _require_hospital_org(db, current_user.org_id)
    filters = [HospitalFloor.org_id == org.id]
    if not include_inactive:
        filters.append(HospitalFloor.is_active == True)
    res = await db.execute(
        select(HospitalFloor)
        .where(and_(*filters))
        .order_by(HospitalFloor.level.asc().nullslast(), HospitalFloor.name.asc())
    )
    floors = res.scalars().all()
    counts_res = await db.execute(
        select(Queue.floor_id, func.count(Queue.id))
        .where(Queue.org_id == org.id, Queue.is_deleted == False, Queue.floor_id.isnot(None))
        .group_by(Queue.floor_id)
    )
    count_map = dict(counts_res.all())
    out = []
    for f in floors:
        item = FloorResponse.model_validate(f)
        item.queue_count = int(count_map.get(f.id, 0))
        out.append(item)
    return out


@router.post("/floors", response_model=FloorResponse, status_code=status.HTTP_201_CREATED)
async def create_floor(
    body: FloorCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_branch_admin()),
):
    org = await _require_hospital_org(db, current_user.org_id)
    name = body.name.strip()
    existing = await db.scalar(
        select(HospitalFloor.id).where(
            HospitalFloor.org_id == org.id,
            func.lower(HospitalFloor.name) == name.lower(),
        )
    )
    if existing:
        raise HTTPException(status_code=409, detail=f"Floor '{name}' already exists.")
    fl = HospitalFloor(org_id=org.id, name=name, level=body.level, is_active=True)
    db.add(fl)
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(status_code=409, detail=f"Floor '{name}' already exists.")
    await db.refresh(fl)
    resp = FloorResponse.model_validate(fl)
    resp.queue_count = 0
    return resp


@router.patch("/floors/{floor_id}", response_model=FloorResponse)
async def update_floor(
    floor_id: uuid.UUID,
    body: FloorUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_branch_admin()),
):
    org = await _require_hospital_org(db, current_user.org_id)
    fl = await db.scalar(
        select(HospitalFloor).where(
            HospitalFloor.id == floor_id,
            HospitalFloor.org_id == org.id,
        )
    )
    if not fl:
        raise HTTPException(status_code=404, detail="Floor not found.")
    if body.name is not None:
        clean_name = body.name.strip()
        clash = await db.scalar(
            select(HospitalFloor.id).where(
                HospitalFloor.org_id == org.id,
                func.lower(HospitalFloor.name) == clean_name.lower(),
                HospitalFloor.id != floor_id,
            )
        )
        if clash:
            raise HTTPException(status_code=409, detail=f"Floor '{clean_name}' already exists.")
        fl.name = clean_name
    if body.level is not None:
        fl.level = body.level
    if body.is_active is not None:
        fl.is_active = body.is_active
    await db.commit()
    await db.refresh(fl)
    q_count = await db.scalar(
        select(func.count(Queue.id)).where(
            Queue.org_id == org.id, Queue.floor_id == fl.id, Queue.is_deleted == False
        )
    ) or 0
    resp = FloorResponse.model_validate(fl)
    resp.queue_count = int(q_count)
    return resp


@router.delete("/floors/{floor_id}")
async def delete_floor(
    floor_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_branch_admin()),
):
    org = await _require_hospital_org(db, current_user.org_id)
    fl = await db.scalar(
        select(HospitalFloor).where(
            HospitalFloor.id == floor_id,
            HospitalFloor.org_id == org.id,
        )
    )
    if not fl:
        raise HTTPException(status_code=404, detail="Floor not found.")
    linked = list(
        (
            await db.execute(
                select(Queue.name).where(
                    Queue.org_id == org.id,
                    Queue.floor_id == fl.id,
                    Queue.is_deleted == False,
                )
            )
        ).scalars().all()
    )
    if linked:
        names = ", ".join(linked[:5]) + ("..." if len(linked) > 5 else "")
        raise HTTPException(
            status_code=409,
            detail=f"Cannot delete floor '{fl.name}' because {len(linked)} active queue(s) use it: {names}. Reassign them first.",
        )
    await db.delete(fl)
    await db.commit()
    return {"deleted": True, "id": str(floor_id)}


# ── Hospital Settings ─────────────────────────────────────────────────────────

@router.get("/settings")
async def get_hospital_settings(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_branch_admin_or_staff()),
):
    org = await _require_hospital_org(db, current_user.org_id)
    return {
        "branch_slug": org.slug,
        "branch_name": org.name,
        "hospital_settings": normalize_hospital_settings(getattr(org, "hospital_settings", None)),
        "default_feedback_tags": list(DEFAULT_FEEDBACK_TAGS),
    }


@router.patch("/settings")
async def update_hospital_settings(
    body: HospitalSettingsUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_branch_admin()),
):
    org = await _require_hospital_org(db, current_user.org_id)
    from sqlalchemy.orm.attributes import flag_modified

    raw_existing = dict(getattr(org, "hospital_settings", None) or {})
    merged_display = normalize_hospital_settings(raw_existing)
    updates = body.model_dump(exclude_none=True)
    merged_display.update(updates)
    normalized_display = normalize_hospital_settings(merged_display)
    # Preserve unrelated keys such as appointment_defaults / appointment_custom_queue_ids
    raw_existing.update(normalized_display)
    org.hospital_settings = raw_existing
    flag_modified(org, "hospital_settings")
    await db.commit()
    await db.refresh(org)
    return {
        "branch_slug": org.slug,
        "branch_name": org.name,
        "hospital_settings": normalized_display,
    }


# ── Doctor Email Notification & Photo Upload ──────────────────────────────────

@router.post("/queues/{queue_id}/notify-doctor")
async def notify_doctor_endpoint(
    queue_id: uuid.UUID,
    body: Optional[NotifyDoctorRequest] = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_branch_admin()),
):
    org = await _require_hospital_org(db, current_user.org_id)
    queue = await db.scalar(
        select(Queue).where(Queue.id == queue_id, Queue.org_id == org.id, Queue.is_deleted == False)
    )
    if not queue:
        raise HTTPException(status_code=404, detail="Queue not found.")
    target_email = (str(body.email) if body and body.email else None) or queue.doctor_email
    if not target_email:
        raise HTTPException(status_code=400, detail="Doctor email address is required before sending a notification.")

    dept_name = None
    if queue.department_id:
        dept = await db.get(HospitalDepartment, queue.department_id)
        dept_name = dept.name if dept else None
    floor_name = None
    if queue.floor_id:
        fl = await db.get(HospitalFloor, queue.floor_id)
        floor_name = fl.name if fl else None

    base_url = settings.FRONTEND_URL.rstrip("/")
    dashboard_url = f"{base_url}/{org.slug}/dashboard/queues"
    display_url = f"{base_url}/display/{queue.id}"

    sent, detail = await send_doctor_queue_notification(
        target_email,
        doctor_name=queue.doctor_name or queue.name,
        hospital_name=org.name,
        department_name=dept_name,
        floor_name=floor_name,
        room_number=queue.room_number,
        queue_name=queue.name,
        queue_prefix=queue.prefix,
        session_token_cap=queue.session_token_cap,
        dashboard_url=dashboard_url,
        display_url=display_url,
    )
    if body and body.email and str(body.email) != queue.doctor_email:
        queue.doctor_email = str(body.email)
    if sent:
        queue.last_notified_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(queue)
    return {
        "sent": sent,
        "detail": detail,
        "email": target_email,
        "last_notified_at": queue.last_notified_at.isoformat() if queue.last_notified_at else None,
    }


@router.post("/queues/{queue_id}/doctor-photo")
async def upload_doctor_photo(
    queue_id: uuid.UUID,
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_branch_admin()),
):
    org = await _require_hospital_org(db, current_user.org_id)
    queue = await db.scalar(
        select(Queue).where(Queue.id == queue_id, Queue.org_id == org.id, Queue.is_deleted == False)
    )
    if not queue:
        raise HTTPException(status_code=404, detail="Queue not found.")

    ext = ALLOWED_PHOTO_TYPES.get(file.content_type or "")
    if not ext:
        raise HTTPException(status_code=400, detail="Only JPEG, PNG, or WEBP images are supported.")
    data = await file.read()
    if len(data) == 0 or len(data) > MAX_PHOTO_BYTES:
        raise HTTPException(status_code=400, detail="Photo must be between 1 byte and 2 MB.")

    upload_root = settings.UPLOAD_DIR if os.path.isabs(settings.UPLOAD_DIR) else os.path.abspath(settings.UPLOAD_DIR)
    doctors_dir = os.path.join(upload_root, "doctors")
    os.makedirs(doctors_dir, exist_ok=True)
    filename = f"{queue.id}_{uuid.uuid4().hex[:8]}{ext}"
    filepath = os.path.join(doctors_dir, filename)
    with open(filepath, "wb") as f:
        f.write(data)

    photo_url = f"/uploads/doctors/{filename}"
    queue.doctor_photo_url = photo_url
    await db.commit()
    return {"doctor_photo_url": photo_url}


@router.patch("/queues/{queue_id}/doctor-status")
async def update_doctor_status(
    queue_id: uuid.UUID,
    body: DoctorStatusUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_branch_admin_or_staff()),
):
    org = await _require_hospital_org(db, current_user.org_id)
    if body.doctor_status not in DOCTOR_STATUSES:
        raise HTTPException(status_code=400, detail=f"Invalid doctor_status. Must be one of {DOCTOR_STATUSES}")
    allowed = await get_allowed_queue_ids(db, current_user)
    if allowed is not None and queue_id not in allowed:
        raise HTTPException(status_code=403, detail="You are not assigned to this queue.")
    queue = await db.scalar(
        select(Queue).where(Queue.id == queue_id, Queue.org_id == org.id, Queue.is_deleted == False)
    )
    if not queue:
        raise HTTPException(status_code=404, detail="Queue not found.")
    queue.doctor_status = body.doctor_status
    await db.commit()
    try:
        from app.services.token_service import notify_queue_update
        await notify_queue_update(queue.id, queue.org_id)
    except Exception:
        pass
    return {"queue_id": str(queue.id), "doctor_status": queue.doctor_status}


# ── Public Master Lobby QR / Kiosk Directory ──────────────────────────────────

@router.get("/public/{branch_slug}", dependencies=[Depends(join_rate_limit)])
async def public_hospital_directory(
    branch_slug: str,
    db: AsyncSession = Depends(get_db),
):
    """Zero-PII catalog for the Reception Master Lobby QR & Self-Check-in Kiosk."""
    org = await db.scalar(
        select(Organization).where(
            Organization.slug == branch_slug,
            Organization.is_active == True,
        )
    )
    if not org or org.branch_type != "hospital":
        raise HTTPException(status_code=404, detail="Hospital branch not found.")

    depts = list(
        (
            await db.execute(
                select(HospitalDepartment)
                .where(HospitalDepartment.org_id == org.id, HospitalDepartment.is_active == True)
                .order_by(HospitalDepartment.sort_order.asc(), HospitalDepartment.name.asc())
            )
        ).scalars().all()
    )
    floors = list(
        (
            await db.execute(
                select(HospitalFloor)
                .where(HospitalFloor.org_id == org.id, HospitalFloor.is_active == True)
                .order_by(HospitalFloor.level.asc().nullslast(), HospitalFloor.name.asc())
            )
        ).scalars().all()
    )
    dept_map = {d.id: d for d in depts}
    floor_map = {f.id: f for f in floors}

    queues = list(
        (
            await db.execute(
                select(Queue)
                .where(Queue.org_id == org.id, Queue.is_deleted == False, Queue.is_active == True)
                .order_by(Queue.room_number.asc().nullslast(), Queue.name.asc())
            )
        ).scalars().all()
    )

    session_ids = [q.token_session_id for q in queues if q.token_session_id]
    active_sessions: set[uuid.UUID] = set()
    if session_ids:
        active_sessions = set(
            (
                await db.execute(
                    select(SessionModel.id).where(
                        SessionModel.id.in_(session_ids), SessionModel.is_active == True
                    )
                )
            ).scalars().all()
        )

    waiting_map: dict[uuid.UUID, int] = {}
    cap_used_map: dict[uuid.UUID, int] = {}
    if queues and active_sessions:
        q_sess_map = {q.id: q.token_session_id for q in queues}
        tok_rows = await db.execute(
            select(Token.queue_id, Token.session_id, Token.status, func.count(Token.id))
            .where(
                Token.queue_id.in_([q.id for q in queues]),
                Token.session_id.in_(list(active_sessions)),
                Token.status.in_([TokenStatus.waiting, TokenStatus.serving, TokenStatus.done]),
            )
            .group_by(Token.queue_id, Token.session_id, Token.status)
        )
        for qid, sid, st, cnt in tok_rows.all():
            if q_sess_map.get(qid) != sid:
                continue
            cap_used_map[qid] = cap_used_map.get(qid, 0) + int(cnt)
            if st == TokenStatus.waiting:
                waiting_map[qid] = waiting_map.get(qid, 0) + int(cnt)

    doctors = []
    for q in queues:
        dept = dept_map.get(q.department_id) if q.department_id else None
        fl = floor_map.get(q.floor_id) if q.floor_id else None
        is_session_open = bool(q.token_session_id and q.token_session_id in active_sessions)
        cap_used = cap_used_map.get(q.id, 0)
        cap_limit = q.session_token_cap
        cap_reached = bool(cap_limit is not None and cap_used >= cap_limit)
        doctors.append(
            {
                "id": str(q.id),
                "name": q.name,
                "doctor_name": (q.doctor_name or q.name).strip(),
                "doctor_photo_url": q.doctor_photo_url,
                "doctor_status": q.doctor_status or "available",
                "prefix": q.prefix,
                "room_number": q.room_number,
                "department_id": str(q.department_id) if q.department_id else None,
                "department_name": dept.name if dept else "General",
                "floor_id": str(q.floor_id) if q.floor_id else None,
                "floor_name": fl.name if fl else None,
                "is_paused": bool(q.is_paused),
                "is_session_open": is_session_open,
                "waiting_count": waiting_map.get(q.id, 0),
                "session_token_cap": cap_limit,
                "cap_used": cap_used,
                "cap_reached": cap_reached,
                "appointment_enabled": bool(q.appointment_enabled),
                "open_time": q.open_time,
                "close_time": q.close_time,
            }
        )

    return {
        "branch_slug": org.slug,
        "branch_name": org.name,
        "address": org.address,
        "phone_number": org.phone_number,
        "timezone": org.timezone or "Asia/Kolkata",
        "departments": [
            {"id": str(d.id), "name": d.name, "code": d.code}
            for d in depts
        ],
        "floors": [
            {"id": str(f.id), "name": f.name, "level": f.level}
            for f in floors
        ],
        "doctors": doctors,
    }


@router.post(
    "/public/{branch_slug}/join/{queue_id}",
    response_model=JoinResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(kiosk_join_rate_limit)],
)
async def public_hospital_lobby_join(
    branch_slug: str,
    queue_id: uuid.UUID,
    body: JoinRequest,
    request: Request,
    background_tasks: BackgroundTasks,
    kiosk: bool = Query(False),
    db: AsyncSession = Depends(get_db),
) -> JoinResponse:
    """
    Issue a token directly from the Hospital Master Lobby QR (/join/hospital/{slug})
    or Reception Self-Check-in Kiosk (/join/hospital/{slug}?kiosk=1) without requiring
    a per-doctor rotating TOTP qr_token, while keeping POST /queues/{id}/tokens strictly
    gated for all other flows.
    """
    from app.audit.service import record_event
    from app.services.entitlement_service import is_session_token_limit_reached

    org = await db.scalar(
        select(Organization).where(
            Organization.slug == branch_slug,
            Organization.is_active == True,
        )
    )
    if not org or org.branch_type != "hospital":
        raise HTTPException(status_code=404, detail="Hospital branch not found.")

    queue = await db.scalar(
        select(Queue).where(
            Queue.id == queue_id,
            Queue.org_id == org.id,
            Queue.is_deleted == False,
        )
    )
    if not queue:
        raise HTTPException(status_code=404, detail="Doctor queue not found.")
    if not queue.is_active or queue.is_paused:
        raise HTTPException(status_code=400, detail="This doctor's queue is currently closed or paused.")
    if not queue.token_session_id:
        raise HTTPException(status_code=400, detail="No active OPD session is open for this doctor right now.")

    session = await db.get(SessionModel, queue.token_session_id)
    if (
        not session
        or session.queue_id != queue.id
        or session.org_id != org.id
        or not session.is_active
        or session.is_paused
    ):
        raise HTTPException(status_code=400, detail="No active OPD session is open for this doctor right now.")

    is_limit_reached, _, _ = await is_session_token_limit_reached(db, org.id, session.id)
    if is_limit_reached:
        raise HTTPException(status_code=403, detail="Session token limit reached. Please contact reception.")

    clean_body = body.model_copy(
        update={
            "entry_type": "auto" if kiosk else "qr",
            "session_id": None,
            "override_cap": False,
            "qr_token": None,
            "pax_count": 1,
        }
    )

    try:
        result = await token_service.join_queue(
            db, queue_id=queue_id, data=clean_body, bypass_duplicate_check=False
        )
        await db.commit()
    except HTTPException:
        await db.rollback()
        raise
    except ValueError as exc:
        await db.rollback()
        msg = str(exc)
        if "not found" in msg.lower():
            raise HTTPException(status_code=404, detail=msg)
        raise HTTPException(status_code=400, detail=msg)

    if not getattr(result, "is_existing", False):
        background_tasks.add_task(
            token_service.notify_queue_update,
            queue_id=queue_id,
            org_id=org.id,
        )
        background_tasks.add_task(
            token_service.notify_new_customer,
            queue_id=queue_id,
            org_id=org.id,
            token=f"{queue.prefix or ''}{result.token_number}",
            name=clean_body.name,
            time_str=datetime.now(timezone.utc).isoformat(),
        )
    if clean_body.send_whatsapp:
        background_tasks.add_task(
            notify_queue_event,
            event_type="queue_joined_v4",
            org_id=org.id,
            token_id=result.id,
            queue_id=queue_id,
            customer_name=clean_body.name,
            customer_phone=clean_body.phone,
            token_number=result.token_number,
            token_prefix=queue.prefix,
            queue_name=queue.name,
            position=result.position,
            tracking_id=str(result.tracking_id) if getattr(result, "tracking_id", None) else None,
            session_id=queue.token_session_id,
        )

    await record_event(
        event_type="token.join",
        org_id=org.id,
        parent_org_id=org.parent_organization_id,
        ip_address=request.client.host if request.client else None,
        resource_type="queue",
        resource_id=str(queue_id),
        details={
            "token_number": result.token_number,
            "customer_name": clean_body.name,
            "source": "hospital_kiosk" if kiosk else "hospital_lobby_qr",
        },
    )
    return result


# ── Aggregated TV Display Snapshot ────────────────────────────────────────────

@router.get("/display/{branch_slug}")
async def get_hospital_display(
    branch_slug: str,
    floor_id: Optional[uuid.UUID] = Query(None),
    department_id: Optional[uuid.UUID] = Query(None),
    db: AsyncSession = Depends(get_db),
):
    return await build_hospital_display_snapshot(
        db,
        branch_slug=branch_slug,
        floor_id=floor_id,
        department_id=department_id,
        include_private=False,
    )


# ── Feedback Summary (RBAC-Scoped) ────────────────────────────────────────────

@router.get("/feedback/summary")
async def get_feedback_summary(
    queue_id: Optional[uuid.UUID] = Query(None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_branch_admin_or_staff()),
):
    org = await _require_hospital_org(db, current_user.org_id)
    allowed = await get_allowed_queue_ids(db, current_user)
    if queue_id is not None and allowed is not None and queue_id not in allowed:
        raise HTTPException(status_code=403, detail="You are not assigned to this queue.")

    filters = [TokenFeedback.org_id == org.id]
    if queue_id is not None:
        filters.append(TokenFeedback.queue_id == queue_id)
    elif allowed is not None:
        if not allowed:
            return {
                "total_count": 0,
                "average_rating": None,
                "rating_distribution": {str(i): 0 for i in range(1, 6)},
                "tag_counts": {},
                "by_queue": [],
                "recent": [],
            }
        filters.append(TokenFeedback.queue_id.in_(list(allowed)))

    rows = list(
        (
            await db.execute(
                select(TokenFeedback)
                .where(and_(*filters))
                .order_by(TokenFeedback.created_at.desc())
                .limit(500)
            )
        ).scalars().all()
    )

    total = len(rows)
    dist = {str(i): 0 for i in range(1, 6)}
    tag_counts: dict[str, int] = {}
    by_q: dict[uuid.UUID, list[int]] = {}
    for r in rows:
        dist[str(r.rating)] = dist.get(str(r.rating), 0) + 1
        by_q.setdefault(r.queue_id, []).append(int(r.rating))
        for tag in (r.tags or []):
            t = str(tag).strip()
            if t:
                tag_counts[t] = tag_counts.get(t, 0) + 1

    avg_rating = round(sum(r.rating for r in rows) / total, 2) if total > 0 else None

    q_name_map: dict[uuid.UUID, str] = {}
    if by_q:
        q_res = await db.execute(select(Queue.id, Queue.name, Queue.doctor_name).where(Queue.id.in_(list(by_q.keys()))))
        for qid, qname, dname in q_res.all():
            q_name_map[qid] = (dname or qname or "").strip()

    by_queue_list = [
        {
            "queue_id": str(qid),
            "doctor_name": q_name_map.get(qid, ""),
            "count": len(vals),
            "average_rating": round(sum(vals) / len(vals), 2),
        }
        for qid, vals in by_q.items()
    ]
    by_queue_list.sort(key=lambda x: (-x["average_rating"], -x["count"]))

    recent = [
        {
            "id": str(r.id),
            "queue_id": str(r.queue_id),
            "doctor_name": q_name_map.get(r.queue_id, ""),
            "rating": r.rating,
            "tags": r.tags or [],
            "comment": r.comment,
            "created_at": r.created_at.isoformat(),
        }
        for r in rows[:20]
    ]

    return {
        "total_count": total,
        "average_rating": avg_rating,
        "rating_distribution": dist,
        "tag_counts": tag_counts,
        "by_queue": by_queue_list,
        "recent": recent,
    }


# ── Staff Display Guard Helper ────────────────────────────────────────────────

@router.get("/queues/{queue_id}/display-access")
async def check_queue_display_access(
    queue_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """Used by authenticated /display/[queueId] pages to block Hospital Staff A from viewing Queue B."""
    queue = await db.scalar(select(Queue).where(Queue.id == queue_id, Queue.is_deleted == False))
    if not queue:
        raise HTTPException(status_code=404, detail="Queue not found.")
    if current_user.role in ("super_admin", "organization_admin"):
        return {"allowed": True}
    if current_user.org_id != queue.org_id:
        raise HTTPException(status_code=403, detail="Access denied.")
    allowed = await get_allowed_queue_ids(db, current_user)
    if allowed is not None and queue_id not in allowed:
        raise HTTPException(status_code=403, detail="You are not assigned to this doctor's display screen.")
    return {"allowed": True}


@router.get("/display/{branch_slug}/access")
async def check_hospital_display_access(
    branch_slug: str,
    department_id: Optional[uuid.UUID] = Query(None),
    floor_id: Optional[uuid.UUID] = Query(None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """Used by authenticated /display/hospital/[branchSlug] pages to block Doctors from unassigned dept/floor views."""
    org = await db.scalar(select(Organization).where(Organization.slug == branch_slug))
    if not org or org.branch_type != "hospital":
        raise HTTPException(status_code=404, detail="Hospital branch not found.")
    if current_user.role in ("super_admin", "organization_admin"):
        return {"allowed": True}
    if current_user.org_id != org.id:
        raise HTTPException(status_code=403, detail="Access denied.")
    if not department_id and not floor_id:
        return {"allowed": True}
    allowed = await get_allowed_queue_ids(db, current_user)
    if allowed is None:
        return {"allowed": True}
    if not allowed:
        raise HTTPException(status_code=403, detail="You are not assigned to this display screen.")
    conds = [Queue.org_id == org.id, Queue.id.in_(list(allowed)), Queue.is_deleted == False]
    if department_id:
        conds.append(Queue.department_id == department_id)
    if floor_id:
        conds.append(Queue.floor_id == floor_id)
    matched = await db.scalar(select(Queue.id).where(*conds).limit(1))
    if not matched:
        raise HTTPException(status_code=403, detail="You are not assigned to this department or floor display screen.")
    return {"allowed": True}
