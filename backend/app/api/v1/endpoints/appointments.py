"""
app/api/v1/endpoints/appointments.py
Staff and branch admin endpoints for managing appointments and early bookings.
"""
import logging
import uuid
from datetime import date
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status, BackgroundTasks
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import ensure_staff_can_access_queue, get_allowed_queue_ids, require_branch_admin, require_branch_admin_or_staff
from app.db.deps import get_db
from app.models.user import User
from app.models.queue import Queue
from app.models.appointment import Appointment, AppointmentStatus
from app.schemas.appointment import (
    AppointmentResponse,
    StaffAppointmentCreate,
    AppointmentUpdate,
    AppointmentCreate,
)
from app.services.appointment_service import (
    list_appointments,
    create_appointment,
    check_in_appointment,
    maybe_remove_appointment_token,
    _is_next_day_slot,
)

logger = logging.getLogger(__name__)


async def check_appointment_feature_enabled(
    current_user: User = Depends(require_branch_admin_or_staff()),
    db: AsyncSession = Depends(get_db),
) -> User:
    if not current_user.org_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="User does not belong to an organization")
    from app.models.organization import Organization
    from app.models.parent_organization import ParentOrganization
    org = await db.get(Organization, current_user.org_id)
    if not org:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Organization not found")
    po = await db.get(ParentOrganization, org.parent_organization_id) if org.parent_organization_id else None
    if not (bool(getattr(org, "appointment_feature_enabled", False)) or (bool(getattr(po, "appointment_feature_enabled", False)) if po else False)):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Appointment feature is not enabled for this branch. Please contact Super Admin to enable it.",
        )
    return current_user

router = APIRouter(dependencies=[Depends(check_appointment_feature_enabled)])


@router.get("", response_model=List[AppointmentResponse])
async def get_appointments(
    queue_id: Optional[uuid.UUID] = Query(None),
    target_date: Optional[date] = Query(None, alias="date"),
    start_date: Optional[date] = Query(None),
    end_date: Optional[date] = Query(None),
    status_param: Optional[AppointmentStatus] = Query(None, alias="status"),
    search: Optional[str] = Query(None),
    limit: int = Query(200, ge=1, le=500),
    offset: int = Query(0, ge=0),
    current_user: User = Depends(require_branch_admin_or_staff()),
    db: AsyncSession = Depends(get_db),
):
    """List appointments for the current user's organization with optional filters."""
    allowed = await get_allowed_queue_ids(db, current_user)
    if queue_id is not None and allowed is not None and queue_id not in allowed:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="You are not assigned to this queue.")

    appts = await list_appointments(
        db,
        org_id=current_user.org_id,
        queue_id=queue_id,
        allowed_queue_ids=allowed,
        target_date=target_date,
        start_date=start_date,
        end_date=end_date,
        status=status_param,
        search=search,
        limit=limit,
        offset=offset,
    )

    # Attach queue_name, token info, and is_next_day for UI display
    queue_obj_map: dict = {}
    for a in appts:
        if a.queue_id not in queue_obj_map:
            q = await db.get(Queue, a.queue_id)
            queue_obj_map[a.queue_id] = q
        q = queue_obj_map.get(a.queue_id)
        a.queue_name = q.name if q else ""
        a.is_next_day = _is_next_day_slot(
            a.start_time,
            q.open_time if q else None,
            q.close_time if q else None,
        )

        if a.token_id:
            from app.models.token import Token
            tok = await db.get(Token, a.token_id)
            if tok:
                a.token_number = tok.token_number
                a.token_prefix = q.prefix if q else ""

    # Attach call statistics for each appointment
    if appts:
        from app.models.call_log import CallLog
        from sqlalchemy import func
        appt_ids = [a.id for a in appts]
        call_stats_res = await db.execute(
            select(
                CallLog.appointment_id,
                func.count(CallLog.id).label("call_count"),
                func.sum(CallLog.duration_seconds).label("total_duration"),
                func.max(CallLog.created_at).label("last_called_at"),
            )
            .where(CallLog.appointment_id.in_(appt_ids))
            .group_by(CallLog.appointment_id)
        )
        call_stats_map = {
            row.appointment_id: {
                "call_count": row.call_count or 0,
                "total_duration": row.total_duration or 0,
                "last_called_at": row.last_called_at,
            }
            for row in call_stats_res.all()
        }
        for a in appts:
            cstats = call_stats_map.get(a.id, {})
            a.call_count = cstats.get("call_count", 0)
            a.total_call_duration_seconds = cstats.get("total_duration", 0)
            a.last_called_at = cstats.get("last_called_at", None)

    return appts


