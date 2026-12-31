

"""
app/services/queue_service.py
Queue management business logic with strict multi-tenant enforcement.

All methods receive org_id from the authenticated JWT — never from request body.
"""
import logging
import uuid
from typing import Optional

from fastapi import HTTPException, status
from sqlalchemy import select, update, func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.queue import Queue
from app.models.token import Token
from app.schemas.queue import QueueCreate

logger = logging.getLogger(__name__)


# ─────────────────────────────────────────────────────────────────────────────
# Lane Config Helper (Counter System)
# ─────────────────────────────────────────────────────────────────────────────

def _normalize_lane_config(
    service_lines: int,
    raw_lane_config: Optional[list[dict]],
    existing_lane_config: Optional[list[dict]] = None,
) -> list[dict]:
    """Normalize lane_config to exact length `service_lines`, preserving existing `is_paused`."""
    count = max(1, min(50, int(service_lines or 1)))
    existing_by_line: dict[int, dict] = {}
    if isinstance(existing_lane_config, list):
        for item in existing_lane_config:
            if isinstance(item, dict):
                try:
                    ln = int(item.get("line_number", 0))
                    if ln >= 1:
                        existing_by_line[ln] = item
                except (ValueError, TypeError):
                    continue
    incoming_by_line: dict[int, dict] = {}
    if isinstance(raw_lane_config, list):
        for item in raw_lane_config:
            if isinstance(item, dict):
                try:
                    ln = int(item.get("line_number", 0))
                    if ln >= 1:
                        incoming_by_line[ln] = item
                except (ValueError, TypeError):
                    continue

    normalized: list[dict] = []
    for ln in range(1, count + 1):
        inc = incoming_by_line.get(ln, {})
        prev = existing_by_line.get(ln, {})
        raw_label = str(inc.get("label") or prev.get("label") or "").strip()
        label = raw_label[:60] if raw_label else f"Counter {ln}"
        is_paused = bool(inc["is_paused"]) if "is_paused" in inc else bool(prev.get("is_paused", False))
        normalized.append({
            "line_number": ln,
            "label": label,
            "is_paused": is_paused,
        })
    return normalized


# ─────────────────────────────────────────────────────────────────────────────
# Queue CRUD
# ─────────────────────────────────────────────────────────────────────────────

