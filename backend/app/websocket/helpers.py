"""
app/websocket/helpers.py
Queue state snapshot builder — sent on connect and after every update.

Provides a single function to build the full queue state that prevents
UI desync on reconnection.
"""
import logging
import uuid
from datetime import datetime
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.queue import Queue
from app.models.token import Token, TokenStatus
from app.models.organization import Organization

logger = logging.getLogger(__name__)


async def build_queue_snapshot(
    db: AsyncSession,
    *,
    queue_id: uuid.UUID,
    is_admin: bool = False,
) -> dict:
    """
    Build a complete queue state snapshot for WebSocket clients.

    Sent:
      - On initial WebSocket connect (prevents desync)
      - After every queue state change (via Redis publish)

    Returns dict with:
      type, queue_id, queue_name, prefix, current_serving,
      waiting_count, last_called, recent_tokens
    """
    # ── Queue metadata ─────────────────────────────────────────────
    q_result = await db.execute(select(Queue).where(Queue.id == queue_id))
    queue = q_result.scalar_one_or_none()
    if queue is None:
        return {"type": "error", "message": "Queue not found"}

    # ── Org Branding ───────────────────────────────────────────────
    org_result = await db.execute(select(Organization).where(Organization.id == queue.org_id))
    org = org_result.scalar_one_or_none()
    
    from app.models.parent_organization import ParentOrganization
    parent_org = None
    if org and org.parent_organization_id:
        parent_org_result = await db.execute(select(ParentOrganization).where(ParentOrganization.id == org.parent_organization_id))
        parent_org = parent_org_result.scalar_one_or_none()
    
    # ── Session info for current session ───────────────────────────
    session_date_str = None
    is_past_session = False
    session_is_current = False
    within_hours = True
    session = None
    session_active = False
    session_paused = False
    if queue.token_session_id:
        from app.models.session import Session
        session = await db.get(Session, queue.token_session_id)
        if session:
            session_active = bool(session.is_active)
            session_paused = bool(session.is_paused)
            session_date_str = session.session_date.isoformat()
            is_past_session = not session_active
            session_is_current = session_active
            within_hours = True

    # ── Currently serving ──────────────────────────────────────────
    # ── All serving tokens (multi-lane: all N lanes) ───────────────
    serving_rows = []
    serving_token = None
    current_serving = 0
    serving_details = None
    all_serving_tokens = []

    if session_active and queue.token_session_id:
        all_serving_result = await db.execute(
            select(Token)
            .where(
                Token.queue_id == queue_id,
                Token.session_id == queue.token_session_id,
                Token.status == TokenStatus.serving,
            )
            .order_by(Token.assigned_line.asc().nullsfirst(), Token.token_number.asc())
        )
        serving_rows = list(all_serving_result.scalars().all())
        serving_token = max(serving_rows, key=lambda token: token.token_number, default=None)
        current_serving = serving_token.token_number if serving_token else 0
        if serving_token:
            serving_details = {
                "token_number": serving_token.token_number,
                "session_id": str(serving_token.session_id) if getattr(serving_token, "session_id", None) else None,
                "customer_name": serving_token.customer_name,
                "mr_number": getattr(serving_token, "mr_number", None),
                "assigned_line": serving_token.assigned_line,
                "called_via_invite": serving_token.called_via_invite,
                "entry_type": getattr(serving_token, "entry_type", "qr"),
                "pax_count": getattr(serving_token, "pax_count", 1),
                "served_at": serving_token.served_at.isoformat() if serving_token.served_at else None,
            }
            if is_admin:
                serving_details["payment_status"] = getattr(serving_token, "payment_status", "pending")
                serving_details["customer_age"] = serving_token.customer_age
                serving_details["customer_phone"] = serving_token.customer_phone
                serving_details["companion_names"] = serving_token.companion_names
                serving_details["custom_data"] = getattr(serving_token, "custom_data", None)
                serving_details["field_schema"] = getattr(serving_token, "field_schema", None)

        for t in serving_rows:
            sd = {
                "token_number": t.token_number,
                "session_id": str(t.session_id) if getattr(t, "session_id", None) else None,
                "customer_name": t.customer_name,
                "mr_number": getattr(t, "mr_number", None),
                "assigned_line": t.assigned_line,
                "called_via_invite": t.called_via_invite,
                "served_at": t.served_at.isoformat() if t.served_at else None,
                "entry_type": getattr(t, "entry_type", "qr"),
                "pax_count": getattr(t, "pax_count", 1),
                "shared_lines": getattr(t, "shared_lines", []),
                "completed_lines": getattr(t, "completed_lines", []),
            }
            if is_admin:
                sd["id"] = str(t.id)
                sd["payment_status"] = getattr(t, "payment_status", "pending")
                sd["customer_phone"] = t.customer_phone
                sd["customer_age"] = t.customer_age
                sd["custom_data"] = getattr(t, "custom_data", None)
                sd["field_schema"] = getattr(t, "field_schema", None)
            all_serving_tokens.append(sd)

    # ── Waiting count ──────────────────────────────────────────────
    counts_result = await db.execute(
        select(
            func.count(Token.id).filter(Token.status == TokenStatus.waiting),
            func.count(Token.id).filter(Token.status == TokenStatus.done),
            func.count(Token.id).filter(Token.status == TokenStatus.skipped),
            func.count(Token.id).filter(Token.status == TokenStatus.deleted),
            func.count(Token.id),
        ).where(
            Token.queue_id == queue_id,
            Token.session_id == queue.token_session_id,
        )
    )
    waiting_count, done_count, skipped_count, deleted_count, issued_count = counts_result.one()
    if not queue.token_session_id:
        issued_count = 0

    # ── Recent tokens (last 5 served/serving/skipped/deleted for display) ───
    recent_result = await db.execute(
        select(Token)
        .where(
            Token.queue_id == queue_id,
            Token.session_id == queue.token_session_id,
            Token.status.in_([TokenStatus.serving, TokenStatus.done, TokenStatus.skipped, TokenStatus.deleted]),
        )
        .order_by(Token.token_number.desc())
        .limit(50)
    )
    
    recent_rows = recent_result.scalars().all()
    recent_tokens = []
    for t in recent_rows:
        token_data = {
            "token_number": t.token_number,
            "session_id": str(t.session_id) if getattr(t, "session_id", None) else None,
            "status": t.status.value,
            "created_at": t.created_at.isoformat() if t.created_at else None,
            "served_at": t.served_at.isoformat() if t.served_at else None,
            "completed_at": t.completed_at.isoformat() if t.completed_at else None,
            "customer_name": t.customer_name,
            "assigned_line": t.assigned_line,
            "called_via_invite": t.called_via_invite,
            "entry_type": getattr(t, "entry_type", "qr"),
            "skipped_at": getattr(t, "skipped_at", None).isoformat() if getattr(t, "skipped_at", None) else None,
            "deleted_at": getattr(t, "deleted_at", None).isoformat() if getattr(t, "deleted_at", None) else None,
            "recalled_at": getattr(t, "recalled_at", None).isoformat() if getattr(t, "recalled_at", None) else None,
            "pax_count": getattr(t, "pax_count", 1),
        }
        if is_admin:
            token_data["id"] = str(t.id)
            token_data["customer_age"] = t.customer_age
            token_data["customer_phone"] = t.customer_phone
            token_data["companion_names"] = t.companion_names
            token_data["removed_by"] = getattr(t, "removed_by", None)
            token_data["custom_data"] = getattr(t, "custom_data", None)
            token_data["field_schema"] = getattr(t, "field_schema", None)
            token_data["shared_lines"] = list(getattr(t, "shared_lines", None) or [])
            token_data["completed_lines"] = list(getattr(t, "completed_lines", None) or [])
            token_data["payment_status"] = getattr(t, "payment_status", None) or "pending"
        recent_tokens.append(token_data)

    # ── Waiting tokens (all of them, or limit 200 for large queues) ──
    waiting_tokens = []
    waiting_tokens_result = await db.execute(
        select(Token)
        .where(
            Token.queue_id == queue_id,
            Token.session_id == queue.token_session_id,
            Token.status == TokenStatus.waiting,
        )
        .order_by(Token.token_number.asc())
        .limit(200)
    )
    waiting_rows = waiting_tokens_result.scalars().all()

    for t in waiting_rows:
        token_data = {
            "id": str(t.id),
            "token_number": t.token_number,
            "session_id": str(t.session_id) if getattr(t, "session_id", None) else None,
            "status": t.status.value,
            "created_at": t.created_at.isoformat() if t.created_at else None,
            "served_at": t.served_at.isoformat() if t.served_at else None,
            "completed_at": t.completed_at.isoformat() if t.completed_at else None,
            "customer_name": t.customer_name,
            "assigned_line": t.assigned_line,
            "called_via_invite": t.called_via_invite,
            "entry_type": getattr(t, "entry_type", "qr"),
            "skipped_at": getattr(t, "skipped_at", None).isoformat() if getattr(t, "skipped_at", None) else None,
            "deleted_at": getattr(t, "deleted_at", None).isoformat() if getattr(t, "deleted_at", None) else None,
            "recalled_at": getattr(t, "recalled_at", None).isoformat() if getattr(t, "recalled_at", None) else None,
            "pax_count": getattr(t, "pax_count", 1),
        }
        if is_admin:
            token_data["customer_age"] = t.customer_age
            token_data["customer_phone"] = t.customer_phone
            token_data["companion_names"] = t.companion_names
            token_data["removed_by"] = getattr(t, "removed_by", None)
            token_data["custom_data"] = getattr(t, "custom_data", None)
            token_data["field_schema"] = getattr(t, "field_schema", None)
        waiting_tokens.append(token_data)

    # ── Skipped tokens (all of them, or limit 50) ──
    skipped_tokens = []
    if is_admin:
        skipped_tokens_result = await db.execute(
            select(Token)
            .where(
                Token.queue_id == queue_id,
                Token.session_id == queue.token_session_id,
                Token.status == TokenStatus.skipped,
            )
            .order_by(Token.token_number.desc())
            .limit(200)
        )
        skipped_rows = skipped_tokens_result.scalars().all()
    else:
        skipped_rows = []

    for t in skipped_rows:
        token_data = {
            "id": str(t.id),
            "token_number": t.token_number,
            "status": t.status.value,
            "created_at": t.created_at.isoformat() if t.created_at else None,
            "served_at": t.served_at.isoformat() if t.served_at else None,
            "completed_at": t.completed_at.isoformat() if t.completed_at else None,
            "customer_name": t.customer_name,
            "assigned_line": t.assigned_line,
            "called_via_invite": t.called_via_invite,
            "entry_type": getattr(t, "entry_type", "qr"),
            "skipped_at": getattr(t, "skipped_at", None).isoformat() if getattr(t, "skipped_at", None) else None,
            "deleted_at": getattr(t, "deleted_at", None).isoformat() if getattr(t, "deleted_at", None) else None,
            "recalled_at": getattr(t, "recalled_at", None).isoformat() if getattr(t, "recalled_at", None) else None,
            "pax_count": getattr(t, "pax_count", 1),
        }
        if is_admin:
            token_data["customer_age"] = t.customer_age
            token_data["customer_phone"] = t.customer_phone
            token_data["companion_names"] = t.companion_names
            token_data["removed_by"] = getattr(t, "removed_by", None)
            token_data["custom_data"] = getattr(t, "custom_data", None)
        skipped_tokens.append(token_data)

    # ── Deleted tokens (all of them, or limit 50) ──
    deleted_tokens = []
    if is_admin:
        deleted_tokens_result = await db.execute(
            select(Token)
            .where(
                Token.queue_id == queue_id,
                Token.session_id == queue.token_session_id,
                Token.status == TokenStatus.deleted,
            )
            .order_by(Token.token_number.desc())
            .limit(200)
        )
        deleted_rows = deleted_tokens_result.scalars().all()
    else:
        deleted_rows = []

    for t in deleted_rows:
        token_data = {
            "id": str(t.id),
            "token_number": t.token_number,
            "status": t.status.value,
            "created_at": t.created_at.isoformat() if t.created_at else None,
            "served_at": t.served_at.isoformat() if t.served_at else None,
            "completed_at": t.completed_at.isoformat() if t.completed_at else None,
            "customer_name": t.customer_name,
            "called_via_invite": t.called_via_invite,
            "entry_type": getattr(t, "entry_type", "qr"),
            "skipped_at": getattr(t, "skipped_at", None).isoformat() if getattr(t, "skipped_at", None) else None,
            "deleted_at": getattr(t, "deleted_at", None).isoformat() if getattr(t, "deleted_at", None) else None,
            "recalled_at": getattr(t, "recalled_at", None).isoformat() if getattr(t, "recalled_at", None) else None,
            "pax_count": getattr(t, "pax_count", 1),
        }
        if is_admin:
            token_data["customer_age"] = t.customer_age
            token_data["customer_phone"] = t.customer_phone
            token_data["companion_names"] = t.companion_names
            token_data["removed_by"] = getattr(t, "removed_by", None)
            token_data["custom_data"] = getattr(t, "custom_data", None)
        deleted_tokens.append(token_data)

    # ── Enrich appointment information (time, date, reference) ──
    all_token_objs = (
        ([serving_token] if serving_token else [])
        + serving_rows
        + recent_rows
        + waiting_rows
        + skipped_rows
        + deleted_rows
    )
    appt_token_ids = [
        t.id for t in all_token_objs
        if getattr(t, "entry_type", None) == "appointment"
        and not (getattr(t, "custom_data", None) or {}).get("appointment_time")
    ]
    appt_lookup = {}
    if appt_token_ids:
        try:
            from app.models.appointment import Appointment
            appts_res = await db.execute(select(Appointment).where(Appointment.token_id.in_(appt_token_ids)))
            appt_lookup = {a.token_id: a for a in appts_res.scalars().all()}
        except Exception as e:
            logger.warning("Could not lookup appointments for tokens: %s", e)

    def _attach_appt_info(t_obj, t_dict):
        cdata = getattr(t_obj, "custom_data", None) or {}
        a_time = cdata.get("appointment_time")
        a_date = cdata.get("appointment_date")
        a_ref = cdata.get("booking_reference") or cdata.get("appointment_booking_ref")
        if not a_time and appt_lookup and getattr(t_obj, "id", None) in appt_lookup:
            a = appt_lookup[t_obj.id]
            start_str = a.start_time.strftime("%I:%M %p").lstrip("0")
            end_str = a.end_time.strftime("%I:%M %p").lstrip("0")
            a_time = f"{start_str} - {end_str}"
            a_date = str(a.appointment_date)
            a_ref = a.booking_reference
            if t_dict.get("custom_data") is None:
                t_dict["custom_data"] = {}
            t_dict["custom_data"]["appointment_time"] = a_time
            t_dict["custom_data"]["appointment_date"] = a_date
            t_dict["custom_data"]["booking_reference"] = a_ref
        if a_time:
            t_dict["appointment_time"] = a_time
        if a_date:
            t_dict["appointment_date"] = a_date
        if a_ref:
            t_dict["appointment_booking_ref"] = a_ref

    if serving_details and serving_token:
        _attach_appt_info(serving_token, serving_details)
    for idx, t in enumerate(serving_rows):
        if idx < len(all_serving_tokens):
            _attach_appt_info(t, all_serving_tokens[idx])
    for idx, t in enumerate(recent_rows):
        if idx < len(recent_tokens):
            _attach_appt_info(t, recent_tokens[idx])
    for idx, t in enumerate(waiting_rows):
        if idx < len(waiting_tokens):
            _attach_appt_info(t, waiting_tokens[idx])
    for idx, t in enumerate(skipped_rows):
        if idx < len(skipped_tokens):
            _attach_appt_info(t, skipped_tokens[idx])
    for idx, t in enumerate(deleted_rows):
        if idx < len(deleted_tokens):
            _attach_appt_info(t, deleted_tokens[idx])

    is_hospital_branch = (getattr(org, "branch_type", "standard") or "standard") == "hospital"
    hospital_settings_norm = None
    department_name = None
    floor_name = None
    if is_hospital_branch:
        from app.core.constants import (
            format_patient_name_for_display,
            mask_mr_number,
            normalize_hospital_settings,
        )
        from app.models.hospital import HospitalDepartment, HospitalFloor

        hospital_settings_norm = normalize_hospital_settings(getattr(org, "hospital_settings", None))
        if getattr(queue, "department_id", None):
            dept = await db.get(HospitalDepartment, queue.department_id)
            department_name = dept.name if dept else None
        if getattr(queue, "floor_id", None):
            fl = await db.get(HospitalFloor, queue.floor_id)
            floor_name = fl.name if fl else None

        if serving_details:
            serving_details["mr_number_display"] = mask_mr_number(
                serving_details.get("mr_number"),
                show=hospital_settings_norm["show_mr_no_on_display"],
                mask=hospital_settings_norm["mask_mr_no_on_display"],
            )
        for item in all_serving_tokens:
            item["mr_number_display"] = mask_mr_number(
                item.get("mr_number"),
                show=hospital_settings_norm["show_mr_no_on_display"],
                mask=hospital_settings_norm["mask_mr_no_on_display"],
            )

    # Public display sockets must never become a customer-directory API. They
    # receive operational ticket numbers only (except Hospital per-doctor TV
    # displays, which follow branch display privacy settings).
    if not is_admin:
        if serving_details:
            raw_name = serving_details.get("customer_name")
            raw_mr_disp = serving_details.get("mr_number_display")
            serving_details = {
                key: serving_details.get(key)
                for key in ("token_number", "assigned_line", "called_via_invite", "entry_type", "pax_count", "served_at")
            }
            if is_hospital_branch and hospital_settings_norm:
                serving_details["customer_name"] = format_patient_name_for_display(
                    raw_name,
                    show=hospital_settings_norm["show_patient_name_on_display"],
                    mask=hospital_settings_norm["mask_patient_name_on_display"],
                )
                serving_details["mr_number_display"] = raw_mr_disp
        redacted_serving = []
        for item in all_serving_tokens:
            clean_item = {
                key: item.get(key)
                for key in ("token_number", "assigned_line", "called_via_invite", "entry_type", "pax_count", "shared_lines", "completed_lines", "served_at")
            }
            if is_hospital_branch and hospital_settings_norm:
                clean_item["customer_name"] = format_patient_name_for_display(
                    item.get("customer_name"),
                    show=hospital_settings_norm["show_patient_name_on_display"],
                    mask=hospital_settings_norm["mask_patient_name_on_display"],
                )
                clean_item["mr_number_display"] = item.get("mr_number_display")
            redacted_serving.append(clean_item)
        all_serving_tokens = redacted_serving
        recent_tokens = [
            {
                key: item.get(key)
                for key in ("token_number", "status", "assigned_line", "called_via_invite", "served_at")
            }
            for item in recent_tokens
        ]
        redacted_waiting = []
        for item in waiting_tokens:
            if "token_number" not in item:
                continue
            w_item = {"token_number": item["token_number"]}
            if is_hospital_branch and hospital_settings_norm:
                w_item["customer_name"] = format_patient_name_for_display(
                    item.get("customer_name"),
                    show=hospital_settings_norm["show_patient_name_on_display"],
                    mask=hospital_settings_norm["mask_patient_name_on_display"],
                )
            redacted_waiting.append(w_item)
        waiting_tokens = redacted_waiting
        skipped_tokens = []
        deleted_tokens = []

    session_active = bool(session and session.is_active)
    session_paused = bool(session and session.is_paused)
    effective_active = bool(
        queue.is_active and not queue.is_deleted and session_active
    )
    effective_paused = bool(queue.is_paused or session_paused)

    return {
        "type": "queue_snapshot",
        "queue_id": str(queue_id),
        "session_id": str(queue.token_session_id) if queue.token_session_id else None,
        "queue_name": queue.name,
        "prefix": queue.prefix,
        "announcement": queue.announcement,
        "is_active": effective_active,
        "is_paused": effective_paused,
        "queue_is_active": queue.is_active,
        "queue_is_paused": queue.is_paused,
        "session_is_active": session_active,
        "session_is_paused": session_paused,
        "session_date": session_date_str,
        "is_past_session": is_past_session,
        "is_current_session": session_is_current,
        "within_operating_hours": within_hours,
        "service_lines": queue.service_lines,
        "lane_config": getattr(queue, "lane_config", None),
        "queue_type": getattr(queue, "queue_type", "normal") or "normal",
        "max_capacity": getattr(queue, "max_capacity", 0) or 0,
        "zone_duration_mins": getattr(queue, "zone_duration_mins", None),
        "floor_layout": queue.floor_layout,
        "table_config": getattr(queue, "table_config", []) or [],
        "branch_type": getattr(org, "branch_type", "standard") or "standard",
        "room_number": getattr(queue, "room_number", None),
        "doctor_name": getattr(queue, "doctor_name", None),
        "doctor_photo_url": getattr(queue, "doctor_photo_url", None),
        "doctor_status": getattr(queue, "doctor_status", None) or "available",
        "session_token_cap": getattr(queue, "session_token_cap", None),
        "department_id": str(queue.department_id) if getattr(queue, "department_id", None) else None,
        "department_name": department_name,
        "floor_id": str(queue.floor_id) if getattr(queue, "floor_id", None) else None,
        "floor_name": floor_name,
        "hospital_settings": hospital_settings_norm,
        "open_time": queue.open_time,
        "close_time": queue.close_time,
        "current_serving": current_serving,
        "serving_details": serving_details,
        "all_serving_tokens": all_serving_tokens,
        "waiting_count": waiting_count,
        "done_count": done_count,
        "skipped_count": skipped_count,
        "last_called": current_serving,
        "total_issued": issued_count,
        "recent_tokens": recent_tokens,
        "waiting_tokens": waiting_tokens,
        "skipped_tokens": skipped_tokens,
        "deleted_tokens": deleted_tokens,
        "waiting_tokens_truncated": bool(is_admin and waiting_count > len(waiting_tokens)),
        "skipped_tokens_truncated": bool(is_admin and skipped_count > len(skipped_tokens)),
        "deleted_tokens_truncated": bool(is_admin and deleted_count > len(deleted_tokens)),
        "org_logo_url": None,
        "org_brand_color": None,
        "custom_fields": getattr(queue, "custom_fields", None) or [
            {"id": "default_name", "key": "name", "label": "Full Name", "type": "text", "required": True, "order": 0},
            {"id": "default_phone", "key": "phone", "label": "Phone Number", "type": "phone", "required": True, "order": 1},
            {"id": "default_pax", "key": "pax", "label": "Number of Pax", "type": "number", "required": True, "order": 2},
        ],
        "enable_shared_tokens": getattr(org, "enable_shared_tokens", False) or getattr(parent_org, "enable_shared_tokens", False),
    }