@router.post("", response_model=AppointmentResponse, status_code=status.HTTP_201_CREATED)
async def staff_create_appointment(
    data: StaffAppointmentCreate,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(require_branch_admin_or_staff()),
    db: AsyncSession = Depends(get_db),
):
    """Staff books an appointment manually for a customer."""
    # Verify queue belongs to user's org
    q_res = await db.execute(
        select(Queue).where(
            Queue.id == data.queue_id,
            Queue.org_id == current_user.org_id,
            Queue.is_deleted.is_(False),
        )
    )
    queue = q_res.scalar_one_or_none()
    if not queue:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Queue not found in this organization")
    await ensure_staff_can_access_queue(db, current_user, queue.id)

    appt_create_data = AppointmentCreate(
        customer_name=data.customer_name,
        customer_phone=data.customer_phone,
        customer_email=data.customer_email,
        appointment_date=data.appointment_date,
        start_time=data.start_time,
        pax_count=data.pax_count,
        mr_number=data.mr_number,
        external_patient_id=data.external_patient_id,
        custom_data=data.custom_data,
    )

    try:
        appt = await create_appointment(
            db,
            queue_id=data.queue_id,
            data=appt_create_data,
            booked_by=f"staff_{current_user.email or current_user.id}"[:255],
        )
        if data.notes:
            appt.notes = data.notes
        await db.commit()
        await db.refresh(appt)
        appt.queue_name = queue.name
        appt.is_next_day = _is_next_day_slot(appt.start_time, queue.open_time, queue.close_time)

        # Dispatch WhatsApp appointment booking confirmation
        if appt.customer_phone:
            from app.services.notification_service import notify_appointment_booked
            from app.models.organization import Organization
            org = await db.get(Organization, appt.org_id)
            org_name = org.name if org else ""

            date_str = appt.appointment_date.strftime("%d %b %Y")
            start_str = appt.start_time.strftime("%I:%M %p").lstrip("0")
            end_str = appt.end_time.strftime("%I:%M %p").lstrip("0")
            time_slot_str = f"{start_str} - {end_str}"

            background_tasks.add_task(
                notify_appointment_booked,
                appointment_id=appt.id,
                org_id=appt.org_id,
                queue_id=appt.queue_id,
                customer_name=appt.customer_name,
                customer_phone=appt.customer_phone,
                booking_reference=appt.booking_reference,
                appointment_date=date_str,
                time_slot=time_slot_str,
                queue_name=queue.name,
                organization_name=org_name,
            )

        return appt
    except ValueError as e:
        await db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    except Exception as e:
        await db.rollback()
        logger.error("Failed to create staff appointment: %s", e, exc_info=True)
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Failed to create appointment")


from pydantic import BaseModel, Field
from typing import Literal


class AppointmentSettingsPayload(BaseModel):
    appointment_enabled: bool = True
    slot_duration: int = Field(default=15, ge=5, le=1440)
    slot_capacity: int = Field(default=1, ge=1, le=500)
    advance_booking_days: int = Field(default=14, ge=1, le=365)
    min_lead_time_mins: int = Field(default=60, ge=0, le=10080)
    approval_mode: Literal["instant", "requires_approval", "manual"] = "instant"


class AppointmentDefaultsPayload(AppointmentSettingsPayload):
    apply_to: Literal["all", "non_custom"] = "non_custom"