async def create_queue(
    db: AsyncSession,
    *,
    org_id: uuid.UUID,
    data: QueueCreate,
) -> Queue:
    """Create a new persistent queue under the given org."""
    target_name = (data.name or "").strip()
    if not target_name:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Queue name cannot be empty."
        )

    # Check for name uniqueness within this organization (including soft-deleted)
    existing_queue = await db.scalar(
        select(Queue).where(
            Queue.org_id == org_id,
            func.lower(Queue.name) == func.lower(target_name)
        )
    )
    if existing_queue:
        if existing_queue.is_deleted:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"A queue named '{target_name}' is currently in the Trash. Please restore it from Trash or choose a different name."
            )
        else:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"A queue named '{target_name}' already exists. Please choose a different name."
            )

    from app.services.entitlement_service import assert_resource_capacity
    current_count = await db.scalar(
        select(func.count(Queue.id)).where(Queue.org_id == org_id, Queue.is_deleted == False)
    ) or 0
    await assert_resource_capacity(db, org_id, "queues.max", current_count)

    from app.models.organization import Organization
    org = await db.get(Organization, org_id)
    if org and getattr(org, "max_queues_per_session", None) is not None:
        if current_count >= org.max_queues_per_session:
            from app.services.entitlement_service import format_limit_error_message, get_subscription_for_org
            sub = await get_subscription_for_org(db, org_id)
            is_trial = sub.status == "trialing" if sub else False
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=format_limit_error_message("queues.max", org.max_queues_per_session, is_trial)
            )

    service_lines = data.service_lines
    if data.table_config and len(data.table_config) > 0:
        service_lines = len(data.table_config)

    branch_type = getattr(org, "branch_type", "standard") if org else "standard"
    is_dine = bool((branch_type in ("dine", "hotel", "restaurant")) or (data.table_config and len(data.table_config) > 0))
    is_hospital = branch_type == "hospital"
    is_general = branch_type == "general"
    is_counter_system = branch_type == "counter_system"

    if is_hospital:
        requested_type = (data.queue_type or "normal").lower()
        if requested_type != "normal" or (data.service_lines or 0) > 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Hospital branches support Normal Queues only (Service Lanes and Zone/Capacity are disabled).",
            )
    elif is_general:
        requested_type = (data.queue_type or "normal").lower()
        if requested_type != "normal" or (data.service_lines or 0) > 0 or (data.max_capacity or 0) > 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="General branches support Normal Queues only (Service Lanes and Zone/Capacity are disabled).",
            )
    elif is_counter_system:
        requested_type = (data.queue_type or "service_lines").lower()
        if requested_type in ("normal", "zone"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Counter System branches support Service Lanes (counters) only.",
            )
        if (data.service_lines or 0) < 1:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Counter System queues require at least 1 counter / lane.",
            )

    if is_hospital:
        from app.models.hospital import HospitalDepartment, HospitalFloor
        if data.department_id:
            dept_ok = await db.scalar(
                select(HospitalDepartment.id).where(
                    HospitalDepartment.id == data.department_id,
                    HospitalDepartment.org_id == org_id,
                )
            )
            if not dept_ok:
                raise HTTPException(status_code=400, detail="Selected department does not belong to this branch.")
        if data.floor_id:
            fl_ok = await db.scalar(
                select(HospitalFloor.id).where(
                    HospitalFloor.id == data.floor_id,
                    HospitalFloor.org_id == org_id,
                )
            )
            if not fl_ok:
                raise HTTPException(status_code=400, detail="Selected floor does not belong to this branch.")

    from app.schemas.queue import DEFAULT_CUSTOM_FIELDS
    fields = list(data.custom_fields) if data.custom_fields else [dict(f) for f in DEFAULT_CUSTOM_FIELDS]
    if not any(f.get("key") in ("name", "full_name") for f in fields):
        fields.insert(0, dict(DEFAULT_CUSTOM_FIELDS[0]))
    if not any(f.get("key") in ("phone", "phone_number") for f in fields):
        fields.insert(1, dict(DEFAULT_CUSTOM_FIELDS[1]))
    if is_dine:
        pax_found = False
        for f in fields:
            if f.get("key") in ("pax", "pax_count", "no_of_pax", "number_of_pax"):
                f["required"] = True
                pax_found = True
        if not pax_found:
            pax_field = dict(DEFAULT_CUSTOM_FIELDS[2])
            pax_field["required"] = True
            fields.append(pax_field)

    if is_hospital or is_general:
        queue_type = "normal"
        service_lines = 0
        eff_lane_config = None
    elif is_counter_system:
        queue_type = "service_lines"
        service_lines = max(1, min(50, int(data.service_lines or 1)))
        eff_lane_config = _normalize_lane_config(service_lines, data.lane_config)
    else:
        queue_type = data.queue_type or "normal"
        if queue_type != "zone" and service_lines > 0:
            queue_type = "service_lines"
        eff_lane_config = None

    raw_org_settings = getattr(org, "hospital_settings", None) if org else None
    has_saved_defaults = isinstance(raw_org_settings, dict) and isinstance(raw_org_settings.get("appointment_defaults"), dict)
    if has_saved_defaults:
        from app.core.constants import normalize_appointment_defaults
        appt_defaults = normalize_appointment_defaults(raw_org_settings.get("appointment_defaults"))
        eff_appt_enabled = appt_defaults["appointment_enabled"]
        eff_slot_duration = appt_defaults["slot_duration"]
        eff_slot_capacity = appt_defaults["slot_capacity"]
        eff_advance_days = appt_defaults["advance_booking_days"]
        eff_min_lead_time = appt_defaults["min_lead_time_mins"]
        eff_approval_mode = appt_defaults["approval_mode"]
    else:
        eff_appt_enabled = bool(data.appointment_enabled) if not is_hospital else (True if data.appointment_enabled is None else bool(data.appointment_enabled))
        eff_slot_duration = data.slot_duration or 15
        eff_slot_capacity = data.slot_capacity or 1
        eff_advance_days = data.advance_booking_days or 14
        eff_min_lead_time = getattr(data, "min_lead_time_mins", None) if getattr(data, "min_lead_time_mins", None) is not None else 60
        eff_approval_mode = (getattr(data, "approval_mode", None) or "instant")
        if eff_approval_mode == "manual":
            eff_approval_mode = "requires_approval"

    queue = Queue(
        org_id=org_id,
        name=data.name,
        prefix=data.prefix,
        starting_sequence=data.starting_sequence,
        current_token_number=data.starting_sequence - 1,
        service_lines=service_lines,
        queue_type=queue_type,
        max_capacity=data.max_capacity if queue_type == "zone" else 0,
        zone_duration_mins=data.zone_duration_mins if queue_type == "zone" else None,
        table_config=[] if (is_hospital or is_general or is_counter_system) else (data.table_config or []),
        floor_layout=None if (is_hospital or is_general or is_counter_system) else (data.floor_layout.model_dump(mode="json", by_alias=True) if data.floor_layout else None),
        lane_config=eff_lane_config,
        custom_fields=fields if fields else None,
        open_time=data.open_time,
        close_time=data.close_time,
        appointment_enabled=eff_appt_enabled,
        slot_duration=eff_slot_duration,
        slot_capacity=eff_slot_capacity,
        advance_booking_days=eff_advance_days,
        min_lead_time_mins=eff_min_lead_time,
        approval_mode=eff_approval_mode,
        industry_template="hospital" if is_hospital else (data.industry_template or "general"),
        department_id=data.department_id if is_hospital else None,
        floor_id=data.floor_id if is_hospital else None,
        room_number=(data.room_number.strip() if is_hospital and data.room_number else None),
        doctor_name=(data.doctor_name.strip() if is_hospital and data.doctor_name else None),
        doctor_email=(data.doctor_email.strip() if is_hospital and data.doctor_email else None),
        doctor_photo_url=(data.doctor_photo_url.strip() if is_hospital and data.doctor_photo_url else None),
        session_token_cap=data.session_token_cap if is_hospital else None,
        doctor_status=(data.doctor_status or "available") if is_hospital else None,
    )
    try:
        db.add(queue)
        await db.commit()
        await db.refresh(queue)
    except IntegrityError as exc:
        await db.rollback()
        err_msg = str(exc.orig) if hasattr(exc, "orig") else str(exc)
        if "uq_queue_name" in err_msg or "unique constraint" in err_msg.lower():
            trash_check = await db.scalar(
                select(Queue).where(
                    Queue.org_id == org_id,
                    func.lower(Queue.name) == func.lower(target_name),
                    Queue.is_deleted == True
                )
            )
            if trash_check:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"A queue named '{target_name}' is currently in the Trash. Please restore it from Trash or choose a different name."
                )
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"A queue named '{target_name}' already exists. Please choose a different name."
            )
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Database integrity error while creating queue."
        )

    logger.info("Queue created | id=%s org=%s name=%r", queue.id, org_id, queue.name)
    return queue


