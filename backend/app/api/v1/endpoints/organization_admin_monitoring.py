import uuid
import logging
from typing import List, Optional
from datetime import datetime, date, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, text, or_

from app.db.deps import get_db
from app.core.deps import require_organization_admin, get_current_super_admin
from app.models.user import User
from app.models.organization import Organization
from app.models.session import Session
from app.models.queue import Queue
from app.models.token import Token, TokenStatus
from app.audit.models import AuditLog
from app.models.message import Message

from app.schemas.organization_admin_monitoring import (
    DashboardMetricsResponse, GlobalKPIs, DynamicInsights, ExecutiveInsights,
    WhatsAppOverview, BranchHealthOverview, DashboardAlert, BranchPerformanceRow,
    BranchOverviewItem, AnalyticsResponse, SessionMonitorItem, QueueMonitorItem, StaffMonitorItem,
    WhatsAppMonitorItem, AuditMonitorItem
)

logger = logging.getLogger(__name__)
router = APIRouter()

# ── Helpers ───────────────────────────────────────────────────────────────────
async def get_org_ids(db: AsyncSession, parent_org_id: uuid.UUID, branch_id: Optional[uuid.UUID] = None) -> List[uuid.UUID]:
    query = select(Organization.id).where(Organization.parent_organization_id == parent_org_id)
    if branch_id:
        query = query.where(Organization.id == branch_id)
    res = await db.execute(query)
    return list(res.scalars().all())

def _calc_trend(current: int, previous: int) -> tuple[float, str]:
    if previous == 0:
        return (100.0, "up") if current > 0 else (0.0, "neutral")
    change = ((current - previous) / previous) * 100
    if change > 0:
        return round(change, 1), "up"
    elif change < 0:
        return round(abs(change), 1), "down"
    return 0.0, "neutral"

def _fmt_minutes(sec: float | None) -> str:
    if not sec or sec <= 0:
        return "0m"
    m = int(sec / 60)
    s = int(sec % 60)
    return f"{m}m {s}s" if s else f"{m}m"

# ── Endpoints ─────────────────────────────────────────────────────────────────

