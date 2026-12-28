"""
app/api/v1/endpoints/analytics.py
Analytics and dashboard overview endpoints.
"""
from typing import Optional
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status as http_status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.constants import BRANCH_MEMBER_ROLES
from app.core.deps import get_allowed_queue_ids, get_current_active_user
from app.db.deps import get_db
from app.models.user import User
from app.models.token import TokenStatus
from app.services.analytics_service import get_overview_metrics

router = APIRouter()


def _require_customer_history_view(user: User) -> None:
    if user.role not in (*BRANCH_MEMBER_ROLES, "organization_admin", "super_admin"):
        raise HTTPException(
            status_code=http_status.HTTP_403_FORBIDDEN,
            detail="Authorized branch access is required for customer history.",
        )


def _require_customer_export_access(user: User) -> None:
    if user.role not in ("admin", "branch_admin", "organization_admin", "super_admin"):
        raise HTTPException(
            status_code=http_status.HTTP_403_FORBIDDEN,
            detail="Administrator access is required for customer exports.",
        )

@router.get("/overview", summary="Get Overview Metrics")
async def get_overview(
    session_id: Optional[uuid.UUID] = Query(None, description="Filter by Session ID"),
    queue_id: Optional[uuid.UUID] = Query(None, description="Filter by Queue ID"),
    search: Optional[str] = Query(None, description="Search by name, phone, or token number"),
    status: Optional[TokenStatus] = Query(None, description="Filter by token status"),
    start_date: Optional[str] = Query(None, description="Start date (ISO 8601)"),
    end_date: Optional[str] = Query(None, description="End date (ISO 8601)"),
    recent_limit: int = Query(5, ge=1, le=100, description="Number of recent activities to show"),
    recent_offset: int = Query(0, ge=0, description="Offset for recent activities"),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
) -> dict:
    """Fetch dashboard metrics (total visits, times, charts) filtered by org and optionally session/queue/search/status/date."""
    import logging
    logger = logging.getLogger(__name__)
    if not current_user.org_id:
        return {
            "status_counts": {"total": 0, "served": 0, "cancelled": 0, "waiting": 0, "invited": 0},
            "timings": {"avg_waiting_time": "00:00:00", "max_waiting_time": "00:00:00", "avg_served_time": "00:00:00", "max_served_time": "00:00:00"},
            "charts": {"hourly": [], "monthly": []},
            "daily_timings": [],
            "staff_performance": [],
            "recent_activity": [],
            "total_recent_activity": 0,
            "longest_waiting_queue": None,
            "longest_waiting_session": None,
        }
    allowed = await get_allowed_queue_ids(db, current_user)
    if queue_id is not None and allowed is not None and queue_id not in allowed:
        raise HTTPException(
            status_code=http_status.HTTP_403_FORBIDDEN,
            detail="You are not assigned to this queue.",
        )
    try:
        return await get_overview_metrics(
            db,
            org_id=current_user.org_id,
            session_id=session_id,
            queue_id=queue_id,
            allowed_queue_ids=allowed,
            search=search,
            status=status.value if status else None,
            start_date=start_date,
            end_date=end_date,
            recent_limit=recent_limit,
            recent_offset=recent_offset,
        )
    except ValueError as exc:
        raise HTTPException(status_code=http_status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc
    except Exception as exc:
        logger.error("get_overview failed: %s", exc, exc_info=True)
        raise HTTPException(
            status_code=http_status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Analytics are temporarily unavailable. Please try again.",
        ) from exc

@router.get("/history", summary="Get Detailed History")
async def get_history(
    session_id: Optional[uuid.UUID] = Query(None, description="Filter by Session ID"),
    queue_id: Optional[uuid.UUID] = Query(None, description="Filter by Queue ID"),
    search: Optional[str] = Query(None, description="Search by name, phone, or token number"),
    status: Optional[TokenStatus] = Query(None, description="Filter by token status"),
    start_date: Optional[str] = Query(None, description="Start date (YYYY-MM-DD)"),
    end_date: Optional[str] = Query(None, description="End date (YYYY-MM-DD)"),
    limit: int = Query(50, ge=1, le=1000),
    offset: int = Query(0, ge=0),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
) -> dict:
    """Fetch detailed token history with pagination and filters."""
    import logging
    logger = logging.getLogger(__name__)
    _require_customer_history_view(current_user)
    if not current_user.org_id:
        return {"items": [], "total": 0, "limit": limit, "offset": offset}
    allowed = await get_allowed_queue_ids(db, current_user)
    if queue_id is not None and allowed is not None and queue_id not in allowed:
        raise HTTPException(
            status_code=http_status.HTTP_403_FORBIDDEN,
            detail="You are not assigned to this queue.",
        )
    from app.services.analytics_service import get_history_details
    try:
        return await get_history_details(
            db,
            org_id=current_user.org_id,
            session_id=session_id,
            queue_id=queue_id,
            allowed_queue_ids=allowed,
            search=search,
            status=status.value if status else None,
            start_date=start_date,
            end_date=end_date,
            limit=limit,
            offset=offset,
        )
    except ValueError as exc:
        raise HTTPException(status_code=http_status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc
    except Exception as exc:
        logger.error("get_history failed: %s", exc, exc_info=True)
        raise HTTPException(
            status_code=http_status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Customer history is temporarily unavailable. Please try again.",
        ) from exc

@router.get("/export", summary="Export CSV Report")
async def export_analytics_csv(
    queue_id: Optional[uuid.UUID] = Query(None, description="Filter by Queue ID"),
    session_id: Optional[uuid.UUID] = Query(None, description="Filter by Session ID"),
    search: Optional[str] = Query(None, description="Search term"),
    status: Optional[TokenStatus] = Query(None, description="Filter by token status"),
    start_date: Optional[str] = Query(None, description="Start date (ISO 8601)"),
    end_date: Optional[str] = Query(None, description="End date (ISO 8601)"),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """Download a CSV report of all queue interactions within a date range."""
    from fastapi.responses import Response
    from app.services.analytics_service import get_analytics_csv_data
    
    _require_customer_export_access(current_user)
    if not current_user.org_id:
        raise HTTPException(status_code=http_status.HTTP_403_FORBIDDEN, detail="Branch context is required.")
    allowed = await get_allowed_queue_ids(db, current_user)
    if queue_id is not None and allowed is not None and queue_id not in allowed:
        raise HTTPException(
            status_code=http_status.HTTP_403_FORBIDDEN,
            detail="You are not assigned to this queue.",
        )
    try:
        csv_data = await get_analytics_csv_data(
            db,
            org_id=current_user.org_id,
            queue_id=queue_id,
            allowed_queue_ids=allowed,
            session_id=session_id,
            search=search,
            status=status.value if status else None,
            start_date=start_date,
            end_date=end_date,
        )
    except ValueError as exc:
        raise HTTPException(status_code=http_status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc
    
    filename = f"queue_interactions_{start_date or 'all'}_to_{end_date or 'all'}.csv"
    
    return Response(
        content=csv_data,
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'}
    )