async def check_and_auto_close_queue_session(
    db: AsyncSession,
    queue: Queue,
) -> bool:
    """Sessions remain active until staff explicitly ends them."""
    return True


async def list_queues(
    db: AsyncSession,
    *,
    org_id: uuid.UUID,
    allowed_queue_ids: Optional[set[uuid.UUID]] = None,
) -> list[Queue]:
    """List all non-deleted queues belonging to an org (optionally scoped to allowed_queue_ids)."""
    if allowed_queue_ids is not None and not allowed_queue_ids:
        return []
    query = select(Queue).where(
        Queue.org_id == org_id,
        Queue.is_deleted == False
    )
    if allowed_queue_ids is not None:
        query = query.where(Queue.id.in_(list(allowed_queue_ids)))
    result = await db.execute(query.order_by(Queue.created_at.asc()))
    queues = list(result.scalars().all())
    for q in queues:
        await check_and_auto_close_queue_session(db, q)
    return queues


async def get_queue_or_404(
    db: AsyncSession,
    *,
    queue_id: uuid.UUID,
    org_id: uuid.UUID,
    include_deleted: bool = False,
) -> Queue:
    """
    Fetch a queue by ID, scoped to org_id.
    Raises ValueError (→ 404) if not found or belongs to different org.
    """
    query = select(Queue).where(
        Queue.id == queue_id,
        Queue.org_id == org_id,     # ← TENANT ISOLATION
    )
    if not include_deleted:
        query = query.where(Queue.is_deleted == False)

    result = await db.execute(query)
    queue = result.scalar_one_or_none()
    if queue is None:
        raise ValueError(f"Queue {queue_id} not found")
    if not include_deleted:
        await check_and_auto_close_queue_session(db, queue)
    return queue