@router.get("/dashboard", response_model=DashboardMetricsResponse)
async def get_dashboard_metrics(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_organization_admin()),
    branch_id: Optional[uuid.UUID] = Query(None),
):
    from app.models.parent_organization import ParentOrganization
    parent_org_res = await db.execute(select(ParentOrganization).where(ParentOrganization.id == current_user.parent_organization_id))
    parent_org = parent_org_res.scalar_one_or_none()
    org_name = parent_org.name if parent_org else "Organization"

    # Global context (All branches)
    global_org_ids = await get_org_ids(db, current_user.parent_organization_id, None)
    
    # Filtered context
    filtered_org_ids = await get_org_ids(db, current_user.parent_organization_id, branch_id)

    if not global_org_ids:
        return DashboardMetricsResponse(
            organization_name=org_name,
            global_kpis=GlobalKPIs(total_branches=0, active_branches=0, inactive_branches=0, total_staff=0, total_branch_admins=0, total_customers_waiting=0, total_customers_served_today=0, org_health_score=0),
            dynamic_insights=DynamicInsights(active_sessions=0, active_queues=0, customers_being_served=0, total_visitors_today=0, total_served_today=0, average_wait_time="0m", average_service_time="0m", whatsapp_success_rate=0.0),
            executive_insights=ExecutiveInsights(),
            whatsapp_overview=WhatsAppOverview(messages_sent_today=0, delivered=0, failed=0, pending=0, success_rate=0.0),
            branch_health=BranchHealthOverview(healthy_branches=0, warning_branches=0, critical_branches=0),
            alerts=[],
            branch_performance=[],
            max_branches=parent_org.max_branches if parent_org else None
        )

    from zoneinfo import ZoneInfo
    tz_string = parent_org.timezone if parent_org and hasattr(parent_org, 'timezone') else "UTC"
    try:
        tz = ZoneInfo(tz_string)
    except Exception:
        tz_string = "UTC"
        tz = ZoneInfo("UTC")

    now_local = datetime.now(tz)
    today = now_local.date()

    # --- GLOBAL KPIs (Unaffected by branch_id) ---
    global_branches_res = await db.execute(select(Organization).where(Organization.id.in_(global_org_ids)))
    global_branches = global_branches_res.scalars().all()
    
    global_staff_res = await db.execute(
        select(User).where(
            User.org_id.in_(global_org_ids),
            User.is_deleted == False,
            User.is_active == True,
        )
    )
    global_staff = global_staff_res.scalars().all()
    two_mins_ago = datetime.now(timezone.utc) - timedelta(minutes=2)

    def _is_online(u: User) -> bool:
        dt = u.last_active_at
        if not dt:
            return False
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt >= two_mins_ago
    
    global_tokens_res = await db.execute(
        select(Token.status, func.count(Token.id))
        .where(Token.org_id.in_(global_org_ids), func.date(func.timezone(tz_string, Token.created_at)) == today)
        .group_by(Token.status)
    )
    global_tokens = dict(global_tokens_res.all())

    # Live currently waiting across all branches (includes overnight / carried-over waiting tokens)
    live_waiting_total = await db.scalar(
        select(func.count(Token.id)).where(
            Token.org_id.in_(global_org_ids),
            Token.status == TokenStatus.waiting,
        )
    ) or 0

    global_tokens_yesterday_res = await db.execute(
        select(Token.status, func.count(Token.id))
        .where(Token.org_id.in_(global_org_ids), func.date(func.timezone(tz_string, Token.created_at)) == today - timedelta(days=1))
        .group_by(Token.status)
    )
    global_tokens_yesterday = dict(global_tokens_yesterday_res.all())

    waiting_yesterday = global_tokens_yesterday.get(TokenStatus.waiting, 0)
    waiting_trend_val, waiting_trend_dir = _calc_trend(live_waiting_total, waiting_yesterday)

    served_today = global_tokens.get(TokenStatus.done, 0)
    served_yesterday = global_tokens_yesterday.get(TokenStatus.done, 0)
    served_trend_val, served_trend_dir = _calc_trend(served_today, served_yesterday)

    total_branches = len(global_branches)
    active_branches = sum(1 for b in global_branches if b.is_active)
    from app.core.constants import BRANCH_ADMIN_ROLES, BRANCH_STAFF_ROLES
    global_kpis = GlobalKPIs(
        total_branches=total_branches,
        active_branches=active_branches,
        inactive_branches=total_branches - active_branches,
        total_staff=sum(1 for s in global_staff if s.role in BRANCH_STAFF_ROLES),
        active_staff=sum(1 for s in global_staff if s.role in BRANCH_STAFF_ROLES and _is_online(s)),
        total_branch_admins=sum(1 for s in global_staff if s.role in BRANCH_ADMIN_ROLES),
        total_customers_waiting=live_waiting_total,
        total_customers_served_today=served_today,
        org_health_score=100 if active_branches > 0 else 0,
        waiting_trend_value=waiting_trend_val,
        waiting_trend_direction=waiting_trend_dir,
        served_trend_value=served_trend_val,
        served_trend_direction=served_trend_dir
    )

    # --- DYNAMIC INSIGHTS (Filtered) ---
    filtered_sessions_res = await db.execute(
        select(func.count(Session.id)).where(Session.org_id.in_(filtered_org_ids), Session.session_date == today)
    )
    filtered_queues_res = await db.execute(
        select(func.count(Queue.id)).where(Queue.org_id.in_(filtered_org_ids), Queue.is_active == True)
    )
    filtered_tokens_res = await db.execute(
        select(Token.status, func.count(Token.id))
        .where(Token.org_id.in_(filtered_org_ids), func.date(func.timezone(tz_string, Token.created_at)) == today)
        .group_by(Token.status)
    )
    filtered_tokens = dict(filtered_tokens_res.all())

    # Real avg wait & service times for filtered orgs (today only)
    time_metrics_res = await db.execute(
        select(
            func.avg(func.extract('epoch', Token.served_at - Token.created_at)).label('avg_wait_sec'),
            func.avg(func.extract('epoch', Token.completed_at - Token.served_at)).label('avg_serve_sec'),
        ).where(
            Token.org_id.in_(filtered_org_ids),
            func.date(func.timezone(tz_string, Token.created_at)) == today,
            Token.status == TokenStatus.done,
            Token.served_at.isnot(None),
        )
    )
    tm = time_metrics_res.first()

    now_utc = datetime.now(timezone.utc)
    one_hour_ago = now_utc - timedelta(hours=1)
    two_hours_ago = now_utc - timedelta(hours=2)

    sess_last_hour_res = await db.execute(
        select(func.count(Session.id)).where(
            Session.org_id.in_(filtered_org_ids), 
            Session.created_at >= one_hour_ago
        )
    )
    sess_prev_hour_res = await db.execute(
        select(func.count(Session.id)).where(
            Session.org_id.in_(filtered_org_ids), 
            Session.created_at >= two_hours_ago,
            Session.created_at < one_hour_ago
        )
    )
    sess_trend_val, sess_trend_dir = _calc_trend(sess_last_hour_res.scalar() or 0, sess_prev_hour_res.scalar() or 0)

    served_last_hour_res = await db.execute(
        select(func.count(Token.id)).where(
            Token.org_id.in_(filtered_org_ids),
            Token.served_at >= one_hour_ago
        )
    )
    served_prev_hour_res = await db.execute(
        select(func.count(Token.id)).where(
            Token.org_id.in_(filtered_org_ids),
            Token.served_at >= two_hours_ago,
            Token.served_at < one_hour_ago
        )
    )
    serve_trend_val, serve_trend_dir = _calc_trend(served_last_hour_res.scalar() or 0, served_prev_hour_res.scalar() or 0)

    from app.whatsapp.models import WhatsAppMessage
    messages_res = await db.execute(
        select(WhatsAppMessage.status, func.count(WhatsAppMessage.id))
        .where(WhatsAppMessage.organization_id.in_(filtered_org_ids), func.date(func.timezone(tz_string, WhatsAppMessage.created_at)) == today)
        .group_by(WhatsAppMessage.status)
    )
    msg_counts = dict(messages_res.all())
    total_msgs = sum(msg_counts.values())
    delivered_msgs = msg_counts.get("delivered", 0) + msg_counts.get("read", 0)
    
    whatsapp_success_rate = (delivered_msgs / total_msgs * 100) if total_msgs > 0 else 0.0

    whatsapp_overview = WhatsAppOverview(
        messages_sent_today=total_msgs,
        delivered=delivered_msgs,
        failed=msg_counts.get("failed", 0),
        pending=msg_counts.get("pending", 0) + msg_counts.get("queued", 0),
        success_rate=whatsapp_success_rate
    )

    dynamic_insights = DynamicInsights(
        active_sessions=filtered_sessions_res.scalar() or 0,
        active_queues=filtered_queues_res.scalar() or 0,
        customers_being_served=filtered_tokens.get(TokenStatus.serving, 0),
        total_visitors_today=sum(filtered_tokens.values()),
        total_served_today=filtered_tokens.get(TokenStatus.done, 0),
        average_wait_time=_fmt_minutes(tm.avg_wait_sec if tm else None),
        average_service_time=_fmt_minutes(tm.avg_serve_sec if tm else None),
        whatsapp_success_rate=whatsapp_success_rate,
        sessions_trend_value=sess_trend_val,
        sessions_trend_direction=sess_trend_dir,
        serving_trend_value=serve_trend_val,
        serving_trend_direction=serve_trend_dir
    )

    # --- BRANCH PERFORMANCE ---
    branch_performance = []
    
    for org_id in filtered_org_ids:
        branch_obj = next((b for b in global_branches if b.id == org_id), None)
        if not branch_obj:
            continue
            
        b_tokens_res = await db.execute(
            select(Token.status, func.count(Token.id))
            .where(Token.org_id == org_id, func.date(func.timezone(tz_string, Token.created_at)) == today)
            .group_by(Token.status)
        )
        b_t = dict(b_tokens_res.all())
        
        # Real active sessions today for this branch
        from app.core.tz_helpers import get_org_timezone as _get_b_tz, local_today as _b_today
        b_tz_str = await _get_b_tz(db, org_id)
        b_today = _b_today(b_tz_str)
        b_sessions = await db.scalar(
            select(func.count(Session.id)).where(
                Session.org_id == org_id,
                Session.session_date == b_today,
                Session.is_active == True,
            )
        ) or 0
        b_queues = await db.execute(select(func.count(Queue.id)).where(Queue.org_id == org_id, Queue.is_active == True, Queue.is_deleted == False))

        # Real avg wait time for this branch today
        b_wait_res = await db.execute(
            select(
                func.avg(func.extract('epoch', Token.served_at - Token.created_at)).label('avg_wait_sec'),
            ).where(
                Token.org_id == org_id,
                func.date(func.timezone(b_tz_str, Token.created_at)) == b_today,
                Token.status == TokenStatus.done,
                Token.served_at.isnot(None),
            )
        )
        b_wait = b_wait_res.scalar_one_or_none()
        
        branch_performance.append(BranchPerformanceRow(
            id=branch_obj.id,
            name=branch_obj.name,
            slug=branch_obj.slug,
            branch_type=getattr(branch_obj, "branch_type", "standard") or "standard",
            waiting_customers=b_t.get(TokenStatus.waiting, 0),
            serving_customers=b_t.get(TokenStatus.serving, 0),
            customers_served_today=b_t.get(TokenStatus.done, 0),
            avg_wait_time=_fmt_minutes(b_wait),
            active_sessions=b_sessions,
            active_queues=b_queues.scalar() or 0,
            status="Active" if branch_obj.is_active else "Inactive"
        ))

    # --- EXECUTIVE INSIGHTS ---
    executive_insights = ExecutiveInsights()
    if branch_performance:
        top_branch = max(branch_performance, key=lambda x: x.customers_served_today, default=None)
        busiest_branch = max(branch_performance, key=lambda x: x.waiting_customers, default=None)
        if top_branch and top_branch.customers_served_today > 0:
            executive_insights.top_performing_branch = top_branch.name
            executive_insights.top_performing_branch_id = top_branch.id
            executive_insights.most_customers_served = str(top_branch.customers_served_today)
        if busiest_branch and busiest_branch.waiting_customers > 0:
            executive_insights.busiest_branch = busiest_branch.name
            executive_insights.busiest_branch_id = busiest_branch.id

    # --- ALERTS & HEALTH ---
    alerts = []
    healthy = active_branches
    
    return DashboardMetricsResponse(
        organization_name=org_name,
        global_kpis=global_kpis,
        dynamic_insights=dynamic_insights,
        executive_insights=executive_insights,
        whatsapp_overview=whatsapp_overview,
        branch_health=BranchHealthOverview(healthy_branches=healthy, warning_branches=0, critical_branches=0),
        alerts=alerts,
        branch_performance=branch_performance,
        max_branches=parent_org.max_branches if parent_org else None
    )

