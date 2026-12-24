"""
app/core/constants.py
Shared domain constants across endpoints and services.
"""

BRANCH_TYPES: tuple[str, ...] = ("standard", "dine", "hospital")

DEFAULT_HOSPITAL_SETTINGS: dict = {
    "show_mr_no_on_display": False,
    "mask_mr_no_on_display": True,
    "show_patient_name_on_display": True,
    "mask_patient_name_on_display": False,
    "display_rotate_seconds": 10,
    "show_qr_on_display": True,
    "enable_feedback_rating": True,
}

DEFAULT_APPOINTMENT_SETTINGS: dict = {
    "appointment_enabled": True,
    "slot_duration": 15,
    "slot_capacity": 1,
    "advance_booking_days": 14,
    "min_lead_time_mins": 60,
    "approval_mode": "instant",
}

DEFAULT_FEEDBACK_TAGS: tuple[str, ...] = (
    "Quick",
    "Friendly",
    "Clear Guidance",
    "Long Wait",
    "Clean Facility",
)

DOCTOR_STATUSES: tuple[str, ...] = (
    "available",
    "in_consultation",
    "on_break",
    "emergency_away",
    "ended",
)


def normalize_hospital_settings(raw: dict | None) -> dict:
    """Merge persisted hospital_settings JSON with safe privacy-first defaults."""
    merged = dict(DEFAULT_HOSPITAL_SETTINGS)
    if isinstance(raw, dict):
        for key in DEFAULT_HOSPITAL_SETTINGS:
            if key in raw and raw[key] is not None:
                merged[key] = raw[key]
    try:
        rot = int(merged.get("display_rotate_seconds", 10))
    except (TypeError, ValueError):
        rot = 10
    merged["display_rotate_seconds"] = max(4, min(120, rot))
    merged["show_mr_no_on_display"] = bool(merged.get("show_mr_no_on_display", False))
    merged["mask_mr_no_on_display"] = bool(merged.get("mask_mr_no_on_display", True))
    merged["show_patient_name_on_display"] = bool(merged.get("show_patient_name_on_display", True))
    merged["mask_patient_name_on_display"] = bool(merged.get("mask_patient_name_on_display", False))
    merged["show_qr_on_display"] = bool(merged.get("show_qr_on_display", True))
    merged["enable_feedback_rating"] = bool(merged.get("enable_feedback_rating", True))
    return merged


def normalize_appointment_defaults(raw: dict | None) -> dict:
    """Normalize branch-wide default appointment settings stored on Organization JSON."""
    merged = dict(DEFAULT_APPOINTMENT_SETTINGS)
    if isinstance(raw, dict):
        for key in DEFAULT_APPOINTMENT_SETTINGS:
            if key in raw and raw[key] is not None:
                merged[key] = raw[key]
    merged["appointment_enabled"] = bool(merged.get("appointment_enabled", True))
    try:
        merged["slot_duration"] = max(5, min(1440, int(merged.get("slot_duration", 15))))
    except (TypeError, ValueError):
        merged["slot_duration"] = 15
    try:
        merged["slot_capacity"] = max(1, min(500, int(merged.get("slot_capacity", 1))))
    except (TypeError, ValueError):
        merged["slot_capacity"] = 1
    try:
        merged["advance_booking_days"] = max(1, min(365, int(merged.get("advance_booking_days", 14))))
    except (TypeError, ValueError):
        merged["advance_booking_days"] = 14
    try:
        merged["min_lead_time_mins"] = max(0, min(10080, int(merged.get("min_lead_time_mins", 60))))
    except (TypeError, ValueError):
        merged["min_lead_time_mins"] = 60
    mode = str(merged.get("approval_mode", "instant")).strip().lower()
    if mode == "manual":
        mode = "requires_approval"
    merged["approval_mode"] = mode if mode in ("instant", "requires_approval") else "instant"
    return merged


def format_patient_name_for_display(name: str | None, *, show: bool, mask: bool) -> str | None:
    """Format a patient name for TV display according to branch privacy settings."""
    if not show or not name:
        return None
    cleaned = " ".join(str(name).split())
    if not cleaned:
        return None
    if not mask:
        return cleaned
    parts = cleaned.split(" ")
    if len(parts) == 1:
        return f"{parts[0][0]}•" if len(parts[0]) <= 2 else f"{parts[0][:2]}{'•' * min(3, len(parts[0]) - 2)}"
    return f"{parts[0]} {parts[-1][0].upper()}."


def mask_mr_number(mr_number: str | None, *, show: bool, mask: bool) -> str | None:
    """Format an MR Number for TV display according to branch privacy settings."""
    if not show or not mr_number:
        return None
    cleaned = mr_number.strip()
    if not cleaned:
        return None
    if not mask:
        return cleaned
    if len(cleaned) <= 3:
        return "•" * len(cleaned)
    return f"••••{cleaned[-3:]}"
