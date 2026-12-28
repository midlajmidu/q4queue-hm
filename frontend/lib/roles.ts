/**
 * Shared role hierarchy helpers for branch-scoped permissions.
 *
 * DB users.role hierarchy:
 * - Hospital branches:        admin / branch_admin -> hospital_staff (UI: "Staff") -> doctor (UI: "Doctor")
 * - Standard / Dine branches: admin / branch_admin -> head_staff (UI: "Head Staff") -> staff (UI: "Staff")
 *
 * Tier-2 managers (hospital_staff / head_staff) have full branch access equal to admin
 * EXCEPT creating, editing, deactivating, deleting, or restoring other Tier-2 manager accounts.
 */

export type BranchRole =
    | "admin"
    | "branch_admin"
    | "head_staff"
    | "hospital_staff"
    | "staff"
    | "doctor"
    | "organization_admin"
    | "super_admin";

export function isBranchAdmin(role?: string | null): boolean {
    return role === "admin" || role === "branch_admin";
}

/** True for Tier-2 managers (hospital_staff on Hospital, head_staff on Standard/Dine). */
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

/** True for any branch-scoped member (admin, Tier-2 manager, staff, or doctor). */
export function isBranchMember(role?: string | null): boolean {
    return (
        role === "admin" ||
        role === "branch_admin" ||
        role === "head_staff" ||
        role === "hospital_staff" ||
        role === "staff" ||
        role === "doctor"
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

/** True for restricted Tier-3 users (doctor on Hospital, staff on Standard/Dine). */
export function isRestrictedStaff(role?: string | null): boolean {
    return role === "staff" || role === "doctor";
}

export function getRoleBadgeLabel(role?: string | null, isHospital = false): string {
    if (role === "admin" || role === "branch_admin") return "Admin";
    if (role === "hospital_staff") return "Staff";
    if (role === "doctor") return "Doctor";
    if (role === "head_staff") return isHospital ? "Staff" : "Head Staff";
    if (role === "staff") return isHospital ? "Doctor" : "Staff";
    if (role === "organization_admin") return "Org Admin";
    if (role === "super_admin") return "Super Admin";
    return "User";
}