@router.get("/branches", response_model=List[BranchOverviewItem])
async def list_branches_overview(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_organization_admin()),
    branch_id: Optional[uuid.UUID] = Query(None),
):
    org_ids = await get_org_ids(db, current_user.parent_organization_id, branch_id)
    if not org_ids:
        return []

    branches_res = await db.execute(select(Organization).where(Organization.id.in_(org_ids)))
    branches = branches_res.scalars().all()
    
    result = []
    for b in branches:
        from app.core.tz_helpers import get_org_timezone, local_today, tz_date_clause
        b_tz = await get_org_timezone(db, b.id)
        today = local_today(b_tz)
        s_res = await db.execute(select(func.count(Session.id)).where(Session.org_id == b.id, Session.session_date == today))
        active_s = s_res.scalar() or 0
        q_res = await db.execute(select(func.count(Queue.id)).where(Queue.org_id == b.id, Queue.is_active == True, Queue.is_deleted == False))
        active_q = q_res.scalar() or 0

        b_tokens_res = await db.execute(
            select(Token.status, func.count(Token.id))
            .where(Token.org_id == b.id, tz_date_clause(Token.created_at, b_tz) == today)
            .group_by(Token.status)
        )
        b_t = dict(b_tokens_res.all())
        serving_customers = b_t.get(TokenStatus.serving, 0)
        waiting_customers = b_t.get(TokenStatus.waiting, 0)
        served_customers = b_t.get(TokenStatus.done, 0)

        # Health
        alerts = []
        if not b.is_active:
            health = "Offline"
            alerts.append("Branch Inactive")
        elif active_s == 0:
            health = "Warning"
            alerts.append("No Active Sessions")
        elif active_q == 0:
            health = "Warning"
            alerts.append("No Active Queues")
        else:
            health = "Healthy"

        result.append(BranchOverviewItem(
            id=b.id,
            name=b.name,
            slug=b.slug,
            branch_type=getattr(b, "branch_type", "standard") or "standard",
            status="Active" if b.is_active else "Inactive",
            queues=active_q,
            sessions=active_s,
            serving=serving_customers,
            waiting=waiting_customers,
            served_today=served_customers,
            avg_wait_time="0m",
            health=health,
            last_activity=b.created_at, # Placeholder
            total_staff=0, # Placeholder
            online_staff=0, # Placeholder
            whatsapp_success_rate=100.0, # Placeholder
            whatsapp_failed_today=0, # Placeholder
            address=b.address,
            phone_number=b.phone_number,
            alerts=alerts
        ))
    return result