def _serialize_queue_appointment_cfg(q: Queue, custom_ids: set[str]) -> dict:
    mode = getattr(q, "approval_mode", "instant") or "instant"
    if mode == "manual":
        mode = "requires_approval"
    return {
        "queue_id": str(q.id),
        "queue_name": q.name,
        "doctor_name": getattr(q, "doctor_name", None) or q.name,
        "room_number": getattr(q, "room_number", None),
        "department_id": str(q.department_id) if getattr(q, "department_id", None) else None,
        "floor_id": str(q.floor_id) if getattr(q, "floor_id", None) else None,
        "appointment_enabled": bool(getattr(q, "appointment_enabled", False)),
        "slot_duration": int(getattr(q, "slot_duration", 15) or 15),
        "slot_capacity": int(getattr(q, "slot_capacity", 1) or 1),
        "advance_booking_days": int(getattr(q, "advance_booking_days", 14) or 14),
        "min_lead_time_mins": int(getattr(q, "min_lead_time_mins", 60) if getattr(q, "min_lead_time_mins", None) is not None else 60),
        "approval_mode": mode,
        "is_custom": str(q.id) in custom_ids,
    }


@router.get("/settings")
async def get_branch_appointment_settings(
    current_user: User = Depends(require_branch_admin()),
    db: AsyncSession = Depends(get_db),
):
    """Return branch-wide default appointment settings and per-queue effective values."""
    from app.core.constants import normalize_appointment_defaults
    from app.models.organization import Organization

    org = await db.get(Organization, current_user.org_id)
    if not org:
        raise HTTPException(status_code=404, detail="Branch not found")
    raw_settings = dict(getattr(org, "hospital_settings", None) or {})
    defaults = normalize_appointment_defaults(raw_settings.get("appointment_defaults"))
    custom_ids = set(str(x) for x in (raw_settings.get("appointment_custom_queue_ids") or []))

    queues_res = await db.execute(
        select(Queue)
        .where(Queue.org_id == current_user.org_id, Queue.is_deleted == False)
        .order_by(Queue.name.asc())
    )
    queues = list(queues_res.scalars().all())
    return {
        "branch_slug": org.slug,
        "branch_type": org.branch_type,
        "defaults": defaults,
        "custom_queue_ids": sorted(custom_ids),
        "queues": [_serialize_queue_appointment_cfg(q, custom_ids) for q in queues],
    }


@router.put("/settings/defaults")
async def update_branch_appointment_defaults(
    body: AppointmentDefaultsPayload,
    current_user: User = Depends(require_branch_admin()),
    db: AsyncSession = Depends(get_db),
):
    """Save branch-wide default appointment settings and apply to all or non-custom queues."""
    from sqlalchemy.orm.attributes import flag_modified
    from app.core.constants import normalize_appointment_defaults
    from app.models.organization import Organization

    org = await db.get(Organization, current_user.org_id)
    if not org:
        raise HTTPException(status_code=404, detail="Branch not found")

    raw_settings = dict(getattr(org, "hospital_settings", None) or {})
    defaults = normalize_appointment_defaults(body.model_dump())
    custom_ids = set(str(x) for x in (raw_settings.get("appointment_custom_queue_ids") or []))

    queues_res = await db.execute(
        select(Queue).where(Queue.org_id == current_user.org_id, Queue.is_deleted == False)
    )
    queues = list(queues_res.scalars().all())

    updated_count = 0
    for q in queues:
        if body.apply_to == "non_custom" and str(q.id) in custom_ids:
            continue
        q.appointment_enabled = defaults["appointment_enabled"]
        q.slot_duration = defaults["slot_duration"]
        q.slot_capacity = defaults["slot_capacity"]
        q.advance_booking_days = defaults["advance_booking_days"]
        q.min_lead_time_mins = defaults["min_lead_time_mins"]
        q.approval_mode = defaults["approval_mode"]
        updated_count += 1

    if body.apply_to == "all":
        custom_ids = set()

    raw_settings["appointment_defaults"] = defaults
    raw_settings["appointment_custom_queue_ids"] = sorted(custom_ids)
    org.hospital_settings = raw_settings
    flag_modified(org, "hospital_settings")
    await db.commit()

    return {
        "defaults": defaults,
        "updated_count": updated_count,
        "custom_queue_ids": sorted(custom_ids),
        "queues": [_serialize_queue_appointment_cfg(q, custom_ids) for q in queues],
    }


