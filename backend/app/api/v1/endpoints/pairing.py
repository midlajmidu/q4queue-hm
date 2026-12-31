import json
import logging
import secrets
import string
import uuid
from typing import Dict, Any

from fastapi import APIRouter, HTTPException, Depends
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select

from app.redis.client import get_redis
from app.core.deps import get_current_active_user
from app.db.deps import get_db
from app.models.user import User
from app.models.queue import Queue
from app.middleware.rate_limiter import api_rate_limit, join_rate_limit

logger = logging.getLogger(__name__)
router = APIRouter()


class ConnectPairingRequest(BaseModel):
    pair_code: str
    queue_id: uuid.UUID | None = None
    line_number: int | None = None
    display_type: str = "queue"  # "queue" | "hospital_overall" | "hospital_department" | "hospital_floor" | "general_overall" | "counter_overall"
    branch_slug: str | None = None
    department_id: uuid.UUID | None = None
    floor_id: uuid.UUID | None = None


@router.post(
    "/generate",
    response_model=Dict[str, Any],
    dependencies=[Depends(join_rate_limit)],
)
async def generate_pairing_code() -> Dict[str, Any]:
    """
    Generate a new 6-character pairing code for the TV display.
    Stored in Redis with a 300 second (5 min) TTL.
    """
    redis = get_redis()

    for _ in range(10):
        code = "".join(secrets.choice(string.ascii_uppercase) for _ in range(6))
        redis_key = f"pairing:{code}"
        payload = json.dumps({"status": "waiting"})
        if await redis.set(redis_key, payload, ex=300, nx=True):
            logger.info("Generated one-time display pairing code")
            return {"code": code}

    raise HTTPException(status_code=500, detail="Could not generate unique pairing code")


@router.post(
    "/connect",
    response_model=Dict[str, Any],
    dependencies=[Depends(api_rate_limit)],
)
async def connect_pairing_code(
    req: ConnectPairingRequest,
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    """
    Called by the Dashboard to connect a pairing code to a queue, overall, department, or floor display board.
    """
    from app.core.deps import ensure_staff_can_access_counter_line, ensure_staff_can_access_queue, get_allowed_queue_ids
    from app.models.organization import Organization
    from app.models.hospital import HospitalDepartment, HospitalFloor

    if not current_user.org_id:
        raise HTTPException(status_code=400, detail="Branch context is required to pair a display.")

    display_type = (req.display_type or "queue").strip().lower()
    if display_type not in (
        "queue",
        "hospital_overall",
        "hospital_department",
        "hospital_floor",
        "general_overall",
        "counter_overall",
    ):
        raise HTTPException(status_code=400, detail="Invalid display_type.")

    redirect_payload: Dict[str, Any]
    if display_type in ("general_overall", "counter_overall"):
        org = await db.get(Organization, current_user.org_id)
        expected_bt = "general" if display_type == "general_overall" else "counter_system"
        if not org or org.branch_type != expected_bt:
            label = "General" if expected_bt == "general" else "Counter System"
            raise HTTPException(status_code=400, detail=f"This display pairing requires a {label} branch.")
        redirect_payload = {
            "action": "redirect",
            "display_type": display_type,
            "branch_slug": org.slug,
        }
    elif display_type in ("hospital_overall", "hospital_department", "hospital_floor"):
        org = await db.get(Organization, current_user.org_id)
        if not org or org.branch_type != "hospital":
            raise HTTPException(status_code=400, detail="Hospital display pairing requires a Hospital branch.")

        # Always derive branch_slug from the authenticated user's branch (never trust client input).
        server_slug = org.slug
        allowed = await get_allowed_queue_ids(db, current_user)

        if display_type == "hospital_department":
            if not req.department_id:
                raise HTTPException(status_code=400, detail="department_id is required for department display pairing.")
            dept = await db.scalar(
                select(HospitalDepartment).where(
                    HospitalDepartment.id == req.department_id,
                    HospitalDepartment.org_id == org.id,
                    HospitalDepartment.is_active == True,
                )
            )
            if not dept:
                raise HTTPException(status_code=404, detail="Department not found.")
            if allowed is not None:
                if not allowed:
                    raise HTTPException(status_code=403, detail="You are not assigned to this department's display.")
                has_access = await db.scalar(
                    select(Queue.id).where(
                        Queue.org_id == org.id,
                        Queue.id.in_(list(allowed)),
                        Queue.department_id == dept.id,
                        Queue.is_deleted == False,
                    ).limit(1)
                )
                if not has_access:
                    raise HTTPException(status_code=403, detail="You are not assigned to this department's display.")
            redirect_payload = {
                "action": "redirect",
                "display_type": "hospital_department",
                "branch_slug": server_slug,
                "department_id": str(dept.id),
            }
        elif display_type == "hospital_floor":
            if not req.floor_id:
                raise HTTPException(status_code=400, detail="floor_id is required for floor display pairing.")
            fl = await db.scalar(
                select(HospitalFloor).where(
                    HospitalFloor.id == req.floor_id,
                    HospitalFloor.org_id == org.id,
                    HospitalFloor.is_active == True,
                )
            )
            if not fl:
                raise HTTPException(status_code=404, detail="Floor not found.")
            if allowed is not None:
                if not allowed:
                    raise HTTPException(status_code=403, detail="You are not assigned to this floor's display.")
                has_access = await db.scalar(
                    select(Queue.id).where(
                        Queue.org_id == org.id,
                        Queue.id.in_(list(allowed)),
                        Queue.floor_id == fl.id,
                        Queue.is_deleted == False,
                    ).limit(1)
                )
                if not has_access:
                    raise HTTPException(status_code=403, detail="You are not assigned to this floor's display.")
            redirect_payload = {
                "action": "redirect",
                "display_type": "hospital_floor",
                "branch_slug": server_slug,
                "floor_id": str(fl.id),
            }
        else:
            redirect_payload = {
                "action": "redirect",
                "display_type": "hospital_overall",
                "branch_slug": server_slug,
            }
    else:
        if not req.queue_id:
            raise HTTPException(status_code=400, detail="queue_id is required for queue display pairing.")
        queue = await db.scalar(
            select(Queue).where(
                Queue.id == req.queue_id,
                Queue.org_id == current_user.org_id,
                Queue.is_deleted == False,
            )
        )
        if not queue:
            raise HTTPException(status_code=404, detail="Queue not found")
        await ensure_staff_can_access_queue(db, current_user, queue.id)
        redirect_payload = {
            "action": "redirect",
            "display_type": "queue",
            "queue_id": str(req.queue_id),
        }
        if req.line_number is not None:
            max_lines = int(queue.service_lines or 0)
            if req.line_number < 1 or req.line_number > max_lines:
                raise HTTPException(status_code=400, detail=f"line_number must be between 1 and {max_lines}.")
            await ensure_staff_can_access_counter_line(db, current_user, queue.id, req.line_number)
            redirect_payload["line_number"] = int(req.line_number)

    redis = get_redis()
    code = req.pair_code.strip().upper()
    if len(code) != 6 or any(ch not in string.ascii_uppercase for ch in code):
        raise HTTPException(status_code=400, detail="Invalid pairing code")
    redis_key = f"pairing:{code}"

    claimed = await redis.getdel(redis_key)
    if not claimed:
        raise HTTPException(status_code=400, detail="Invalid, expired, or already used pairing code")

    pubsub_channel = f"pairing_channel:{code}"
    await redis.publish(pubsub_channel, json.dumps(redirect_payload))
    logger.info("Pairing code connected successfully | type=%s user_id=%s", display_type, current_user.id)

    return {"status": "success", "message": "Display connected successfully"}