@router.get("/branch/{org_id}/summary")
async def get_branch_summary(
    org_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_organization_admin()),
):
    return {} # Implementation pending


@router.get("/analytics/traffic", summary="Hourly Traffic & Wait Time for Chart")
async def get_traffic_trend(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_organization_admin()),
    branch_id: Optional[uuid.UUID] = Query(None),
):
    """
    Returns hourly traffic volume and average wait time for today.
    Used exclusively by the TrafficChart on the org-admin dashboard.
    """
    from zoneinfo import ZoneInfo
    from sqlalchemy import case as sa_case
    from app.models.parent_organization import ParentOrganization

    org_ids = await get_org_ids(db, current_user.parent_organization_id, branch_id)
    if not org_ids:
        return {"peak_traffic": [], "peak_hour": None}

    # Fetch dynamic timezone
    parent_org_res = await db.execute(select(ParentOrganization.timezone).where(ParentOrganization.id == current_user.parent_organization_id))
    tz_string = parent_org_res.scalar_one_or_none() or "UTC"
    
    try:
        tz = ZoneInfo(tz_string)
    except Exception:
        tz_string = "UTC"
        tz = ZoneInfo("UTC")

    now_local = datetime.now(tz)
    today_local = now_local.date()
    current_hr = now_local.hour

    # Filter: tokens created today (local time)
    peak_q = select(
        func.extract('hour', func.timezone(tz_string, Token.created_at)).label('hr'),
        func.count(Token.id).label("arrived"),
        func.sum(sa_case((Token.status == TokenStatus.done, 1), else_=0)).label("served"),
        func.avg(
            sa_case((Token.served_at.isnot(None), func.extract('epoch', Token.served_at - Token.created_at)), else_=None)
        ).label('avg_wait_sec'),
    ).where(
        Token.org_id.in_(org_ids),
        func.date(func.timezone(tz_string, Token.created_at)) == today_local,
    ).group_by('hr').order_by('hr')

    rows = (await db.execute(peak_q)).all()

    # Create a dictionary of existing data
    data_by_hr = {int(r.hr): r for r in rows}
    
    # Generate contiguous timeline (from 8 AM or earliest token, up to current hour)
    min_hr_in_data = min(data_by_hr.keys()) if data_by_hr else 8
    start_hr = min(8, min_hr_in_data)
    end_hr = max(current_hr, max(data_by_hr.keys()) if data_by_hr else current_hr)

    result = []
    max_arrived = 0
    peak_hr = None

    for hr in range(start_hr, end_hr + 1):
        ampm = "AM" if hr < 12 else "PM"
        disp = hr if hr <= 12 else hr - 12
        if disp == 0:
            disp = 12
            
        if hr in data_by_hr:
            r = data_by_hr[hr]
            arrived = r.arrived or 0
            served = int(r.served or 0)
            avg_wait_min = round(float(r.avg_wait_sec) / 60, 1) if r.avg_wait_sec else 0
            
            if arrived > max_arrived:
                max_arrived = arrived
                peak_hr = hr
        else:
            arrived = 0
            served = 0
            avg_wait_min = 0

        result.append({
            "hr_raw": hr,
            "time_block": f"{disp}:00 {ampm}",
            "customers_arrived": arrived,
            "customers_served": served,
            "avg_wait_minutes": avg_wait_min,
            "is_peak": False,
        })

    # Mark the peak hour
    if peak_hr is not None:
        for res in result:
            if res["hr_raw"] == peak_hr:
                res["is_peak"] = True
    
    # Remove temporary key
    for res in result:
        res.pop("hr_raw", None)

    # Format peak hour label
    peak_label = None
    if peak_hr is not None:
        hr = int(peak_hr)
        ampm = "AM" if hr < 12 else "PM"
        disp = hr if hr <= 12 else hr - 12
        if disp == 0:
            disp = 12
        next_hr = (hr + 1) % 24
        next_ampm = "AM" if next_hr < 12 else "PM"
        next_disp = next_hr if next_hr <= 12 else next_hr - 12
        if next_disp == 0:
            next_disp = 12
        peak_label = f"{disp}:00 {ampm} – {next_disp}:00 {next_ampm}"

    return {"peak_traffic": result, "peak_hour": peak_label}


