"""
app/core/constants.py
Shared domain constants across endpoints and services.
"""

BRANCH_TYPES: tuple[str, ...] = ("standard", "dine", "hospital")

DEFAULT_HOSPITAL_SETTINGS: dict = {
    "show_mr_no_on_display": False,
    "mask_mr_no_on_display": True,
    "display_rotate_seconds": 10,
    "show_qr_on_display": True,
    "enable_feedback_rating": True,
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
    merged["show_qr_on_display"] = bool(merged.get("show_qr_on_display", True))
    merged["enable_feedback_rating"] = bool(merged.get("enable_feedback_rating", True))
    return merged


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