async def update_queue(
    db: AsyncSession,
    *,
    queue_id: uuid.UUID,
    org_id: uuid.UUID,
    **kwargs,
) -> Queue:
    """Update arbitrary fields on a queue, adhering to DRY principles."""
    queue = await get_queue_or_404(db, queue_id=queue_id, org_id=org_id)
    from app.models.organization import Organization
    org = await db.get(Organization, org_id)
    b_type = getattr(org, "branch_type", "standard") if org else "standard"
    if b_type == "hospital":
        if "queue_type" in kwargs and kwargs["queue_type"] and kwargs["queue_type"] != "normal":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Hospital branches support Normal Queues only.",
            )
        kwargs["queue_type"] = "normal"
        kwargs["service_lines"] = 0
        from app.models.hospital import HospitalDepartment, HospitalFloor
        if kwargs.get("department_id"):
            dept_ok = await db.scalar(
                select(HospitalDepartment.id).where(
                    HospitalDepartment.id == kwargs["department_id"],
                    HospitalDepartment.org_id == org_id,
                )
            )
            if not dept_ok:
                raise HTTPException(status_code=400, detail="Selected department does not belong to this branch.")
        if kwargs.get("floor_id"):
            fl_ok = await db.scalar(
                select(HospitalFloor.id).where(
                    HospitalFloor.id == kwargs["floor_id"],
                    HospitalFloor.org_id == org_id,
                )
            )
            if not fl_ok:
                raise HTTPException(status_code=400, detail="Selected floor does not belong to this branch.")
    elif b_type == "general":
        if ("queue_type" in kwargs and kwargs["queue_type"] and kwargs["queue_type"] != "normal") or (kwargs.get("service_lines") or 0) > 0 or (kwargs.get("max_capacity") or 0) > 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="General branches support Normal Queues only.",
            )
        kwargs["queue_type"] = "normal"
        kwargs["service_lines"] = 0
        kwargs["max_capacity"] = 0
        kwargs["lane_config"] = None
    elif b_type == "counter_system":
        if "queue_type" in kwargs and kwargs["queue_type"] and kwargs["queue_type"] != "service_lines":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Counter System branches support Service Lanes (counters) only.",
            )
        next_lines = kwargs.get("service_lines") if kwargs.get("service_lines") is not None else queue.service_lines
        if not next_lines or int(next_lines) < 1:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Counter System queues require at least 1 counter / lane.",
            )
        next_lines = max(1, min(50, int(next_lines)))
        kwargs["queue_type"] = "service_lines"
        kwargs["service_lines"] = next_lines
        kwargs["max_capacity"] = 0
        if "lane_config" in kwargs or next_lines != queue.service_lines or not queue.lane_config:
            kwargs["lane_config"] = _normalize_lane_config(
                next_lines,
                kwargs.get("lane_config"),
                existing_lane_config=queue.lane_config,
            )
        # Clean up any counter assignments beyond new line count
        if next_lines < (queue.service_lines or 0):
            from sqlalchemy import delete as sa_delete
            from app.models.counter import CounterStaffAssignment
            await db.execute(
                sa_delete(CounterStaffAssignment).where(
                    CounterStaffAssignment.org_id == org_id,
                    CounterStaffAssignment.queue_id == queue_id,
                    CounterStaffAssignment.line_number > next_lines,
                )
            )

    if "name" in kwargs and kwargs["name"]:
        target_name = str(kwargs["name"]).strip()
        if not target_name:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Queue name cannot be empty."
            )
        existing = await db.scalar(
            select(Queue).where(
                Queue.org_id == org_id,
                Queue.id != queue_id,
                func.lower(Queue.name) == func.lower(target_name)
            )
        )
        if existing:
            if existing.is_deleted:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"A queue named '{target_name}' is currently in the Trash. Please restore it from Trash or choose a different name."
                )
            else:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"A queue named '{target_name}' already exists. Please choose a different name."
                )
        kwargs["name"] = target_name

    for key, value in kwargs.items():
        if hasattr(queue, key):
            if key == "custom_fields" and value is not None:
                from app.schemas.queue import validate_custom_fields_list
                value = validate_custom_fields_list(value)

                from app.models.organization import Organization
                org = await db.get(Organization, org_id)
                is_dine = bool(
                    (org and getattr(org, "branch_type", "standard") in ("dine", "hotel", "restaurant"))
                    or (queue.table_config and len(queue.table_config) > 0)
                )
                if is_dine and value is not None:
                    pax_found = False
                    for f in value:
                        if isinstance(f, dict) and str(f.get("key", "")).lower() in ("pax", "pax_count", "no_of_pax", "number_of_pax"):
                            f["required"] = True
                            pax_found = True
                    if not pax_found:
                        from app.schemas.queue import DEFAULT_CUSTOM_FIELDS
                        pax_field = dict(DEFAULT_CUSTOM_FIELDS[2])
                        pax_field["required"] = True
                        value.append(pax_field)

                from sqlalchemy.orm.attributes import flag_modified
                flag_modified(queue, "custom_fields")
            elif key == "table_config" and value is not None:
                from sqlalchemy.orm.attributes import flag_modified
                flag_modified(queue, "table_config")
                if len(value) > 0:
                    queue.service_lines = len(value)
            elif key == "lane_config":
                from sqlalchemy.orm.attributes import flag_modified
                setattr(queue, key, value)
                flag_modified(queue, "lane_config")
                continue
            setattr(queue, key, value)
    try:
        await db.commit()
        await db.refresh(queue)
    except IntegrityError as exc:
        await db.rollback()
        err_msg = str(exc.orig) if hasattr(exc, "orig") else str(exc)
        if "uq_queue_name" in err_msg or "unique constraint" in err_msg.lower():
            target_name = kwargs.get("name", queue.name)
            trash_check = await db.scalar(
                select(Queue).where(
                    Queue.org_id == org_id,
                    Queue.id != queue_id,
                    func.lower(Queue.name) == func.lower(target_name),
                    Queue.is_deleted == True
                )
            )
            if trash_check:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"A queue named '{target_name}' is currently in the Trash. Please restore it from Trash or choose a different name."
                )
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"A queue named '{target_name}' already exists. Please choose a different name."
            )
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Database integrity error while updating queue."
        )

    await check_and_auto_close_queue_session(db, queue)
    return queue