async def build_queue_snapshots_dual(
    db: AsyncSession,
    *,
    queue_id: uuid.UUID,
) -> dict:
    """
    Build BOTH public and admin queue state snapshots in a SINGLE database pass.
    Executes database queries ONCE (14 queries instead of 28), then redacts
    sensitive PII in Python memory for the public snapshot.

    Returns:
      {
        "public": <public_snapshot_dict>,
        "admin": <admin_snapshot_dict>
      }
    """
    admin_snapshot = await build_queue_snapshot(db, queue_id=queue_id, is_admin=True)
    if admin_snapshot.get("type") == "error":
        return {"public": admin_snapshot, "admin": admin_snapshot}

    # Redact PII for public broadcast view without deepcopying the full admin snapshot
    # (match build_queue_snapshot's non-admin allowlist; Hospital per-doctor displays
    # follow branch display privacy settings).
    is_hospital_pub = admin_snapshot.get("branch_type") == "hospital"
    h_cfg = admin_snapshot.get("hospital_settings") or {}
    if is_hospital_pub:
        from app.core.constants import format_patient_name_for_display

    public_serving_details = None
    if admin_snapshot.get("serving_details"):
        raw_sd = admin_snapshot["serving_details"]
        public_serving_details = {
            k: raw_sd.get(k)
            for k in ("token_number", "assigned_line", "called_via_invite", "entry_type", "pax_count", "served_at")
            if k in raw_sd
        }
        if is_hospital_pub:
            public_serving_details["customer_name"] = format_patient_name_for_display(
                raw_sd.get("customer_name"),
                show=bool(h_cfg.get("show_patient_name_on_display", True)),
                mask=bool(h_cfg.get("mask_patient_name_on_display", False)),
            )
            public_serving_details["mr_number_display"] = raw_sd.get("mr_number_display")

    public_all_serving_tokens = []
    for item in admin_snapshot.get("all_serving_tokens", []):
        pub_item = {
            k: list(item[k]) if isinstance(item.get(k), list) else item.get(k)
            for k in ("token_number", "assigned_line", "called_via_invite", "entry_type", "pax_count", "shared_lines", "completed_lines", "served_at")
            if k in item
        }
        if is_hospital_pub:
            pub_item["customer_name"] = format_patient_name_for_display(
                item.get("customer_name"),
                show=bool(h_cfg.get("show_patient_name_on_display", True)),
                mask=bool(h_cfg.get("mask_patient_name_on_display", False)),
            )
            pub_item["mr_number_display"] = item.get("mr_number_display")
        public_all_serving_tokens.append(pub_item)

    public_recent_tokens = [
        {
            k: item.get(k)
            for k in ("token_number", "status", "assigned_line", "called_via_invite", "pax_count", "served_at")
            if k in item
        }
        for item in admin_snapshot.get("recent_tokens", [])
    ]

    public_waiting_tokens = []
    for item in admin_snapshot.get("waiting_tokens", []):
        if "token_number" not in item:
            continue
        w_item = {"token_number": item["token_number"]}
        if is_hospital_pub:
            w_item["customer_name"] = format_patient_name_for_display(
                item.get("customer_name"),
                show=bool(h_cfg.get("show_patient_name_on_display", True)),
                mask=bool(h_cfg.get("mask_patient_name_on_display", False)),
            )
        public_waiting_tokens.append(w_item)

    public_snapshot = {
        **admin_snapshot,
        "serving_details": public_serving_details,
        "all_serving_tokens": public_all_serving_tokens,
        "recent_tokens": public_recent_tokens,
        "waiting_tokens": public_waiting_tokens,
        "skipped_tokens": [],
        "deleted_tokens": [],
        "waiting_tokens_truncated": False,
        "skipped_tokens_truncated": False,
        "deleted_tokens_truncated": False,
    }
    if isinstance(admin_snapshot.get("table_config"), list):
        public_snapshot["table_config"] = list(admin_snapshot["table_config"])
    if isinstance(admin_snapshot.get("lane_config"), list):
        public_snapshot["lane_config"] = [dict(x) if isinstance(x, dict) else x for x in admin_snapshot["lane_config"]]
    if isinstance(admin_snapshot.get("custom_fields"), list):
        public_snapshot["custom_fields"] = list(admin_snapshot["custom_fields"])
    elif isinstance(admin_snapshot.get("custom_fields"), dict):
        public_snapshot["custom_fields"] = dict(admin_snapshot["custom_fields"])

    return {
        "public": public_snapshot,
        "admin": admin_snapshot,
    }