@router.put("/settings/queues/{queue_id}")
async def update_queue_appointment_settings(
    queue_id: uuid.UUID,
    body: AppointmentSettingsPayload,
    current_user: User = Depends(require_branch_admin()),
    db: AsyncSession = Depends(get_db),
):
    """Customize appointment settings for a single department/doctor queue."""
    from sqlalchemy.orm.attributes import flag_modified
    from app.core.constants import normalize_appointment_defaults
    from app.models.organization import Organization

    org = await db.get(Organization, current_user.org_id)
    if not org:
        raise HTTPException(status_code=404, detail="Branch not found")
    q = await db.scalar(
        select(Queue).where(Queue.id == queue_id, Queue.org_id == current_user.org_id, Queue.is_deleted == False)
    )
    if not q:
        raise HTTPException(status_code=404, detail="Queue not found")

    cfg = normalize_appointment_defaults(body.model_dump())
    q.appointment_enabled = cfg["appointment_enabled"]
    q.slot_duration = cfg["slot_duration"]
    q.slot_capacity = cfg["slot_capacity"]
    q.advance_booking_days = cfg["advance_booking_days"]
    q.min_lead_time_mins = cfg["min_lead_time_mins"]
    q.approval_mode = cfg["approval_mode"]

    raw_settings = dict(getattr(org, "hospital_settings", None) or {})
    custom_ids = set(str(x) for x in (raw_settings.get("appointment_custom_queue_ids") or []))
    custom_ids.add(str(q.id))
    raw_settings["appointment_custom_queue_ids"] = sorted(custom_ids)
    org.hospital_settings = raw_settings
    flag_modified(org, "hospital_settings")
    await db.commit()
    await db.refresh(q)
    return _serialize_queue_appointment_cfg(q, custom_ids)


@router.post("/settings/queues/{queue_id}/reset")
async def reset_queue_appointment_settings(
    queue_id: uuid.UUID,
    current_user: User = Depends(require_branch_admin()),
    db: AsyncSession = Depends(get_db),
):
    """Reset a single queue's appointment settings back to branch defaults."""
    from sqlalchemy.orm.attributes import flag_modified
    from app.core.constants import normalize_appointment_defaults
    from app.models.organization import Organization

    org = await db.get(Organization, current_user.org_id)
    if not org:
        raise HTTPException(status_code=404, detail="Branch not found")
    q = await db.scalar(
        select(Queue).where(Queue.id == queue_id, Queue.org_id == current_user.org_id, Queue.is_deleted == False)
    )
    if not q:
        raise HTTPException(status_code=404, detail="Queue not found")

    raw_settings = dict(getattr(org, "hospital_settings", None) or {})
    defaults = normalize_appointment_defaults(raw_settings.get("appointment_defaults"))
    q.appointment_enabled = defaults["appointment_enabled"]
    q.slot_duration = defaults["slot_duration"]
    q.slot_capacity = defaults["slot_capacity"]
    q.advance_booking_days = defaults["advance_booking_days"]
    q.min_lead_time_mins = defaults["min_lead_time_mins"]
    q.approval_mode = defaults["approval_mode"]

    custom_ids = set(str(x) for x in (raw_settings.get("appointment_custom_queue_ids") or []))
    custom_ids.discard(str(q.id))
    raw_settings["appointment_custom_queue_ids"] = sorted(custom_ids)
    org.hospital_settings = raw_settings
    flag_modified(org, "hospital_settings")
    await db.commit()
    await db.refresh(q)
    return _serialize_queue_appointment_cfg(q, custom_ids)