async def set_queue_active(
    db: AsyncSession,
    *,
    queue_id: uuid.UUID,
    org_id: uuid.UUID,
    is_active: bool,
) -> Queue:
    return await update_queue(db, queue_id=queue_id, org_id=org_id, is_active=is_active)

async def set_queue_paused(
    db: AsyncSession,
    *,
    queue_id: uuid.UUID,
    org_id: uuid.UUID,
    is_paused: bool,
) -> Queue:
    updates: dict[str, object] = {"is_paused": is_paused}
    if not is_paused:
        updates["announcement"] = ""
    return await update_queue(db, queue_id=queue_id, org_id=org_id, **updates)

async def set_queue_announcement(
    db: AsyncSession,
    *,
    queue_id: uuid.UUID,
    org_id: uuid.UUID,
    announcement: str,
) -> Queue:
    return await update_queue(db, queue_id=queue_id, org_id=org_id, announcement=announcement)


async def delete_queue(
    db: AsyncSession,
    *,
    queue_id: uuid.UUID,
    org_id: uuid.UUID,
) -> None:
    """Soft-delete a queue."""
    from datetime import datetime, timezone
    queue = await get_queue_or_404(db, queue_id=queue_id, org_id=org_id)
    queue.is_deleted = True
    queue.deleted_at = datetime.now(timezone.utc)
    queue.is_active = False # Deactivate it as well
    await db.commit()
    logger.info("Queue soft-deleted | id=%s org=%s", queue_id, org_id)

from sqlalchemy.orm import joinedload

async def list_trash_queues(
    db: AsyncSession,
    *,
    org_id: uuid.UUID,
    limit: int = 20,
    offset: int = 0,
) -> list[Queue]:
    """List soft-deleted queues for an organization."""
    query = select(Queue).where(
        Queue.org_id == org_id,
        Queue.is_deleted == True
    ).order_by(Queue.deleted_at.desc()).limit(limit).offset(offset)
    result = await db.execute(query)
    return list(result.scalars().all())

async def restore_queue(
    db: AsyncSession,
    *,
    queue_id: uuid.UUID,
    org_id: uuid.UUID,
) -> Queue:
    """Restore a soft-deleted queue, checking session limits."""
    queue = await get_queue_or_404(db, queue_id=queue_id, org_id=org_id, include_deleted=True)
    if not queue.is_deleted:
        return queue # Already active

    from app.services.entitlement_service import assert_resource_capacity
    current_count = await db.scalar(
        select(func.count(Queue.id)).where(Queue.org_id == org_id, Queue.is_deleted == False)
    ) or 0
    await assert_resource_capacity(db, org_id, "queues.max", current_count)

    from app.models.organization import Organization
    org = await db.get(Organization, org_id)
    if org and getattr(org, "max_queues_per_session", None) is not None:
        if current_count >= org.max_queues_per_session:
            from app.services.entitlement_service import format_limit_error_message, get_subscription_for_org
            sub = await get_subscription_for_org(db, org_id)
            is_trial = sub.status == "trialing" if sub else False
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=format_limit_error_message("queues.max", org.max_queues_per_session, is_trial)
            )

    queue.is_deleted = False
    queue.deleted_at = None
    queue.is_active = True
    await db.commit()
    await db.refresh(queue)
    logger.info("Queue restored | id=%s org=%s", queue_id, org_id)
    return queue