@router.get("/analytics", response_model=AnalyticsResponse)
async def get_analytics(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_organization_admin()),
    branch_id: Optional[uuid.UUID] = Query(None),
    start_date: Optional[str] = Query(None),
    end_date: Optional[str] = Query(None),
):
    from app.services.analytics_service import get_cross_branch_analytics
    
    analytics_data = await get_cross_branch_analytics(
        db=db,
        parent_org_id=current_user.parent_organization_id,
        branch_id=branch_id,
        start_date=start_date,
        end_date=end_date
    )
    
    if not analytics_data:
        # Return empty safe defaults
        from app.schemas.organization_admin_monitoring import (
            CustomerMetrics, TimeMetrics, OperationsMetrics
        )
        return AnalyticsResponse(
            customer_metrics=CustomerMetrics(total_customers=0, customers_served=0, customers_waiting=0, customers_abandoned=0, completion_rate="0%", abandonment_rate="0%"),
            time_metrics=TimeMetrics(avg_wait_time="00:00:00", avg_service_time="00:00:00", peak_hour="-"),
            operations_metrics=OperationsMetrics(active_branches=0, active_sessions=0, active_queues=0, operated_queues=0, online_staff=0),
            volume_trend=[], branch_ranking=[], queue_analytics=[], peak_traffic=[], staff_performance=[], pax_analytics=[], pax_summary=None, 
            insights=["💡 AI is currently collecting data. Strategic insights will be generated automatically as queue activity begins."]
        )
        
    return AnalyticsResponse(**analytics_data)

