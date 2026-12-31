import asyncio
import csv
import logging
import os
import uuid
import pandas as pd
from datetime import datetime, timezone, timedelta
from typing import Optional
from zoneinfo import ZoneInfo
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, and_, or_, func, update
from app.models.export_job import ExportJob
from app.models.user import User
from app.models.organization import Organization
from app.models.queue import Queue
from app.models.session import Session
from app.models.token import Token
import openpyxl
from openpyxl.cell import WriteOnlyCell
from openpyxl.styles import Font, PatternFill, Border, Side, Alignment
from openpyxl.utils import get_column_letter
from app.models.parent_organization import ParentOrganization
from app.core.tz_helpers import safe_zoneinfo, to_org_local, to_org_local_date, to_org_local_time, get_org_timezone

logger = logging.getLogger(__name__)

EXPORTS_DIR = "exports"
os.makedirs(EXPORTS_DIR, exist_ok=True)

STALE_EXPORT_TIMEOUT_MINUTES = 15
_ACTIVE_EXPORT_TASKS: set[asyncio.Task] = set()


def launch_export_task(job_id: uuid.UUID) -> asyncio.Task:
    """Spawn export generation as a tracked asyncio task so it cannot be garbage-collected."""
    task = asyncio.create_task(generate_export(job_id))
    _ACTIVE_EXPORT_TASKS.add(task)
    task.add_done_callback(_ACTIVE_EXPORT_TASKS.discard)
    return task


async def reap_stale_export_jobs(
    db: AsyncSession,
    parent_org_id: Optional[uuid.UUID] = None,
    stale_after_minutes: int = STALE_EXPORT_TIMEOUT_MINUTES,
) -> int:
    """Mark orphaned pending/processing export jobs (e.g. from worker restart/timeout) as failed."""
    cutoff = datetime.now(timezone.utc) - timedelta(minutes=stale_after_minutes)
    conditions = [
        ExportJob.status.in_(["pending", "processing"]),
        ExportJob.created_at < cutoff,
    ]
    if parent_org_id is not None:
        conditions.append(ExportJob.parent_org_id == parent_org_id)

    stmt = (
        update(ExportJob)
        .where(*conditions)
        .values(
            status="failed",
            error_message="Export was interrupted by a server timeout or restart. Please request the export again.",
            completed_at=datetime.now(timezone.utc),
        )
    )
    res = await db.execute(stmt)
    if res.rowcount:
        await db.commit()
    return res.rowcount or 0

async def _resolve_date_bounds(db: AsyncSession, job: ExportJob):
    branch_ids = job.filters.get("branch_ids", [])
    tz_name = "Asia/Kolkata"
    if branch_ids and len(branch_ids) == 1:
        from app.core.tz_helpers import get_org_timezone
        tz_name = await get_org_timezone(db, uuid.UUID(branch_ids[0]))
    else:
        parent_org = await db.get(ParentOrganization, job.parent_org_id)
        if parent_org and parent_org.timezone:
            tz_name = parent_org.timezone
            
    try:
        from zoneinfo import ZoneInfo
        tz = ZoneInfo(tz_name)
    except Exception:
        from zoneinfo import ZoneInfo
        tz = ZoneInfo("Asia/Kolkata")

    now = datetime.now(tz)
    start_date = None
    end_date = None

    date_range = job.filters.get("date_range", "All Time")
    
    if date_range == "Today":
        start_date = now.date()
        end_date = now.date()
    elif date_range == "Yesterday":
        start_date = (now - timedelta(days=1)).date()
        end_date = start_date
    elif date_range == "Last 7 Days":
        start_date = (now - timedelta(days=6)).date()
        end_date = now.date()
    elif date_range == "Last 30 Days":
        start_date = (now - timedelta(days=29)).date()
        end_date = now.date()
    elif date_range == "This Month":
        start_date = now.replace(day=1).date()
        end_date = now.date()
    elif date_range == "Last Month":
        last_day = now.replace(day=1) - timedelta(days=1)
        start_date = last_day.replace(day=1).date()
        end_date = last_day.date()
    elif date_range == "Custom Date Range":
        c_start = job.filters.get("custom_start_date")
        c_end = job.filters.get("custom_end_date")
        if c_start:
            start_date = datetime.strptime(c_start.split("T")[0], "%Y-%m-%d").date()
        if c_end:
            end_date = datetime.strptime(c_end.split("T")[0], "%Y-%m-%d").date()

    return start_date, end_date, tz

async def _get_org_ids(db: AsyncSession, parent_org_id: uuid.UUID, filters: dict):
    stmt = select(Organization).where(Organization.parent_organization_id == parent_org_id)
    branch_ids = filters.get("branch_ids")
    if branch_ids:
        stmt = stmt.where(Organization.id.in_([uuid.UUID(b) for b in branch_ids]))
    
    res = await db.execute(stmt)
    orgs = res.scalars().all()
    return [o.id for o in orgs], {o.id: o.name for o in orgs}, {o.id: (o.timezone or "Asia/Kolkata") for o in orgs}, [o for o in orgs]

def _apply_date_filter(stmt, start_date, end_date, tz):
    if start_date:
        start_dt = datetime.combine(start_date, datetime.min.time()).replace(tzinfo=tz)
        stmt = stmt.where(Token.created_at >= start_dt)
    if end_date:
        end_dt = datetime.combine(end_date, datetime.max.time()).replace(tzinfo=tz)
        stmt = stmt.where(Token.created_at <= end_dt)
    return stmt


def _write_structured_excel_sync(sections: list, file_path: str) -> None:
    wb = openpyxl.Workbook()
    ws = wb.active

    header_fill = PatternFill(start_color="333333", end_color="333333", fill_type="solid")
    header_font = Font(color="FFFFFF", bold=True)
    section_font = Font(size=14, bold=True)
    thin_border = Border(left=Side(style='thin'), right=Side(style='thin'), top=Side(style='thin'), bottom=Side(style='thin'))

    col_widths: dict[int, int] = {}
    row_idx = 1
    for section in sections:
        title = section.get('title')
        data = section.get('data')  # List of dicts

        if title:
            cell = ws.cell(row=row_idx, column=1, value=title)
            cell.font = section_font
            col_widths[1] = max(col_widths.get(1, 10), min(len(str(title)), 48))
            row_idx += 2

        if not data:
            ws.cell(row=row_idx, column=1, value="No data available")
            row_idx += 2
            continue

        headers = list(data[0].keys())
        for col_idx, h in enumerate(headers, 1):
            cell = ws.cell(row=row_idx, column=col_idx, value=h)
            cell.fill = header_fill
            cell.font = header_font
            cell.border = thin_border
            cell.alignment = Alignment(horizontal='center')
            col_widths[col_idx] = max(col_widths.get(col_idx, 10), len(str(h)))

        row_idx += 1

        for row_data in data:
            for col_idx, h in enumerate(headers, 1):
                val = row_data.get(h)
                cell = ws.cell(row=row_idx, column=col_idx, value=val)
                cell.border = thin_border
                if val is not None:
                    col_widths[col_idx] = max(col_widths.get(col_idx, 10), len(str(val)))
            row_idx += 1

        row_idx += 2  # Space between sections

    for col_idx, max_len in col_widths.items():
        ws.column_dimensions[get_column_letter(col_idx)].width = min(max_len + 3, 50)

    wb.save(file_path)


async def _generate_structured_excel(sections: list, file_path: str):
    await asyncio.to_thread(_write_structured_excel_sync, sections, file_path)