@router.get("/{appointment_id}", response_model=AppointmentResponse)
async def get_appointment_detail(
    appointment_id: uuid.UUID,
    current_user: User = Depends(require_branch_admin_or_staff()),
    db: AsyncSession = Depends(get_db),
):
    """Get single appointment details."""
    res = await db.execute(
        select(Appointment).where(
            Appointment.id == appointment_id,
            Appointment.org_id == current_user.org_id,
        )
    )
    appt = res.scalar_one_or_none()
    if not appt:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Appointment not found")
    await ensure_staff_can_access_queue(db, current_user, appt.queue_id)

    q = await db.get(Queue, appt.queue_id)
    appt.queue_name = q.name if q else ""
    appt.is_next_day = _is_next_day_slot(
        appt.start_time,
        q.open_time if q else None,
        q.close_time if q else None,
    )

    from app.models.call_log import CallLog
    from sqlalchemy import func
    call_stats_res = await db.execute(
        select(
            func.count(CallLog.id).label("call_count"),
            func.sum(CallLog.duration_seconds).label("total_duration"),
            func.max(CallLog.created_at).label("last_called_at"),
        )
        .where(CallLog.appointment_id == appt.id)
    )
    row = call_stats_res.first()
    if row:
        appt.call_count = row.call_count or 0
        appt.total_call_duration_seconds = row.total_duration or 0
        appt.last_called_at = row.last_called_at

    return appt


@router.patch("/{appointment_id}", response_model=AppointmentResponse)
async def update_appointment(
    appointment_id: uuid.UUID,
    data: AppointmentUpdate,
    current_user: User = Depends(require_branch_admin_or_staff()),
    db: AsyncSession = Depends(get_db),
):
    """Update appointment status, notes, or reschedule slot."""
    res = await db.execute(
        select(Appointment).where(
            Appointment.id == appointment_id,
            Appointment.org_id == current_user.org_id,
        )
    )
    appt = res.scalar_one_or_none()
    if not appt:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Appointment not found")
    await ensure_staff_can_access_queue(db, current_user, appt.queue_id)

    if data.status is not None:
        appt.status = data.status
    if data.notes is not None:
        appt.notes = data.notes
    if data.custom_data is not None:
        appt.custom_data = data.custom_data

    if data.appointment_date or data.start_time:
        new_date = data.appointment_date or appt.appointment_date
        new_start = data.start_time or appt.start_time.strftime("%H:%M")
        from app.services.appointment_service import _parse_time_hhmm
        appt.appointment_date = new_date
        appt.start_time = _parse_time_hhmm(new_start)
        q = await db.get(Queue, appt.queue_id)
        from datetime import datetime, timedelta
        appt.end_time = (datetime.combine(new_date, appt.start_time) + timedelta(minutes=q.slot_duration or 15)).time()

    # If appointment is being cancelled, remove the linked waiting token
    if data.status == AppointmentStatus.cancelled:
        await maybe_remove_appointment_token(db, appt)

    await db.commit()
    await db.refresh(appt)
    q = await db.get(Queue, appt.queue_id)
    appt.queue_name = q.name if q else ""
    appt.is_next_day = _is_next_day_slot(
        appt.start_time,
        q.open_time if q else None,
        q.close_time if q else None,
    )
    return appt


@router.post("/{appointment_id}/approve", response_model=AppointmentResponse)
async def approve_appointment(
    appointment_id: uuid.UUID,
    current_user: User = Depends(require_branch_admin_or_staff()),
    db: AsyncSession = Depends(get_db),
):
    """Approve a pending appointment."""
    res = await db.execute(
        select(Appointment).where(
            Appointment.id == appointment_id,
            Appointment.org_id == current_user.org_id,
        )
    )
    appt = res.scalar_one_or_none()
    if not appt:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Appointment not found")
    await ensure_staff_can_access_queue(db, current_user, appt.queue_id)

    appt.status = AppointmentStatus.confirmed
    await db.commit()
    await db.refresh(appt)
    q = await db.get(Queue, appt.queue_id)
    appt.queue_name = q.name if q else ""
    return appt


