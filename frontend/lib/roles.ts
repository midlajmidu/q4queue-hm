/**
 * Shared role hierarchy helpers for branch-scoped permissions.
 *
 * DB users.role hierarchy:
 * - Hospital branches:               admin / branch_admin -> hospital_staff (UI: "Staff") -> doctor (UI: "Doctor")
 * - Counter System branches:         admin / branch_admin -> counter_staff (UI: "Counter Staff")
 * - Standard / Dine / General:       admin / branch_admin -> staff (UI: "Staff")
 */

export type BranchRole =
    | "admin"
    | "branch_admin"
    | "head_staff"
    | "hospital_staff"
    | "staff"
    | "doctor"
    | "counter_staff"
    | "organization_admin"
    | "super_admin";

export function isBranchAdmin(role?: string | null): boolean {
    return role === "admin" || role === "branch_admin";
}

/** True for Tier-2 managers (hospital_staff on Hospital; legacy head_staff). */
export function isHeadStaff(role?: string | null): boolean {
    return role === "head_staff" || role === "hospital_staff";
}

/** True for branch admins AND Tier-2 managers (full branch management parity). */
export function isBranchManager(role?: string | null): boolean {
    return (
        role === "admin" ||
        role === "branch_admin" ||
        role === "head_staff" ||
        role === "hospital_staff"
    );
}

/** True for any branch-scoped member (admin, Tier-2 manager, staff, doctor, or counter_staff). */
export function isBranchMember(role?: string | null): boolean {
    return (
        role === "admin" ||
        role === "branch_admin" ||
        role === "head_staff" ||
        role === "hospital_staff" ||
        role === "staff" ||
        role === "doctor" ||
        role === "counter_staff"
    );
}

/** True ONLY for callers allowed to create, edit, or delete Tier-2 manager accounts. */
export function canManageHeadStaff(role?: string | null): boolean {
    return (
        role === "admin" ||
        role === "branch_admin" ||
        role === "organization_admin" ||
        role === "super_admin"
    );
}

/** True for restricted Tier-3 users (doctor on Hospital, counter_staff on Counter System, staff otherwise). */
export function isRestrictedStaff(role?: string | null): boolean {
    return role === "staff" || role === "doctor" || role === "counter_staff";
}

export function getRoleBadgeLabel(role?: string | null, isHospital = false): string {
    if (role === "admin" || role === "branch_admin") return "Admin";
    if (role === "hospital_staff") return "Staff";
    if (role === "doctor") return "Doctor";
    if (role === "counter_staff") return "Counter Staff";
    if (role === "head_staff") return isHospital ? "Staff" : "Head Staff";
    if (role === "staff") return isHospital ? "Doctor" : "Staff";
    if (role === "organization_admin") return "Org Admin";
    if (role === "super_admin") return "Super Admin";
    return "User";
}