def _write_sections_csv_sync(sections: list, file_path: str) -> None:
    with open(file_path, mode='w', newline='', encoding='utf-8') as f:
        writer = csv.writer(f)
        for section in sections:
            title = section.get('title')
            data = section.get('data')
            if title:
                writer.writerow([f"=== {title.upper()} ==="])
            if not data:
                writer.writerow(["No data available"])
                writer.writerow([])
                continue

            headers = list(data[0].keys())
            writer.writerow(headers)
            for row in data:
                writer.writerow([row.get(h, "") for h in headers])
            writer.writerow([])


async def _generate_csv(sections: list, file_path: str):
    await asyncio.to_thread(_write_sections_csv_sync, sections, file_path)


def _format_time(seconds: float) -> str:
    if not seconds or seconds < 0:
        return "0m"
    mins = int(seconds // 60)
    if mins >= 60:
        hrs = mins // 60
        rem_mins = mins % 60
        return f"{hrs}h {rem_mins}m"
    return f"{mins}m"


async def _report_executive_summary(job: ExportJob, db: AsyncSession, file_path: str, format_type: str):
    start_date, end_date, tz = await _resolve_date_bounds(db, job)
    org_ids, org_name_map, org_tz_map, orgs = await _get_org_ids(db, job.parent_org_id, job.filters)
    
    if not org_ids:
        return [{"Message": "No branches found."}]
        
    from sqlalchemy.dialects.postgresql import aggregate_order_by
    from app.models.token import TokenStatus
    
    stmt = select(
        Token.org_id,
        func.count(Token.id).filter(Token.status != TokenStatus.deleted).label("total"),
        func.count(Token.id).filter(Token.status == TokenStatus.done).label("served"),
        func.count(Token.id).filter(Token.status == TokenStatus.waiting).label("waiting"),
        func.count(Token.id).filter(Token.status == TokenStatus.skipped).label("cancelled"),
        func.count(Token.id).filter(Token.status == TokenStatus.deleted).label("removed"),
        func.avg(func.extract('epoch', Token.served_at - Token.created_at)).filter(Token.status == TokenStatus.done).label("avg_wait"),
        func.max(func.extract('epoch', Token.served_at - Token.created_at)).filter(Token.status == TokenStatus.done).label("max_wait"),
        func.avg(func.extract('epoch', Token.completed_at - Token.served_at)).filter(Token.status == TokenStatus.done).label("avg_serve"),
        func.max(func.extract('epoch', Token.completed_at - Token.served_at)).filter(Token.status == TokenStatus.done).label("max_serve")
    ).where(Token.org_id.in_(org_ids))
    
    stmt = _apply_date_filter(stmt, start_date, end_date, tz)
    stmt = stmt.group_by(Token.org_id)
    
    res = await db.execute(stmt)
    branch_metrics = res.fetchall()
    
    from app.core.constants import BRANCH_STAFF_ROLES
    # Query 2: Staff counts (active/total non-deleted non-admin staff/doctors/managers)
    staff_stmt = select(
        User.org_id,
        func.count(User.id).label("total"),
        func.count(User.id).filter(User.is_active.is_(True)).label("active")
    ).where(User.org_id.in_(org_ids), User.role.in_(BRANCH_STAFF_ROLES), User.is_deleted == False).group_by(User.org_id)
    staff_res = await db.execute(staff_stmt)
    staff_counts = {row.org_id: {"total": row.total, "active": row.active} for row in staff_res.fetchall()}
    
    # Compute Aggregates
    tot_branches = len(orgs)
    act_branches = sum(1 for o in orgs if o.is_active)
    tot_staff = sum(s["total"] or 0 for s in staff_counts.values())
    act_staff = sum(s["active"] or 0 for s in staff_counts.values())
    
    tot_cust = sum(r.total for r in branch_metrics)
    tot_served = sum(r.served for r in branch_metrics)
    tot_waiting = sum(r.waiting for r in branch_metrics)
    tot_cancelled = sum(r.cancelled for r in branch_metrics)
    tot_removed = sum(r.removed for r in branch_metrics)
    
    avg_wait = sum((r.avg_wait or 0) * r.served for r in branch_metrics) / tot_served if tot_served else 0
    max_wait = max((r.max_wait for r in branch_metrics if r.max_wait), default=0)
    avg_serve = sum((r.avg_serve or 0) * r.served for r in branch_metrics) / tot_served if tot_served else 0
    max_serve = max((r.max_serve for r in branch_metrics if r.max_serve), default=0)
    
    serve_rate = round((tot_served / tot_cust) * 100, 1) if tot_cust else 0
    
    overview_data = [
        {"Metric": "Total Branches", "Value": tot_branches},
        {"Metric": "Active Branches", "Value": act_branches},
        {"Metric": "Total Staff", "Value": tot_staff},
        {"Metric": "Active Staff", "Value": act_staff},
        {"Metric": "Total Customers", "Value": tot_cust},
        {"Metric": "Customers Served", "Value": tot_served},
        {"Metric": "Customers Waiting", "Value": tot_waiting},
        {"Metric": "Cancelled", "Value": tot_cancelled},
        {"Metric": "Service Completion Rate", "Value": f"{serve_rate}%"},
        {"Metric": "Average Waiting Time", "Value": _format_time(avg_wait)},
        {"Metric": "Maximum Waiting Time", "Value": _format_time(max_wait)},
        {"Metric": "Average Service Time", "Value": _format_time(avg_serve)},
        {"Metric": "Maximum Service Time", "Value": _format_time(max_serve)},
    ]
    
    # Top 5 branches by volume
    branch_detail = []
    for r in branch_metrics:
        b_name = org_name_map.get(r.org_id, "Unknown")
        rate = round((r.served / r.total) * 100, 1) if r.total else 0
        avg_w_f = float(r.avg_wait or 0)
        avg_s_f = float(r.avg_serve or 0)
        branch_detail.append({
            "Branch": b_name,
            "Total Customers": r.total,
            "Customers Served": r.served,
            "Service Completion %": f"{rate}%",
            "Avg Waiting Time": _format_time(avg_w_f),
            "Avg Service Time": _format_time(avg_s_f),
            "_raw_wait": avg_w_f,
            "score": (rate * 0.5) + ((100 - min(avg_w_f / 60.0, 100)) * 0.3) + (min(r.total / 100.0, 1) * 20)
        })
    
    branch_detail.sort(key=lambda x: x["Total Customers"], reverse=True)
    
    # Staff performance
    top_staff_stmt = select(
        User.first_name, User.last_name, User.email,
        func.count(Token.id).label("served"),
        func.avg(func.extract('epoch', Token.completed_at - Token.served_at)).label("avg_serve")
    ).join(Token, Token.completed_by_id == User.id).where(
        User.org_id.in_(org_ids), Token.status == TokenStatus.done
    )
    top_staff_stmt = _apply_date_filter(top_staff_stmt, start_date, end_date, tz)
    top_staff_stmt = top_staff_stmt.group_by(User.id).order_by(func.count(Token.id).desc()).limit(5)
    
    staff_res = await db.execute(top_staff_stmt)
    top_staff = []
    for row in staff_res.fetchall():
        name = f"{row.first_name or ''} {row.last_name or ''}".strip() or row.email.split('@')[0]
        top_staff.append({
            "Staff Name": name,
            "Customers Served": row.served,
            "Avg Service Time": _format_time(row.avg_serve or 0)
        })
        
    # Key Insights (compare numeric wait seconds; exclude 0-served branches)
    best_branch = max(branch_detail, key=lambda x: x["score"]) if branch_detail else None
    highest_vol = branch_detail[0] if branch_detail else None
    served_branches = [b for b in branch_detail if b["Total Customers"] > 0 and b.get("Avg Waiting Time") not in (None, "0m")]
    lowest_wait = min(
        served_branches,
        key=lambda x: x.get("_raw_wait", float("inf")),
        default=None,
    ) if served_branches else None
    needs_attn = min(branch_detail, key=lambda x: x["score"]) if branch_detail else None
    
    insights = []
    if best_branch: insights.append({"Insight": "Highest Performing Branch", "Value": best_branch["Branch"]})
    if highest_vol: insights.append({"Insight": "Highest Customer Volume", "Value": highest_vol["Branch"]})
    if lowest_wait: insights.append({"Insight": "Lowest Average Waiting Time", "Value": lowest_wait["Branch"]})
    insights.append({"Insight": "Average Customers per Branch", "Value": round(tot_cust / act_branches) if act_branches else 0})
    insights.append({"Insight": "Average Customers per Staff", "Value": round(tot_cust / act_staff) if act_staff else 0})
    insights.append({"Insight": "Service Completion Rate", "Value": f"{serve_rate}%"})
    if needs_attn: insights.append({"Insight": "Branch Requiring Attention", "Value": needs_attn["Branch"]})
    
    # Remove internal keys from branch detail for output
    for b in branch_detail:
        b.pop("score", None)
        b.pop("_raw_wait", None)
        
    sections = [
        {"title": "Overview KPIs", "data": overview_data},
        {"title": "Key Insights", "data": insights},
        {"title": "Top 5 Busiest Branches", "data": branch_detail[:5]},
        {"title": "Top 5 Best Performing Staff", "data": top_staff},
        {"title": "Branch Comparison", "data": branch_detail}
    ]
    
    if format_type == "CSV":
        await _generate_csv(sections, file_path)
    else:
        await _generate_structured_excel(sections, file_path)

async def _report_branch_performance(job: ExportJob, db: AsyncSession, file_path: str, format_type: str):
    start_date, end_date, tz = await _resolve_date_bounds(db, job)
    org_ids, org_name_map, org_tz_map, orgs = await _get_org_ids(db, job.parent_org_id, job.filters)
    
    if not org_ids:
        return [{"Message": "No branches found."}]
        
    from app.models.token import TokenStatus
    
    # Get Branch Metrics
    stmt = select(
        Token.org_id,
        func.count(Token.id).filter(Token.status != TokenStatus.deleted).label("total"),
        func.count(Token.id).filter(Token.status == TokenStatus.done).label("served"),
        func.count(Token.id).filter(Token.status == TokenStatus.waiting).label("waiting"),
        func.count(Token.id).filter(Token.status == TokenStatus.skipped).label("cancelled"),
        func.avg(func.extract('epoch', Token.served_at - Token.created_at)).filter(Token.status == TokenStatus.done).label("avg_wait"),
        func.max(func.extract('epoch', Token.served_at - Token.created_at)).filter(Token.status == TokenStatus.done).label("max_wait"),
        func.avg(func.extract('epoch', Token.completed_at - Token.served_at)).filter(Token.status == TokenStatus.done).label("avg_serve"),
        func.max(func.extract('epoch', Token.completed_at - Token.served_at)).filter(Token.status == TokenStatus.done).label("max_serve")
    ).where(Token.org_id.in_(org_ids))
    stmt = _apply_date_filter(stmt, start_date, end_date, tz)
    stmt = stmt.group_by(Token.org_id)
    branch_metrics = await db.execute(stmt)
    metrics_map = {row.org_id: row for row in branch_metrics.fetchall()}
    
    # Active queues
    q_stmt = select(Queue.org_id, func.count(Queue.id).label("count")).where(
        Queue.org_id.in_(org_ids), Queue.is_active == True, Queue.is_deleted == False
    ).group_by(Queue.org_id)
    q_res = await db.execute(q_stmt)
    q_counts = {row.org_id: row.count for row in q_res.fetchall()}
    
    # Sessions
    s_stmt = select(Session.org_id, func.count(Session.id).label("count")).where(Session.org_id.in_(org_ids))
    if start_date:
        s_stmt = s_stmt.where(Session.session_date >= start_date)
    if end_date:
        s_stmt = s_stmt.where(Session.session_date <= end_date)
    s_stmt = s_stmt.group_by(Session.org_id)
    s_res = await db.execute(s_stmt)
    s_counts = {row.org_id: row.count for row in s_res.fetchall()}
    
    from app.core.constants import BRANCH_STAFF_ROLES
    # Staff (non-deleted, non-admin staff/doctors/managers)
    staff_stmt = select(
        User.org_id,
        func.count(User.id).label("total"),
        func.count(User.id).filter(User.is_active.is_(True)).label("active")
    ).where(User.org_id.in_(org_ids), User.role.in_(BRANCH_STAFF_ROLES), User.is_deleted == False).group_by(User.org_id)
    staff_res = await db.execute(staff_stmt)
    staff_counts = {row.org_id: {"total": row.total, "active": row.active} for row in staff_res.fetchall()}
    
    data = []
    for org in orgs:
        m = metrics_map.get(org.id)
        sc = staff_counts.get(org.id, {"total": 0, "active": 0})
        total = m.total if m else 0
        served = m.served if m else 0
        rate = round((served / total) * 100, 1) if total else 0
        avg_w = float(m.avg_wait) if (m and m.avg_wait is not None) else 0.0
        active_q = q_counts.get(org.id, 0)
        act_staff = sc["active"] or 0
        
        score = (rate * 0.5) + ((100 - min(avg_w / 60.0, 100)) * 0.3) + (min(total / 100.0, 1) * 20)
        
        data.append({
            "Branch Name": org.name,
            "Total Customers": total,
            "Customers Served": served,
            "Waiting": m.waiting if m else 0,
            "Cancelled": m.cancelled if m else 0,
            "Average Waiting Time": _format_time(avg_w),
            "Maximum Waiting Time": _format_time((m.max_wait if m and m.max_wait is not None else 0)),
            "Average Service Time": _format_time((m.avg_serve if m and m.avg_serve is not None else 0)),
            "Maximum Service Time": _format_time((m.max_serve if m and m.max_serve is not None else 0)),
            "Service Completion %": f"{rate}%",
            "Total Staff": sc["total"] or 0,
            "Active Staff": sc["active"] or 0,
            "Active Queues": active_q,
            "Active Sessions": s_counts.get(org.id, 0),
            "Customers per Staff": round(total / act_staff, 1) if act_staff > 0 else 0,
            "Customers per Active Queue": round(total / active_q, 1) if active_q > 0 else 0,
            "_score": score,
            "_raw_wait": avg_w,
            "_raw_rate": rate
        })
        
    data.sort(key=lambda x: x["_score"], reverse=True)
    
    summary = []
    if data:
        summary.append({"Ranking": "🥇 Best Overall Branch", "Branch Name": data[0]["Branch Name"], "Score Detail": f"{data[0]['Service Completion %']} completion"})
    if len(data) > 1:
        summary.append({"Ranking": "🥈 Second Best", "Branch Name": data[1]["Branch Name"], "Score Detail": f"{data[1]['Service Completion %']} completion"})
    if len(data) > 2:
        summary.append({"Ranking": "🥉 Third Best", "Branch Name": data[2]["Branch Name"], "Score Detail": f"{data[2]['Service Completion %']} completion"})
        
    most_active = max(data, key=lambda x: x["Total Customers"]) if data else None
    if most_active:
        summary.append({"Ranking": "🔥 Most Active Branch", "Branch Name": most_active["Branch Name"], "Score Detail": f"{most_active['Total Customers']} customers"})
        
    needs_improve = min(data, key=lambda x: x["_score"]) if data else None
    if needs_improve:
        summary.append({"Ranking": "⚠️ Needs Improvement", "Branch Name": needs_improve["Branch Name"], "Score Detail": f"{needs_improve['Service Completion %']} completion, {_format_time(needs_improve['_raw_wait'])} avg wait"})

    for d in data:
        d.pop("_score")
        d.pop("_raw_wait")
        d.pop("_raw_rate")
        
    sections = [
        {"title": "Overall Performance Rankings", "data": summary},
        {"title": "Branch Performance Details", "data": data}
    ]
    
    if format_type == "CSV":
        await _generate_csv(sections, file_path)
    else:
        await _generate_structured_excel(sections, file_path)

async def _report_staff_performance(job: ExportJob, db: AsyncSession, file_path: str, format_type: str):
    start_date, end_date, tz = await _resolve_date_bounds(db, job)
    org_ids, org_name_map, org_tz_map, orgs = await _get_org_ids(db, job.parent_org_id, job.filters)
    
    if not org_ids:
        return [{"Message": "No branches found."}]
        
    from app.models.token import TokenStatus
    
    join_conds = [Token.served_by_id == User.id, Token.org_id == User.org_id]
    if start_date:
        start_dt = datetime.combine(start_date, datetime.min.time()).replace(tzinfo=tz)
        join_conds.append(Token.created_at >= start_dt)
    if end_date:
        end_dt = datetime.combine(end_date, datetime.max.time()).replace(tzinfo=tz)
        join_conds.append(Token.created_at <= end_dt)

    stmt = select(
        User.id,
        User.first_name, User.last_name, User.email, User.role, User.last_active_at, User.org_id,
        func.count(Token.id).filter(Token.status == TokenStatus.done).label("served"),
        func.count(Token.id).filter(Token.status == TokenStatus.done, Token.completed_by_id == User.id).label("completed"),
        func.avg(func.extract('epoch', Token.completed_at - Token.served_at)).filter(Token.status == TokenStatus.done).label("avg_serve"),
        func.max(func.extract('epoch', Token.completed_at - Token.served_at)).filter(Token.status == TokenStatus.done).label("max_serve"),
        func.avg(func.extract('epoch', Token.served_at - Token.created_at)).filter(Token.status == TokenStatus.done).label("avg_wait")
    ).outerjoin(
        Token, and_(*join_conds)
    )

    from app.core.constants import BRANCH_MEMBER_ROLES, format_role_label
    org_type_map = {o.id: o.branch_type for o in orgs}
    stmt = stmt.where(User.org_id.in_(org_ids), User.role.in_(BRANCH_MEMBER_ROLES), User.is_deleted == False)
    stmt = stmt.group_by(User.id)
    
    res = await db.execute(stmt)
    staff_data = res.fetchall()
    
    days = 1
    if start_date and end_date:
        days = max(1, (end_date - start_date).days + 1)
        
    two_mins_ago = datetime.now(timezone.utc) - timedelta(minutes=2)
    
    data = []
    for r in staff_data:
        name = f"{r.first_name or ''} {r.last_name or ''}".strip() or "—"
        last_act = r.last_active_at
        if last_act and last_act.tzinfo is None:
            last_act = last_act.replace(tzinfo=timezone.utc)
        elif last_act:
            last_act = last_act.astimezone(timezone.utc)
        online = "Online" if last_act and last_act >= two_mins_ago else "Offline"
        
        serve_rate = round((r.completed / r.served) * 100, 1) if r.served else 0
        daily_avg = round(r.served / days, 1) if days > 0 else r.served
        
        avg_serve_f = float(r.avg_serve) if r.avg_serve is not None else 600.0
        score = (r.served * 2) + (serve_rate * 0.5) + (max(600.0 - avg_serve_f, 0.0) / 60.0)
        
        data.append({
            "Name": name,
            "Email": r.email,
            "Branch": org_name_map.get(r.org_id, "Unknown"),
            "Role": format_role_label(r.role, is_hospital=(org_type_map.get(r.org_id) == "hospital")),
            "Status": online,
            "Last Active": to_org_local(r.last_active_at, org_tz_map.get(r.org_id, "Asia/Kolkata")) if r.last_active_at else "Never",
            "Customers Served": r.served,
            "Customers Completed": r.completed,
            "Service Completion %": f"{serve_rate}%",
            "Avg Customers/Day": daily_avg,
            "Avg Service Time": _format_time(r.avg_serve or 0),
            "Max Service Time": _format_time(r.max_serve or 0),
            "Avg Wait of Handled Customers": _format_time(r.avg_wait or 0),
            "_score": score
        })
        
    data.sort(key=lambda x: x["_score"], reverse=True)
    
    summary = []
    if data:
        best = data[0]
        summary.append({"Metric": "🌟 Best Performer", "Staff Member": best["Name"], "Detail": f"{best['Customers Served']} served"})
        
        highest_wl = max(data, key=lambda x: x["Customers Served"])
        summary.append({"Metric": "📈 Highest Workload", "Staff Member": highest_wl["Name"], "Detail": f"{highest_wl['Customers Served']} served"})
        
        active_staff = [d for d in data if d["Customers Served"] > 0]
        if active_staff:
            lowest_wl = min(active_staff, key=lambda x: x["Customers Served"])
            summary.append({"Metric": "📉 Lowest Workload (Active)", "Staff Member": lowest_wl["Name"], "Detail": f"{lowest_wl['Customers Served']} served"})

    for d in data:
        d.pop("_score")

    sections = [
        {"title": "Staff Summary", "data": summary},
        {"title": "Staff Performance Details", "data": data}
    ]
    
    if format_type == "CSV":
        await _generate_csv(sections, file_path)
    else:
        await _generate_structured_excel(sections, file_path)

async def _report_waiting_time_analysis(job: ExportJob, db: AsyncSession, file_path: str, format_type: str):
    start_date, end_date, tz = await _resolve_date_bounds(db, job)
    org_ids, org_name_map, org_tz_map, orgs = await _get_org_ids(db, job.parent_org_id, job.filters)
    
    if not org_ids:
        return [{"Message": "No branches found."}]
        
    from app.models.token import TokenStatus
    
    stmt = select(
        Token.org_id,
        func.count(Token.id).label("served"),
        func.avg(func.extract('epoch', Token.served_at - Token.created_at)).label("avg_wait"),
        func.max(func.extract('epoch', Token.served_at - Token.created_at)).label("max_wait"),
        func.min(func.extract('epoch', Token.served_at - Token.created_at)).label("min_wait")
    ).where(Token.org_id.in_(org_ids), Token.status == TokenStatus.done)
    stmt = _apply_date_filter(stmt, start_date, end_date, tz)
    stmt = stmt.group_by(Token.org_id)
    
    res = await db.execute(stmt)
    branch_metrics = res.fetchall()
    
    tot_served = sum(r.served for r in branch_metrics)
    avg_wait = sum((r.avg_wait or 0) * r.served for r in branch_metrics) / tot_served if tot_served else 0
    max_wait = max((r.max_wait for r in branch_metrics if r.max_wait), default=0)
    min_wait = min((r.min_wait for r in branch_metrics if r.min_wait), default=0) if tot_served else 0
    
    overall = [
        {"Average Waiting Time": _format_time(avg_wait), "Maximum Waiting Time": _format_time(max_wait), "Minimum Waiting Time": _format_time(min_wait)}
    ]
    
    # Distribution
    dist_stmt = select(
        func.count().filter((func.extract('epoch', Token.served_at - Token.created_at) / 60) < 5).label("0-5"),
        func.count().filter(and_((func.extract('epoch', Token.served_at - Token.created_at) / 60) >= 5, (func.extract('epoch', Token.served_at - Token.created_at) / 60) < 10)).label("5-10"),
        func.count().filter(and_((func.extract('epoch', Token.served_at - Token.created_at) / 60) >= 10, (func.extract('epoch', Token.served_at - Token.created_at) / 60) < 20)).label("10-20"),
        func.count().filter(and_((func.extract('epoch', Token.served_at - Token.created_at) / 60) >= 20, (func.extract('epoch', Token.served_at - Token.created_at) / 60) < 30)).label("20-30"),
        func.count().filter((func.extract('epoch', Token.served_at - Token.created_at) / 60) >= 30).label("30+")
    ).where(Token.org_id.in_(org_ids), Token.status == TokenStatus.done)
    dist_stmt = _apply_date_filter(dist_stmt, start_date, end_date, tz)
    
    dist_res = await db.execute(dist_stmt)
    dist = dist_res.first()
    
    distribution = []
    if dist:
        total_d = tot_served or 1
        distribution = [
            {"Wait Time": "0-5 min", "Customers": dist[0], "% of Total": f"{round((dist[0]/total_d)*100,1)}%"},
            {"Wait Time": "5-10 min", "Customers": dist[1], "% of Total": f"{round((dist[1]/total_d)*100,1)}%"},
            {"Wait Time": "10-20 min", "Customers": dist[2], "% of Total": f"{round((dist[2]/total_d)*100,1)}%"},
            {"Wait Time": "20-30 min", "Customers": dist[3], "% of Total": f"{round((dist[3]/total_d)*100,1)}%"},
            {"Wait Time": "30+ min", "Customers": dist[4], "% of Total": f"{round((dist[4]/total_d)*100,1)}%"}
        ]
        
    branch_comp = []
    for r in branch_metrics:
        branch_comp.append({
            "Branch Name": org_name_map.get(r.org_id, "Unknown"),
            "Customers Served": r.served,
            "Average Wait": _format_time(r.avg_wait or 0),
            "Maximum Wait": _format_time(r.max_wait or 0),
            "_raw_wait": r.avg_wait or 0
        })
    branch_comp.sort(key=lambda x: x["_raw_wait"])
    
    for idx, b in enumerate(branch_comp, 1):
        b["Rank (Lowest Wait)"] = f"#{idx}"
        b.pop("_raw_wait")
        
    # Peak Analysis
    # Ensure correct time extraction according to timezone
    try:
        hour_expr = func.extract('hour', func.timezone(tz.key, Token.created_at))
        day_expr = func.date(func.timezone(tz.key, Token.created_at))
    except Exception:
        hour_expr = func.extract('hour', Token.created_at)
        day_expr = func.date(Token.created_at)
        
    peak_stmt = select(
        hour_expr.label("hr"),
        func.count(Token.id).label("count")
    ).where(Token.org_id.in_(org_ids), Token.status != TokenStatus.deleted)
    peak_stmt = _apply_date_filter(peak_stmt, start_date, end_date, tz)
    peak_stmt = peak_stmt.group_by("hr")
    
    peak_res = await db.execute(peak_stmt)
    hours = peak_res.fetchall()
    
    day_stmt = select(
        day_expr.label("dy"),
        func.count(Token.id).label("count")
    ).where(Token.org_id.in_(org_ids), Token.status != TokenStatus.deleted)
    day_stmt = _apply_date_filter(day_stmt, start_date, end_date, tz)
    day_stmt = day_stmt.group_by("dy")
    
    day_res = await db.execute(day_stmt)
    days = day_res.fetchall()
    
    peak_hour = max(hours, key=lambda x: x.count) if hours else None
    busy_day = max(days, key=lambda x: x.count) if days else None
    
    peak_analysis = []
    if peak_hour:
        h = int(peak_hour.hr)
        h_str = f"{h % 12 or 12}:00 {'AM' if h < 12 else 'PM'}"
        peak_analysis.append({"Metric": "Peak Hour", "Value": h_str, "Customers": peak_hour.count})
    if busy_day:
        peak_analysis.append({"Metric": "Busiest Day", "Value": str(busy_day.dy), "Customers": busy_day.count})
        
    insights = []
    if branch_comp:
        insights.append({"Observation": "Lowest Wait Time Branch", "Branch": branch_comp[0]["Branch Name"]})
        insights.append({"Observation": "Highest Wait Time Branch", "Branch": branch_comp[-1]["Branch Name"]})

    sections = [
        {"title": "Overall Waiting Metrics", "data": overall},
        {"title": "Waiting Time Distribution", "data": distribution},
        {"title": "Peak Analysis", "data": peak_analysis},
        {"title": "Key Insights", "data": insights},
        {"title": "Branch Comparison", "data": branch_comp}
    ]
    
    if format_type == "CSV":
        await _generate_csv(sections, file_path)
    else:
        await _generate_structured_excel(sections, file_path)


async def generate_export(job_id: uuid.UUID):
    from app.db.session import AsyncSessionLocal
    async with AsyncSessionLocal() as db:
        job = await db.get(ExportJob, job_id)
        if not job:
            return

        try:
            job.status = "processing"
            job.error_message = None
            await db.commit()

            timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
            filename = f"{job.report_type.replace(' ', '_')}_{timestamp}_{str(job.id)[:6]}"

            if job.report_type == "Customer Detailed Report":
                file_path = await _generate_customer_detailed_report(job, db, filename)
            else:
                fmt = job.format.upper()
                if fmt == "PDF":
                    fmt = "EXCEL"  # Structured single-sheet Excel output

                file_path = os.path.join(EXPORTS_DIR, f"{filename}.{'csv' if fmt == 'CSV' else 'xlsx'}")

                if job.report_type == "Executive Summary":
                    await _report_executive_summary(job, db, file_path, fmt)
                elif job.report_type == "Branch Performance Report":
                    await _report_branch_performance(job, db, file_path, fmt)
                elif job.report_type == "Staff Performance Report":
                    await _report_staff_performance(job, db, file_path, fmt)
                elif job.report_type == "Waiting Time Analysis":
                    await _report_waiting_time_analysis(job, db, file_path, fmt)
                else:
                    raise ValueError(f"Unknown report type: {job.report_type}")

                if not os.path.exists(file_path):
                    # Write a valid empty-state file if the report returned early with no branches
                    if fmt == "CSV":
                        with open(file_path, "w", newline="", encoding="utf-8") as ef:
                            csv.writer(ef).writerow(["Message"])
                            csv.writer(ef).writerow(["No matching records found."])
                    else:
                        wb = openpyxl.Workbook()
                        ws = wb.active
                        ws.append(["Message"])
                        ws.append(["No matching records found."])
                        wb.save(file_path)

            job.file_path = file_path
            job.status = "completed"
            job.completed_at = datetime.now(timezone.utc)
            await db.commit()

        except BaseException as e:
            is_cancelled = isinstance(e, asyncio.CancelledError)
            logger.exception("Export job %s failed", job_id)
            try:
                await db.rollback()
            except Exception:
                pass
            try:
                async with AsyncSessionLocal() as err_db:
                    err_job = await err_db.get(ExportJob, job_id)
                    if err_job:
                        err_job.status = "failed"
                        err_job.error_message = (
                            "Export was cancelled during server shutdown. Please request the export again."
                            if is_cancelled
                            else str(e)[:500]
                        )
                        err_job.completed_at = datetime.now(timezone.utc)
                        await err_db.commit()
            except Exception:
                logger.exception("Failed to record failure state for export job %s", job_id)
            if is_cancelled:
                raise

def _generate_pdf(df, file_path, title):
    from reportlab.lib.pagesizes import letter
    from reportlab.platypus import SimpleDocTemplate, Table, TableStyle, Paragraph
    from reportlab.lib.styles import getSampleStyleSheet
    from reportlab.lib import colors

    doc = SimpleDocTemplate(file_path, pagesize=letter)
    elements = []
    
    styles = getSampleStyleSheet()
    elements.append(Paragraph(title, styles['Title']))
    
    data = [df.columns[:,].values.astype(str).tolist()] + df.values.tolist()
    
    t = Table(data)
    t.setStyle(TableStyle([
        ('BACKGROUND', (0,0), (-1,0), colors.grey),
        ('TEXTCOLOR', (0,0), (-1,0), colors.whitesmoke),
        ('ALIGN', (0,0), (-1,-1), 'CENTER'),
        ('FONTNAME', (0,0), (-1,0), 'Helvetica-Bold'),
        ('BOTTOMPADDING', (0,0), (-1,0), 12),
        ('BACKGROUND', (0,1), (-1,-1), colors.beige),
        ('GRID', (0,0), (-1,-1), 1, colors.black)
    ]))
    
    elements.append(t)
    doc.build(elements)

# ── Customer Detailed Report Logic ──

def _csv_safe(val: object) -> object:
    """Prevent CSV/Excel formula injection while leaving legitimate +phone numbers untouched."""
    if not isinstance(val, str) or not val:
        return val
    if val[0] in ("=", "@", "\t", "\r"):
        return f"'{val}"
    if val[0] in ("+", "-") and not (val[0] == "+" and len(val) > 1 and val[1:].replace(" ", "").replace("-", "").isdigit()):
        return f"'{val}"
    return val


_CUSTOMER_REPORT_HEADERS = [
    "Branch",
    "Date",
    "Token Number",
    "Queue",
    "Department",
    "Floor",
    "Room No",
    "Service Line",
    "Customer Name",
    "Customer Phone",
    "MR No",
    "Pax",
    "Status",
    "Created At",
    "Served At",
    "Completed At",
    "Skipped At",
    "Recalled At",
    "Removed At",
    "Wait Time (mins)",
    "Serve Time (mins)",
    "Served By",
    "Completed By",
    "Operated By",
    "Removed By",
    "Call Method",
    "Entry Type",
    "Feedback Rating",
    "Timezone",
]


def _write_customer_excel_sync(
    file_path: str,
    report_title: str,
    summary_rows: list[tuple[str, object]],
    grouped_rows: dict[str, dict[str, dict[str, list[tuple]]]],
    col_widths: list[int],
) -> None:
    """Stream styled Excel report using write_only=True for constant memory & multi-second full-year speed."""
    wb = openpyxl.Workbook(write_only=True)
    ws = wb.create_sheet(title="Report")

    # Set pre-computed column widths BEFORE appending rows (required in write_only mode)
    for idx, max_len in enumerate(col_widths, 1):
        ws.column_dimensions[get_column_letter(idx)].width = min(max(max_len + 2, 10), 50)

    thin_side = Side(style="thin")
    thin_border = Border(left=thin_side, right=thin_side, top=thin_side, bottom=thin_side)
    title_font = Font(bold=True, size=16)
    sec_font = Font(bold=True, size=14)
    date_font = Font(bold=True, size=12)
    queue_font = Font(bold=True, size=11)
    bold_font = Font(bold=True)
    hdr_fill = PatternFill(start_color="F3F4F6", end_color="F3F4F6", fill_type="solid")

    def styled_cell(val: object, font: Optional[Font] = None, fill: Optional[PatternFill] = None, border: Optional[Border] = None):
        c = WriteOnlyCell(ws, value=val)
        if font is not None:
            c.font = font
        if fill is not None:
            c.fill = fill
        if border is not None:
            c.border = border
        return c

    # Report Title
    ws.append([styled_cell(report_title, font=title_font)])
    ws.append([])

    # Report Summary
    ws.append([styled_cell("Report Summary", font=sec_font)])
    ws.append([styled_cell("Metric", font=bold_font), styled_cell("Value", font=bold_font)])
    for metric, val in summary_rows:
        ws.append([metric, val])
    ws.append([])

    if not grouped_rows:
        ws.append(["No customer records found for the selected criteria."])
        wb.save(file_path)
        return

    # Pre-build reusable header cell descriptors per table block
    for branch, dates_map in grouped_rows.items():
        ws.append([styled_cell(f"BRANCH: {branch}", font=sec_font)])
        ws.append([])
        ws.append(["---"])

        for date_str, queues_map in dates_map.items():
            ws.append([styled_cell(f"DATE: {date_str}", font=date_font)])
            ws.append([])
            ws.append(["---"])

            for queue_name, rows in queues_map.items():
                ws.append([styled_cell(f"QUEUE: {queue_name}", font=queue_font)])
                ws.append([])
                ws.append([styled_cell(h, font=bold_font, fill=hdr_fill, border=thin_border) for h in _CUSTOMER_REPORT_HEADERS])

                # Apply cell borders on moderate datasets; stream raw values above 25k rows for peak speed
                apply_row_borders = len(rows) <= 25000
                if apply_row_borders:
                    for row_tuple in rows:
                        ws.append([styled_cell(v, border=thin_border) for v in row_tuple])
                else:
                    for row_tuple in rows:
                        ws.append(list(row_tuple))

                ws.append([])
                ws.append(["---"])
                ws.append([])

    wb.save(file_path)


def _write_customer_csv_sync(
    file_path: str,
    report_title: str,
    summary_rows: list[tuple[str, object]],
    grouped_rows: dict[str, dict[str, dict[str, list[tuple]]]],
) -> None:
    """Clean flat tabular CSV with no markdown markers so Excel/Sheets/pandas parse directly."""
    with open(file_path, "w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        if not grouped_rows:
            writer.writerow(["Metric", "Value"])
            for metric, val in summary_rows:
                writer.writerow([_csv_safe(metric), _csv_safe(val)])
            return

        writer.writerow(_CUSTOMER_REPORT_HEADERS)
        for branch in sorted(grouped_rows.keys()):
            dates_map = grouped_rows[branch]
            for date_str in sorted(dates_map.keys(), reverse=True):
                queues_map = dates_map[date_str]
                for queue_name in sorted(queues_map.keys()):
                    for row in queues_map[queue_name]:
                        writer.writerow([_csv_safe(v) for v in row])


def _write_customer_pdf_sync(
    file_path: str,
    report_title: str,
    summary_rows: list[tuple[str, object]],
    grouped_rows: dict[str, dict[str, dict[str, list[tuple]]]],
    total_rows: int,
) -> None:
    from reportlab.lib.pagesizes import landscape, A3
    from reportlab.platypus import SimpleDocTemplate, Table, TableStyle, Paragraph, Spacer
    from reportlab.lib.styles import getSampleStyleSheet
    from reportlab.lib import colors

    doc = SimpleDocTemplate(file_path, pagesize=landscape(A3), rightMargin=30, leftMargin=30, topMargin=30, bottomMargin=30)
    elements = []
    styles = getSampleStyleSheet()

    elements.append(Paragraph(report_title, styles["Title"]))
    elements.append(Spacer(1, 20))

    elements.append(Paragraph("Report Summary", styles["Heading2"]))
    sum_data = [["Metric", "Value"]] + [[str(m), str(v)] for m, v in summary_rows]
    sum_t = Table(sum_data)
    sum_t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#4f46e5")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.whitesmoke),
        ("ALIGN", (0, 0), (-1, -1), "LEFT"),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("BOTTOMPADDING", (0, 0), (-1, 0), 10),
        ("BACKGROUND", (0, 1), (-1, -1), colors.whitesmoke),
        ("GRID", (0, 0), (-1, -1), 1, colors.lightgrey),
    ]))
    elements.append(sum_t)
    elements.append(Spacer(1, 30))

    if not grouped_rows:
        elements.append(Paragraph("No customer records found for the selected criteria.", styles["Normal"]))
        doc.build(elements)
        return

    if total_rows > 1000:
        elements.append(Paragraph("Note: PDF output is limited to 1000 rows. Please export to Excel/CSV for the full dataset.", styles["Normal"]))
        elements.append(Spacer(1, 10))

    # Fit all columns cleanly on A3 landscape (usable width ~1130 pt) with wrapped Paragraph cells
    from xml.sax.saxutils import escape as xml_escape
    from reportlab.lib.styles import ParagraphStyle

    hdr_style = ParagraphStyle("PdfHdr", parent=styles["Normal"], fontName="Helvetica-Bold", fontSize=6, leading=7.5, textColor=colors.whitesmoke)
    cell_style = ParagraphStyle("PdfCell", parent=styles["Normal"], fontName="Helvetica", fontSize=5.5, leading=7, textColor=colors.HexColor("#111827"))
    pdf_headers = _CUSTOMER_REPORT_HEADERS[2:]
    col_widths = [1130.0 / len(pdf_headers)] * len(pdf_headers)

    emitted = 0
    cap_reached = False
    for branch in sorted(grouped_rows.keys()):
        if cap_reached:
            break
        for date_str in sorted(grouped_rows[branch].keys(), reverse=True):
            if cap_reached:
                break
            for queue_name in sorted(grouped_rows[branch][date_str].keys()):
                if emitted >= 1000:
                    cap_reached = True
                    break
                rows = grouped_rows[branch][date_str][queue_name]
                slice_rows = rows[: max(0, 1000 - emitted)]
                emitted += len(slice_rows)

                elements.append(Paragraph(f"Branch: {xml_escape(str(branch))}", styles["Heading3"]))
                elements.append(Paragraph(f"Date: {xml_escape(str(date_str))}", styles["Normal"]))
                elements.append(Paragraph(f"Queue: {xml_escape(str(queue_name))}", styles["Normal"]))
                elements.append(Spacer(1, 8))

                table_data = [[Paragraph(xml_escape(h), hdr_style) for h in pdf_headers]] + [
                    [Paragraph(xml_escape("" if v is None else str(v)), cell_style) for v in row[2:]]
                    for row in slice_rows
                ]
                t = Table(table_data, colWidths=col_widths, repeatRows=1)
                t.setStyle(TableStyle([
                    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#4b5563")),
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                    ("LEFTPADDING", (0, 0), (-1, -1), 3),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 3),
                    ("TOPPADDING", (0, 0), (-1, -1), 4),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                    ("BACKGROUND", (0, 1), (-1, -1), colors.white),
                    ("GRID", (0, 0), (-1, -1), 0.5, colors.lightgrey),
                ]))
                elements.append(t)
                elements.append(Spacer(1, 16))

    doc.build(elements)