@router.get("/analytics/export")
async def export_analytics(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_organization_admin()),
    branch_id: Optional[uuid.UUID] = Query(None),
    start_date: Optional[str] = Query(None),
    end_date: Optional[str] = Query(None),
):
    from fastapi.responses import StreamingResponse
    from app.services.analytics_service import get_cross_branch_csv_data
    
    from app.audit.models import AuditLog
    
    org_ids = await get_org_ids(db, current_user.parent_organization_id, branch_id)
    if not org_ids:
        raise HTTPException(status_code=404, detail="No branches found")
        
    # Log the export action
    audit = AuditLog(
        event_type="EXPORT_ANALYTICS",
        user_id=current_user.id,
        parent_organization_id=current_user.parent_organization_id,
        details={
            "branch_id": str(branch_id) if branch_id else None,
            "start_date": start_date,
            "end_date": end_date,
            "org_ids": [str(oid) for oid in org_ids]
        }
    )
    db.add(audit)
    await db.commit()
        
    csv_generator = get_cross_branch_csv_data(
        db=db,
        org_ids=org_ids,
        start_date=start_date,
        end_date=end_date
    )
    
    response = StreamingResponse(
        csv_generator,
        media_type="text/csv"
    )
    response.headers["Content-Disposition"] = "attachment; filename=cross_branch_analytics.csv"
    return response

@router.get("/monitoring/sessions", response_model=List[SessionMonitorItem])
async def monitor_sessions(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_organization_admin()),
    branch_id: Optional[uuid.UUID] = Query(None),
):
    org_ids = await get_org_ids(db, current_user.parent_organization_id, branch_id)
    if not org_ids:
        return []
    
    today = datetime.now(timezone.utc).date()
    
    query = (
        select(Session, Organization)
        .join(Organization, Session.org_id == Organization.id)
        .where(
            Session.org_id.in_(org_ids),
            Session.session_date == today
        )
    )
    res = await db.execute(query)
    sessions_data = res.all()
    
    if not sessions_data:
        return []

    session_queue_map = {s.queue_id: s.id for s, org in sessions_data}
    queue_ids = list(session_queue_map.keys())

    # Aggregate tokens per session
    token_query = (
        select(
            Token.queue_id,
            Token.status,
            func.count(Token.id).label("count")
        )
        .select_from(Token)
        .where(
            Token.queue_id.in_(queue_ids),
            func.date(func.timezone('UTC', Token.created_at)) == today
        )
        .group_by(Token.queue_id, Token.status)
    )
    token_res = await db.execute(token_query)
    
    from collections import defaultdict
    session_tokens = defaultdict(lambda: {"waiting": 0, "serving": 0, "done": 0})
    for qid, status, count in token_res.all():
        status_val = status.value if hasattr(status, 'value') else status
        sid = session_queue_map.get(qid)
        if sid and status_val in session_tokens[sid]:
            session_tokens[sid][status_val] += count

    # Count staff per org
    from sqlalchemy import case
    two_mins_ago = datetime.now(timezone.utc) - timedelta(minutes=2)
    staff_query = (
        select(
            User.org_id, 
            func.count(User.id).label("total"),
            func.sum(case((User.last_active_at >= two_mins_ago, 1), else_=0)).label("present")
        )
        .where(User.org_id.in_(org_ids), User.role != "organization_admin")
        .group_by(User.org_id)
    )
    staff_res = await db.execute(staff_query)
    org_staff = {org_id: {"total": total, "present": int(present or 0)} for org_id, total, present in staff_res.all()}
    
    items = []
    for s, org in sessions_data:
        counts = session_tokens[s.id]
        waiting = counts["waiting"]
        serving = counts["serving"]
        completed = counts["done"]
        
        max_cap = getattr(org, 'max_waiting_capacity', 50) or 50
        pct = int((waiting / max_cap) * 100) if max_cap > 0 else 0
        load_percentage = min(100, pct)
        
        load_status = "Critical" if load_percentage >= 90 else "Heavy" if load_percentage >= 75 else "Normal"
        
        staff_data = org_staff.get(org.id, {"total": 0, "present": 0})
        total_staff = staff_data["total"]
        present_staff = staff_data["present"]
        
        items.append(SessionMonitorItem(
            id=s.id, branch=org.name, branch_id=org.id, branch_slug=org.slug,
            queue="-", session_name=s.title or f"{today.strftime('%b %d')} Session",
            waiting=waiting, serving=serving, completed=completed, status="Active",
            active_staff_total=str(total_staff),
            active_staff_present=str(present_staff),
            load_status=load_status,
            load_percentage=load_percentage
        ))
    return items

