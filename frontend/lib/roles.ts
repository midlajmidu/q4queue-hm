/**
 * Shared role hierarchy helpers for branch-scoped permissions.
 *
 * Hierarchy: admin / branch_admin -> head_staff -> staff
 * - head_staff has full branch access equal to admin EXCEPT creating/managing other head_staff.
 */

export type BranchRole = "admin" | "branch_admin" | "head_staff" | "staff" | "organization_admin" | "super_admin";

export function isBranchAdmin(role?: string | null): boolean {
    return role === "admin" || role === "branch_admin";
}

export function isHeadStaff(role?: string | null): boolean {
    return role === "head_staff";
}

/** True for branch admins AND head staff (full branch management parity). */
export function isBranchManager(role?: string | null): boolean {
    return role === "admin" || role === "branch_admin" || role === "head_staff";
}

/** True ONLY for callers allowed to create, edit, or delete head_staff accounts. */
export function canManageHeadStaff(role?: string | null): boolean {
    return (
        role === "admin" ||
        role === "branch_admin" ||
        role === "organization_admin" ||
        role === "super_admin"
    );
}

/** True for regular restricted staff (scoped to assigned queues in hospital branches). */
export function isRestrictedStaff(role?: string | null): boolean {
    return role === "staff";
}

export function getRoleBadgeLabel(role?: string | null): string {
    if (role === "admin" || role === "branch_admin") return "Admin";
    if (role === "head_staff") return "Head Staff";
    if (role === "organization_admin") return "Org Admin";
    if (role === "super_admin") return "Super Admin";
    return "Staff";
}