async def _generate_customer_detailed_report(job: ExportJob, db: AsyncSession, filename: str) -> str:
    local_date_expr = func.date(func.timezone(func.coalesce(Organization.timezone, "Asia/Kolkata"), Token.created_at))
    date_col = func.coalesce(Session.session_date, local_date_expr)

    from sqlalchemy.orm import aliased
    from app.models.hospital import HospitalDepartment, HospitalFloor, TokenFeedback
    from app.core.constants import format_role_label
    CompletedByUser = aliased(User)

    stmt = (
        select(
            Organization.name.label("branch_name"),
            Organization.branch_type.label("branch_type"),
            Organization.timezone.label("branch_timezone"),
            date_col.label("date"),
            Queue.name.label("queue_name"),
            Queue.prefix.label("queue_prefix"),
            Queue.doctor_name.label("doctor_name"),
            Queue.room_number.label("room_number"),
            Queue.lane_config.label("lane_config"),
            HospitalDepartment.name.label("department_name"),
            HospitalFloor.name.label("floor_name"),
            TokenFeedback.rating.label("feedback_rating"),
            Token.token_number,
            Token.assigned_line,
            Token.customer_name,
            Token.customer_phone,
            Token.mr_number,
            Token.pax_count,
            Token.status,
            Token.created_at,
            Token.served_at,
            Token.completed_at,
            Token.called_via_invite,
            Token.served_by_id,
            Token.completed_by_id,
            Token.entry_type,
            Session.title.label("session_name"),
            User.first_name.label("staff_first"),
            User.last_name.label("staff_last"),
            User.email.label("staff_email"),
            User.role.label("staff_role"),
            CompletedByUser.first_name.label("completed_first"),
            CompletedByUser.last_name.label("completed_last"),
            CompletedByUser.email.label("completed_email"),
            CompletedByUser.role.label("completed_role"),
            Token.removed_by,
            Token.skipped_at,
            Token.recalled_at,
            Token.deleted_at,
        )
        .select_from(Token)
        .join(Organization, Token.org_id == Organization.id)
        .outerjoin(Session, Token.session_id == Session.id)
        .join(Queue, Token.queue_id == Queue.id)
        .outerjoin(HospitalDepartment, Queue.department_id == HospitalDepartment.id)
        .outerjoin(HospitalFloor, Queue.floor_id == HospitalFloor.id)
        .outerjoin(TokenFeedback, TokenFeedback.token_id == Token.id)
        .outerjoin(User, Token.served_by_id == User.id)
        .outerjoin(CompletedByUser, Token.completed_by_id == CompletedByUser.id)
        .where(Organization.parent_organization_id == job.parent_org_id)
    )

    filters = job.filters or {}

    # 1. Branch filter
    branch_ids = filters.get("branch_ids")
    if branch_ids:
        stmt = stmt.where(Organization.id.in_([uuid.UUID(b) for b in branch_ids]))

    # 2. Queue filter
    queue_names = filters.get("queue_names")
    if queue_names:
        stmt = stmt.where(Queue.name.in_(queue_names))

    # 3. Date Range
    date_range = filters.get("date_range", "All Time")
    start_date, end_date, tz = await _resolve_date_bounds(db, job)

    if start_date and end_date and date_range != "All Time":
        start_dt = datetime.combine(start_date, datetime.min.time()).replace(tzinfo=tz)
        end_dt = datetime.combine(end_date, datetime.max.time()).replace(tzinfo=tz)
        stmt = stmt.where(
            or_(
                and_(Token.created_at >= start_dt, Token.created_at <= end_dt),
                Session.session_date.between(start_date, end_date),
            )
        )

    stmt = stmt.order_by(
        Organization.name,
        date_col.desc(),
        Queue.name,
        Token.created_at,
    )

    parent_org = await db.scalar(select(ParentOrganization).where(ParentOrganization.id == job.parent_org_id))
    parent_org_name = parent_org.name if parent_org else "Parent Organization"
    report_title = f"{parent_org_name} Customer Report"

    # Stream rows in chunks of 2,000 from PostgreSQL so large full-year queries keep memory flat
    tz_cache: dict[str, ZoneInfo] = {}
    utc_tz = ZoneInfo("UTC")

    def fmt_local_time(dt_val: Optional[datetime], zinfo: ZoneInfo) -> str:
        if dt_val is None:
            return ""
        if dt_val.tzinfo is None:
            dt_val = dt_val.replace(tzinfo=utc_tz)
        return dt_val.astimezone(zinfo).strftime("%H:%M:%S")

    def fmt_local_date(dt_val: Optional[datetime], zinfo: ZoneInfo) -> str:
        if dt_val is None:
            return ""
        if dt_val.tzinfo is None:
            dt_val = dt_val.replace(tzinfo=utc_tz)
        return dt_val.astimezone(zinfo).strftime("%Y-%m-%d")

    grouped_rows: dict[str, dict[str, dict[str, list[tuple]]]] = {}
    col_widths = [len(h) for h in _CUSTOMER_REPORT_HEADERS]
    col_widths[0] = max(col_widths[0], min(len(report_title), 36))

    total_customers = 0
    total_wait_secs = 0.0
    wait_denom = 0
    total_serve_secs = 0.0
    serve_denom = 0
    served_count = 0
    cancelled_count = 0
    unique_branches: set[str] = set()
    unique_queues: set[str] = set()

    stream_result = await db.stream(stmt.execution_options(yield_per=2000))
    row_counter = 0
    async for chunk in stream_result.partitions(2000):
        for r in chunk:
            total_customers += 1
            row_counter += 1
            branch = r.branch_name or "Unknown"
            is_hospital_row = (getattr(r, "branch_type", None) == "hospital")
            branch_tz = r.branch_timezone or "Asia/Kolkata"
            zinfo = tz_cache.get(branch_tz)
            if zinfo is None:
                zinfo = safe_zoneinfo(branch_tz)
                tz_cache[branch_tz] = zinfo

            q_name = r.queue_name or ""
            unique_branches.add(branch)
            unique_queues.add(f"{branch}-{q_name}")

            status_str = r.status.value if hasattr(r.status, "value") else str(r.status)

            wait_mins = None
            if r.served_at and r.created_at:
                w_secs = (r.served_at - r.created_at).total_seconds()
                if w_secs >= 0:
                    wait_mins = round(w_secs / 60, 2)
                    if status_str == "done":
                        total_wait_secs += w_secs
                        wait_denom += 1

            serve_mins = None
            if status_str == "done" and r.completed_at and r.served_at:
                s_secs = (r.completed_at - r.served_at).total_seconds()
                if s_secs >= 0:
                    serve_mins = round(s_secs / 60, 2)
                    total_serve_secs += s_secs
                    serve_denom += 1

            if status_str == "done":
                served_count += 1
            elif status_str in ("skipped", "deleted"):
                cancelled_count += 1

            def _fmt_actor(first, last, role_val, email_val) -> str:
                full = f"{first or ''} {last or ''}".strip()
                if full:
                    return full
                if role_val:
                    return format_role_label(role_val, is_hospital=is_hospital_row)
                return email_val.split("@")[0] if email_val else ""

            acting_served = _fmt_actor(r.staff_first, r.staff_last, getattr(r, "staff_role", None), r.staff_email)
            acting_completed = _fmt_actor(r.completed_first, r.completed_last, getattr(r, "completed_role", None), r.completed_email)
            doc_label = (getattr(r, "doctor_name", None) or "").strip() if is_hospital_row else ""

            # Option A2: On Hospital branches, Served By / Completed By show the Doctor's name
            # while Operated By preserves the actual console user who clicked Call / Complete.
            served_by_display = (doc_label or acting_served) if (r.served_by_id or status_str in ("serving", "done")) else ""
            completed_by_display = (doc_label or acting_completed) if status_str == "done" else ""
            operated_by_display = acting_completed if (status_str == "done" and acting_completed) else acting_served

            pax_count_str = str(getattr(r, "pax_count", 1))

            if r.entry_type == "manual":
                entry_type_label = "Manual Entry"
            elif r.entry_type == "qr":
                entry_type_label = "QR Code"
            elif r.entry_type == "auto":
                entry_type_label = "Auto Assigned"
            elif r.entry_type == "appointment":
                entry_type_label = "Appointment"
            else:
                entry_type_label = r.entry_type or ""

            if r.removed_by == "customer":
                removed_by_label = "Customer"
            elif r.removed_by == "session_end":
                removed_by_label = "System (Session End)"
            elif r.removed_by == "appointment_cancelled":
                removed_by_label = "Appointment Cancelled"
            elif r.removed_by:
                removed_by_label = format_role_label(r.removed_by, is_hospital=is_hospital_row)
            else:
                removed_by_label = ""

            if status_str == "waiting" and not r.served_at:
                call_method_label = ""
            elif r.called_via_invite:
                call_method_label = "Invite by Number"
            else:
                call_method_label = "Call Next"

            token_display = f"{getattr(r, 'queue_prefix', '') or ''}{r.token_number}"
            local_date = str(r.date) if r.date else fmt_local_date(r.created_at, zinfo)

            service_line_display = ""
            if r.assigned_line is not None:
                lc_list = getattr(r, "lane_config", None)
                matched_label = None
                if isinstance(lc_list, list):
                    for lc_item in lc_list:
                        if isinstance(lc_item, dict) and lc_item.get("line_number") == r.assigned_line:
                            raw_lbl = str(lc_item.get("label") or "").strip()
                            if raw_lbl:
                                matched_label = raw_lbl
                            break
                service_line_display = matched_label or r.assigned_line

            row_tuple = (
                branch,
                local_date,
                token_display,
                q_name,
                getattr(r, "department_name", None) or "",
                getattr(r, "floor_name", None) or "",
                getattr(r, "room_number", None) or "",
                service_line_display,
                r.customer_name or "",
                r.customer_phone or "",
                getattr(r, "mr_number", None) or "",
                pax_count_str,
                status_str.title(),
                fmt_local_time(r.created_at, zinfo),
                fmt_local_time(r.served_at, zinfo),
                fmt_local_time(r.completed_at, zinfo),
                fmt_local_time(r.skipped_at, zinfo),
                fmt_local_time(r.recalled_at, zinfo),
                fmt_local_time(r.deleted_at, zinfo),
                wait_mins if wait_mins is not None else "",
                serve_mins if status_str == "done" and serve_mins is not None else "",
                served_by_display,
                completed_by_display,
                operated_by_display,
                removed_by_label,
                call_method_label,
                entry_type_label,
                getattr(r, "feedback_rating", None) or "",
                branch_tz,
            )

            # Sample column widths on first 500 rows for instant O(1) width estimation
            if row_counter <= 500:
                for c_idx, val in enumerate(row_tuple):
                    if val != "" and val is not None:
                        s_len = len(str(val))
                        if s_len > col_widths[c_idx]:
                            col_widths[c_idx] = s_len

            b_map = grouped_rows.setdefault(branch, {})
            d_map = b_map.setdefault(local_date, {})
            d_map.setdefault(q_name, []).append(row_tuple)

        await asyncio.sleep(0)

    avg_wait = round(total_wait_secs / wait_denom / 60, 2) if wait_denom > 0 else 0
    avg_serve = round(total_serve_secs / serve_denom / 60, 2) if serve_denom > 0 else 0

    summary_rows: list[tuple[str, object]] = [
        ("Total Branches", len(unique_branches)),
        ("Total Queues", len(unique_queues)),
        ("Total Customers", total_customers),
        ("Total Served", served_count),
        ("Total Cancelled / Deleted", cancelled_count),
        ("Average Wait Time (Mins)", avg_wait),
        ("Average Service Time (Mins)", avg_serve),
    ]

    fmt_upper = job.format.upper()
    if fmt_upper == "EXCEL":
        file_path = os.path.join(EXPORTS_DIR, f"{filename}.xlsx")
        await asyncio.to_thread(_write_customer_excel_sync, file_path, report_title, summary_rows, grouped_rows, col_widths)
        return file_path
    elif fmt_upper == "CSV":
        file_path = os.path.join(EXPORTS_DIR, f"{filename}.csv")
        await asyncio.to_thread(_write_customer_csv_sync, file_path, report_title, summary_rows, grouped_rows)
        return file_path
    elif fmt_upper == "PDF":
        file_path = os.path.join(EXPORTS_DIR, f"{filename}.pdf")
        await asyncio.to_thread(_write_customer_pdf_sync, file_path, report_title, summary_rows, grouped_rows, total_customers)
        return file_path
    else:
        raise ValueError(f"Unsupported format {job.format}")