@router.get("/monitoring/queues", response_model=List[QueueMonitorItem])
async def monitor_queues(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_organization_admin()),
    branch_id: Optional[uuid.UUID] = Query(None),
):
    org_ids = await get_org_ids(db, current_user.parent_organization_id, branch_id)
    if not org_ids:
        return []
        
    query = select(Queue, Organization).join(
        Organization, Queue.org_id == Organization.id
    ).where(Queue.org_id.in_(org_ids), Queue.is_active == True, Queue.is_deleted == False)
    res = await db.execute(query)
    queues_data = res.all()
    
    if not queues_data:
        return []
        
    from app.core.tz_helpers import get_org_timezone, local_today, tz_date_clause
    # Group queues by branch so each branch uses its own timezone (fixes multi-branch tz bug).
    branch_tz_map: dict[uuid.UUID, tuple[str, Any]] = {}
    for _, org_obj in queues_data:
        if org_obj.id not in branch_tz_map:
            btz = await get_org_timezone(db, org_obj.id)
            branch_tz_map[org_obj.id] = (btz, local_today(btz))

    token_counts: dict[uuid.UUID, dict[str, int]] = {}
    wait_map: dict[uuid.UUID, float | None] = {}
    for branch_uuid, (btz, b_today) in branch_tz_map.items():
        b_q_ids = [q.id for q, o in queues_data if o.id == branch_uuid]
        tokens_res = await db.execute(
            select(Token.queue_id, Token.status, func.count(Token.id))
            .where(Token.queue_id.in_(b_q_ids), tz_date_clause(Token.created_at, btz) == b_today)
            .group_by(Token.queue_id, Token.status)
        )
        for q_id, st, count in tokens_res.all():
            entry = token_counts.setdefault(q_id, {"waiting": 0, "serving": 0, "done": 0})
            if st == TokenStatus.waiting:
                entry["waiting"] = count
            elif st == TokenStatus.serving:
                entry["serving"] = count
            elif st == TokenStatus.done:
                entry["done"] = count
        wait_res = await db.execute(
            select(
                Token.queue_id,
                func.avg(func.extract('epoch', Token.served_at - Token.created_at)).label('avg_wait_sec')
            ).where(
                Token.queue_id.in_(b_q_ids),
                tz_date_clause(Token.created_at, btz) == b_today,
                Token.status == TokenStatus.done,
                Token.served_at.isnot(None),
            ).group_by(Token.queue_id)
        )
        for q_id, avg_w in wait_res.all():
            wait_map[q_id] = avg_w
    wait_times = wait_map

    # Look up currently serving tokens and today's active sessions per branch timezone
    serving_map = {}
    active_sess_map = {}
    for branch_uuid, (btz, b_today) in branch_tz_map.items():
        b_q_ids = [q.id for q, o in queues_data if o.id == branch_uuid]
        serving_res = await db.execute(
            select(Token.queue_id, Token.token_number)
            .where(
                Token.queue_id.in_(b_q_ids),
                Token.status == TokenStatus.serving,
            )
            .order_by(Token.served_at.desc().nullslast(), Token.created_at.desc())
        )
        for q_id, t_num in serving_res.all():
            if q_id not in serving_map:
                serving_map[q_id] = t_num

        sess_res = await db.execute(
            select(Session.id, Session.queue_id, Session.title)
            .where(
                Session.queue_id.in_(b_q_ids),
                Session.session_date == b_today,
                Session.is_active == True,
            )
        )
        for row in sess_res.all():
            active_sess_map[row.queue_id] = (row.id, row.title)
    
    items = []
    for q, org in queues_data:
        counts = token_counts.get(q.id, {"waiting": 0, "serving": 0, "done": 0})
        waiting = counts["waiting"]
        serving = counts["serving"]
        served = counts["done"]
        avg_wait_sec = wait_times.get(q.id)
        avg_wait_str = _fmt_minutes(avg_wait_sec)
        
        max_cap = getattr(org, 'max_waiting_capacity', 50) or 50
        pct = int((waiting / max_cap) * 100) if max_cap > 0 else 0
        load_percentage = min(100, pct)
        load_status = "Critical" if load_percentage >= 90 else "Heavy" if load_percentage >= 75 else "Normal"

        curr_t_num = serving_map.get(q.id)
        if curr_t_num:
            current_token_str = f"{q.prefix}-{curr_t_num}" if q.prefix else str(curr_t_num)
        else:
            current_token_str = "—"

        sess_info = active_sess_map.get(q.id)
        active_session_id = sess_info[0] if sess_info else None
        session_name = sess_info[1] if sess_info else None
        
        items.append(QueueMonitorItem(
            id=q.id, branch=org.name, branch_id=org.id, branch_slug=org.slug, queue_name=q.name,
            prefix=q.prefix,
            session_name=session_name,
            active_session_id=active_session_id,
            current_token=current_token_str,
            waiting=waiting,
            serving=serving,
            served_today=served,
            avg_wait_time=avg_wait_str,
            status="Active" if q.is_active else "Inactive",
            load_status=load_status,
            load_percentage=load_percentage,
            is_active=q.is_active
        ))
    return items