@router.post("/{appointment_id}/reject", response_model=AppointmentResponse)
async def reject_appointment(
    appointment_id: uuid.UUID,
    current_user: User = Depends(require_branch_admin_or_staff()),
    db: AsyncSession = Depends(get_db),
):
    """Reject a pending appointment."""
    res = await db.execute(
        select(Appointment).where(
            Appointment.id == appointment_id,
            Appointment.org_id == current_user.org_id,
        )
    )
    appt = res.scalar_one_or_none()
    if not appt:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Appointment not found")
    await ensure_staff_can_access_queue(db, current_user, appt.queue_id)

    appt.status = AppointmentStatus.cancelled
    await maybe_remove_appointment_token(db, appt)
    await db.commit()
    await db.refresh(appt)
    q = await db.get(Queue, appt.queue_id)
    appt.queue_name = q.name if q else ""
    appt.is_next_day = _is_next_day_slot(
        appt.start_time,
        q.open_time if q else None,
        q.close_time if q else None,
    )
    return appt


@router.post("/{appointment_id}/check-in")
async def staff_check_in_appointment(
    appointment_id: uuid.UUID,
    background_tasks: BackgroundTasks,
    session_id: Optional[uuid.UUID] = Query(None),
    override_cap: bool = Query(False),
    current_user: User = Depends(require_branch_admin_or_staff()),
    db: AsyncSession = Depends(get_db),
):
    """Staff checks in an arriving customer, admitting them into today's active session."""
    res = await db.execute(
        select(Appointment).where(
            Appointment.id == appointment_id,
            Appointment.org_id == current_user.org_id,
        )
    )
    appt = res.scalar_one_or_none()
    if not appt:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Appointment not found")
    await ensure_staff_can_access_queue(db, current_user, appt.queue_id)

    try:
        updated_appt, token = await check_in_appointment(
            db,
            appointment=appt,
            session_id=session_id,
            checked_in_by=f"staff_{current_user.email or current_user.id}"[:255],
            override_cap=override_cap,
        )
        await db.commit()
        q = await db.get(Queue, appt.queue_id)

        # Dispatch WhatsApp "queue_joined_v4" notification to customer's phone
        if token.customer_phone:
            from app.services.token_service import _count_waiting_ahead
            from app.services.notification_service import notify_queue_event
            from app.models.organization import Organization

            position = await _count_waiting_ahead(
                db,
                queue_id=q.id if q else appt.queue_id,
                token_number=token.token_number,
                session_id=token.session_id,
            )
            org = await db.get(Organization, appt.org_id)
            org_name = org.name if org else ""

            background_tasks.add_task(
                notify_queue_event,
                event_type="queue_joined_v4",
                org_id=appt.org_id,
                token_id=token.id,
                queue_id=q.id if q else appt.queue_id,
                customer_name=token.customer_name,
                customer_phone=token.customer_phone,
                token_number=token.token_number,
                token_prefix=q.prefix if q else "",
                queue_name=q.name if q else "",
                position=position,
                tracking_id=str(token.tracking_id) if hasattr(token, "tracking_id") and token.tracking_id else None,
                organization_name=org_name,
                session_id=token.session_id,
            )

        return {
            "message": "Customer checked in successfully",
            "token_id": str(token.id),
            "token_number": token.token_number,
            "prefix": q.prefix if q else "A",
            "status": updated_appt.status.value,
        }
    except ValueError as e:
        await db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    except Exception as e:
        await db.rollback()
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Staff check-in failed")


@router.delete("/{appointment_id}")
async def delete_appointment(
    appointment_id: uuid.UUID,
    current_user: User = Depends(require_branch_admin()),
    db: AsyncSession = Depends(get_db),
):
    """Permanently delete an appointment record (branch managers only; restricted staff/doctors blocked)."""
    if current_user.role in ("staff", "doctor"):
        detail = (
            "Doctors cannot delete appointments."
            if current_user.role == "doctor"
            else "Staff members cannot delete appointments."
        )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=detail,
        )
    res = await db.execute(
        select(Appointment).where(
            Appointment.id == appointment_id,
            Appointment.org_id == current_user.org_id,
        )
    )
    appt = res.scalar_one_or_none()
    if not appt:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Appointment not found")

    await db.delete(appt)
    await db.commit()
    return {"message": "Appointment deleted successfully"}

