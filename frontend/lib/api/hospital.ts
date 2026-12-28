/**
 * lib/api/hospital.ts
 * Domain API: hospital operating mode configuration, doctor metadata,
 * Master Lobby QR / Kiosk directory, aggregated TV displays, and feedback.
 */

import { request } from "./client";
import type {
    DoctorStatus,
    FeedbackSummary,
    HospitalDepartment,
    HospitalDisplayResponse,
    HospitalFloor,
    HospitalPublicDirectory,
    HospitalSettings,
    HospitalSettingsResponse,
    JoinRequest,
    JoinResponse,
    NotifyDoctorResponse,
    TokenFeedbackSubmitResponse,
} from "@/types/api";

export const hospitalApi = {
    // ── Departments ──────────────────────────────────────────────
    listDepartments(includeInactive = false): Promise<HospitalDepartment[]> {
        const qs = includeInactive ? "?include_inactive=true" : "";
        return request<HospitalDepartment[]>(`/hospital/departments${qs}`);
    },

    createDepartment(data: { name: string; code?: string | null; sort_order?: number }): Promise<HospitalDepartment> {
        return request<HospitalDepartment>("/hospital/departments", {
            method: "POST",
            body: JSON.stringify(data),
        });
    },

    updateDepartment(
        deptId: string,
        data: { name?: string; code?: string | null; sort_order?: number; is_active?: boolean }
    ): Promise<HospitalDepartment> {
        return request<HospitalDepartment>(`/hospital/departments/${deptId}`, {
            method: "PATCH",
            body: JSON.stringify(data),
        });
    },

    deleteDepartment(deptId: string): Promise<{ deleted: boolean; id: string }> {
        return request<{ deleted: boolean; id: string }>(`/hospital/departments/${deptId}`, {
            method: "DELETE",
        });
    },

    // ── Floors ───────────────────────────────────────────────────
    listFloors(includeInactive = false): Promise<HospitalFloor[]> {
        const qs = includeInactive ? "?include_inactive=true" : "";
        return request<HospitalFloor[]>(`/hospital/floors${qs}`);
    },

    createFloor(data: { name: string; level?: number | null }): Promise<HospitalFloor> {
        return request<HospitalFloor>("/hospital/floors", {
            method: "POST",
            body: JSON.stringify(data),
        });
    },

    updateFloor(
        floorId: string,
        data: { name?: string; level?: number | null; is_active?: boolean }
    ): Promise<HospitalFloor> {
        return request<HospitalFloor>(`/hospital/floors/${floorId}`, {
            method: "PATCH",
            body: JSON.stringify(data),
        });
    },

    deleteFloor(floorId: string): Promise<{ deleted: boolean; id: string }> {
        return request<{ deleted: boolean; id: string }>(`/hospital/floors/${floorId}`, {
            method: "DELETE",
        });
    },

    // ── Hospital Settings ────────────────────────────────────────
    getHospitalSettings(): Promise<HospitalSettingsResponse> {
        return request<HospitalSettingsResponse>("/hospital/settings");
    },

    updateHospitalSettings(data: Partial<HospitalSettings>): Promise<HospitalSettingsResponse> {
        return request<HospitalSettingsResponse>("/hospital/settings", {
            method: "PATCH",
            body: JSON.stringify(data),
        });
    },

    // ── Doctor Metadata, Photo & Manual Email ────────────────────
    notifyDoctor(queueId: string, email?: string): Promise<NotifyDoctorResponse> {
        return request<NotifyDoctorResponse>(`/hospital/queues/${queueId}/notify-doctor`, {
            method: "POST",
            body: JSON.stringify(email ? { email } : {}),
        });
    },

    uploadDoctorPhoto(queueId: string, file: File): Promise<{ doctor_photo_url: string }> {
        const formData = new FormData();
        formData.append("file", file);
        return request<{ doctor_photo_url: string }>(`/hospital/queues/${queueId}/doctor-photo`, {
            method: "POST",
            body: formData,
        });
    },

    updateDoctorStatus(
        queueId: string,
        doctorStatus: DoctorStatus
    ): Promise<{ queue_id: string; doctor_status: DoctorStatus }> {
        return request<{ queue_id: string; doctor_status: DoctorStatus }>(
            `/hospital/queues/${queueId}/doctor-status`,
            {
                method: "PATCH",
                body: JSON.stringify({ doctor_status: doctorStatus }),
            }
        );
    },

    // ── Master Lobby QR / Kiosk & Aggregated TV Displays ─────────
    getPublicHospitalDirectory(branchSlug: string): Promise<HospitalPublicDirectory> {
        return request<HospitalPublicDirectory>(`/hospital/public/${encodeURIComponent(branchSlug)}`);
    },

    joinHospitalLobby(
        branchSlug: string,
        queueId: string,
        data: JoinRequest,
        isKiosk = false
    ): Promise<JoinResponse> {
        const qs = isKiosk ? "?kiosk=true" : "";
        return request<JoinResponse>(
            `/hospital/public/${encodeURIComponent(branchSlug)}/join/${encodeURIComponent(queueId)}${qs}`,
            {
                method: "POST",
                body: JSON.stringify(data),
            }
        );
    },

    getHospitalDisplay(
        branchSlug: string,
        params?: { floor_id?: string | null; department_id?: string | null }
    ): Promise<HospitalDisplayResponse> {
        const qs = new URLSearchParams();
        if (params?.floor_id) qs.set("floor_id", params.floor_id);
        if (params?.department_id) qs.set("department_id", params.department_id);
        const query = qs.toString();
        return request<HospitalDisplayResponse>(
            `/hospital/display/${encodeURIComponent(branchSlug)}${query ? `?${query}` : ""}`
        );
    },

    checkQueueDisplayAccess(queueId: string): Promise<{ allowed: boolean }> {
        return request<{ allowed: boolean }>(`/hospital/queues/${queueId}/display-access`);
    },

    checkHospitalDisplayAccess(
        branchSlug: string,
        params?: { department_id?: string | null; floor_id?: string | null }
    ): Promise<{ allowed: boolean }> {
        const qs = new URLSearchParams();
        if (params?.department_id) qs.set("department_id", params.department_id);
        if (params?.floor_id) qs.set("floor_id", params.floor_id);
        const query = qs.toString();
        return request<{ allowed: boolean }>(
            `/hospital/display/${encodeURIComponent(branchSlug)}/access${query ? `?${query}` : ""}`
        );
    },

    // ── Post-Visit Feedback ──────────────────────────────────────
    getFeedbackSummary(queueId?: string): Promise<FeedbackSummary> {
        const qs = queueId ? `?queue_id=${encodeURIComponent(queueId)}` : "";
        return request<FeedbackSummary>(`/hospital/feedback/summary${qs}`);
    },

    submitTokenFeedback(
        trackingId: string,
        data: { rating: number; tags?: string[]; comment?: string }
    ): Promise<TokenFeedbackSubmitResponse> {
        return request<TokenFeedbackSubmitResponse>(`/track/${encodeURIComponent(trackingId)}/feedback`, {
            method: "POST",
            body: JSON.stringify(data),
        });
    },
};