@router.get("/monitoring/staff", response_model=List[StaffMonitorItem])
async def monitor_staff(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_organization_admin()),
    branch_id: Optional[uuid.UUID] = Query(None),
):
    org_ids = await get_org_ids(db, current_user.parent_organization_id, branch_id)
    if not org_ids:
        return []
        
    query = select(User, Organization).join(Organization, User.org_id == Organization.id).where(
        User.org_id.in_(org_ids),
        User.role != 'organization_admin',
        User.is_deleted == False,
    )
    res = await db.execute(query)
    
    items = []
    from datetime import timedelta, datetime, timezone
    for u, org in res.all():
        is_online = u.last_active_at and u.last_active_at >= datetime.now(timezone.utc) - timedelta(minutes=2)
        items.append(StaffMonitorItem(
            id=u.id, branch=org.name, branch_slug=org.slug, branch_type=org.branch_type,
            name=f"{u.first_name or ''} {u.last_name or ''}".strip() or "Staff",
            email=u.email,
            role=u.role, status="Online" if is_online else "Offline", 
            created_at=u.created_at,
            last_login=None
        ))
    return items

@router.get("/monitoring/whatsapp", response_model=List[WhatsAppMonitorItem])
async def monitor_whatsapp(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_organization_admin()),
    branch_id: Optional[uuid.UUID] = Query(None),
):
    org_ids = await get_org_ids(db, current_user.parent_organization_id, branch_id)
    if not org_ids:
        return []
    return []

@router.get("/monitoring/debug-audit")
async def debug_audit(db: AsyncSession = Depends(get_db), current_user: User = Depends(get_current_super_admin)):
    from app.audit.models import AuditLog
    from sqlalchemy import select
    query = select(AuditLog.event_type, AuditLog.org_id, AuditLog.parent_organization_id, AuditLog.created_at).order_by(AuditLog.created_at.desc()).limit(5)
    res = await db.execute(query)
    logs = res.all()
    return [{"event": l[0], "org_id": str(l[1]), "parent": str(l[2]), "time": str(l[3])} for l in logs]

@router.get("/monitoring/audit", response_model=List[AuditMonitorItem])
async def monitor_audit(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_organization_admin()),
    branch_id: Optional[uuid.UUID] = Query(None),
):
    if not current_user.parent_organization_id:
        return []

    parent_org_id = current_user.parent_organization_id

    # Get all branch IDs under this parent organization
    branch_ids = await get_org_ids(db, parent_org_id, None)

    from app.audit.models import AuditLog

    log_conditions = [AuditLog.parent_organization_id == parent_org_id]
    if branch_ids:
        log_conditions.append(AuditLog.org_id.in_(branch_ids))

    query = (
        select(AuditLog, Organization, User)
        .outerjoin(Organization, AuditLog.org_id == Organization.id)
        .outerjoin(User, AuditLog.user_id == User.id)
        .where(or_(*log_conditions))
        .where(AuditLog.event_type != "token.join")  # Exclude customer join events
    )

    if branch_id:
        query = query.where(
            or_(
                AuditLog.org_id == branch_id,
                Organization.id == branch_id,
            )
        )

    query = query.order_by(AuditLog.created_at.desc()).limit(200)
    result = await db.execute(query)
    logs_data = result.all()

    items = []
    for log, org, u in logs_data:
        branch_name = org.name if org else "Organization Wide"
        branch_slug = org.slug if org else "org-wide"
        user_email = u.email if u else "Staff / System"

        items.append(AuditMonitorItem(
            id=log.id,
            timestamp=log.created_at,
            branch=branch_name,
            branch_slug=branch_slug,
            user_email=user_email,
            action=log.event_type,
            entity_type=log.resource_type,
            entity_id=str(log.resource_id) if log.resource_id else None,
            details=log.details if isinstance(log.details, dict) else None
        ))
    return items



