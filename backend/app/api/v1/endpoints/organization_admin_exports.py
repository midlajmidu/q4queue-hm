import uuid
import os
from typing import List
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select

from app.core.deps import get_db, require_organization_admin
from app.models.user import User
from app.models.export_job import ExportJob
from app.schemas.organization_export import ExportRequest, ExportResponse
from app.services.export_generator import launch_export_task, reap_stale_export_jobs
from app.audit.service import record_event
from app.middleware.rate_limiter import api_rate_limit

router = APIRouter()

_MIME_BY_EXT = {
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".csv": "text/csv; charset=utf-8",
    ".pdf": "application/pdf",
}

_ALLOWED_REPORT_TYPES = {
    "Customer Detailed Report",
    "Executive Summary",
    "Branch Performance Report",
    "Staff Performance Report",
    "Waiting Time Analysis",
}
_ALLOWED_FORMATS = {"EXCEL", "CSV", "PDF"}


@router.post("/exports", response_model=ExportResponse, dependencies=[Depends(api_rate_limit)])
async def request_export(
    request: ExportRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_organization_admin()),
):
    if not current_user.parent_organization_id:
        raise HTTPException(status_code=400, detail="User not part of a parent organization")
    if request.report_type not in _ALLOWED_REPORT_TYPES:
        raise HTTPException(status_code=400, detail="Unsupported report type")
    if request.format.upper() not in _ALLOWED_FORMATS:
        raise HTTPException(status_code=400, detail="Unsupported export format")
    if request.date_range == "Custom Date Range" and request.custom_start_date and request.custom_end_date:
        if request.custom_start_date > request.custom_end_date:
            raise HTTPException(status_code=400, detail="Start date cannot be after end date")

    # Verify requested branch_ids belong to this parent organization (prevents cross-tenant leak)
    validated_branch_ids = None
    if request.branch_ids:
        from app.models.organization import Organization
        res_orgs = await db.execute(
            select(Organization.id).where(
                Organization.parent_organization_id == current_user.parent_organization_id,
                Organization.id.in_(request.branch_ids),
            )
        )
        found = {row[0] for row in res_orgs.all()}
        if len(found) != len(set(request.branch_ids)):
            raise HTTPException(status_code=403, detail="One or more branches do not belong to your organization")
        validated_branch_ids = [str(b) for b in found]

    await reap_stale_export_jobs(db, parent_org_id=current_user.parent_organization_id)
        
    job = ExportJob(
        parent_org_id=current_user.parent_organization_id,
        requested_by=current_user.id,
        report_type=request.report_type,
        format=request.format.upper(),
        filters={
            "date_range": request.date_range,
            "custom_start_date": request.custom_start_date,
            "custom_end_date": request.custom_end_date,
            "branch_ids": validated_branch_ids,
            "queue_names": request.queue_names
        }
    )
    db.add(job)
    await db.commit()
    await db.refresh(job)
    
    await record_event(
        event_type="ORG_EXPORT_TRIGGERED",
        user_id=current_user.id,
        parent_org_id=current_user.parent_organization_id,
        details={"job_id": str(job.id), "report_type": request.report_type, "format": request.format}
    )
    
    # Spawn tracked background asyncio task (offloads heavy file I/O to worker thread)
    launch_export_task(job.id)
    
    return job

@router.get("/exports", response_model=List[ExportResponse])
async def list_exports(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_organization_admin()),
):
    if not current_user.parent_organization_id:
        raise HTTPException(status_code=400, detail="User not part of a parent organization")

    # Auto-recover any orphaned pending/processing jobs left behind by timeouts or restarts
    await reap_stale_export_jobs(db, parent_org_id=current_user.parent_organization_id)
        
    res = await db.execute(
        select(ExportJob)
        .where(ExportJob.parent_org_id == current_user.parent_organization_id)
        .order_by(ExportJob.created_at.desc())
    )
    return res.scalars().all()

@router.get("/exports/{job_id}/download", dependencies=[Depends(api_rate_limit)])
async def download_export(
    job_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_organization_admin()),
):
    job = await db.get(ExportJob, job_id)
    if not job or job.parent_org_id != current_user.parent_organization_id:
        raise HTTPException(status_code=404, detail="Job not found")
        
    if job.status != "completed" or not job.file_path:
        raise HTTPException(status_code=400, detail="File is not ready for download")
        
    real_path = os.path.realpath(job.file_path)
    from app.services.export_generator import EXPORTS_DIR
    if not real_path.startswith(os.path.realpath(EXPORTS_DIR) + os.sep):
        raise HTTPException(status_code=403, detail="Invalid export file path")
    if not os.path.exists(real_path):
        raise HTTPException(status_code=404, detail="File missing on server")
        
    filename = os.path.basename(real_path)
    ext = os.path.splitext(filename)[1].lower()
    return FileResponse(
        path=job.file_path,
        filename=filename,
        media_type=_MIME_BY_EXT.get(ext, "application/octet-stream"),
    )
