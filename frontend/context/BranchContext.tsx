"use client";

import React, { createContext, useContext, useEffect, useState, useCallback } from "react";
import { useParams } from "next/navigation";
import { api } from "@/lib/api";
import type {
    BranchType,
    HospitalDepartment,
    HospitalFloor,
    HospitalSettings,
    OrganizationSettingsResponse,
} from "@/types/api";

interface BranchContextType {
    settings: OrganizationSettingsResponse | null;
    hasAppointmentFeature: boolean;
    is3DViewEnabled: boolean;
    branchType: BranchType;
    isHospital: boolean;
    isGeneral: boolean;
    isCounterSystem: boolean;
    departments: HospitalDepartment[];
    floors: HospitalFloor[];
    hospitalSettings: HospitalSettings | null;
    timezone: string;
    loading: boolean;
    refreshSettings: () => Promise<void>;
    refreshHospitalConfig: () => Promise<void>;
}

export const BranchContext = createContext<BranchContextType>({
    settings: null,
    hasAppointmentFeature: false,
    is3DViewEnabled: true,
    branchType: "standard",
    isHospital: false,
    isGeneral: false,
    isCounterSystem: false,
    departments: [],
    floors: [],
    hospitalSettings: null,
    timezone: "Asia/Kolkata",
    loading: true,
    refreshSettings: async () => {},
    refreshHospitalConfig: async () => {},
});

function parseBranchType(raw?: string | null): BranchType | null {
    if (
        raw === "dine" ||
        raw === "standard" ||
        raw === "hospital" ||
        raw === "general" ||
        raw === "counter_system"
    ) {
        return raw;
    }
    return null;
}

export function BranchProvider({ children }: { children: React.ReactNode }) {
    const params = useParams();
    const orgSlug = (params?.orgSlug as string) || "";

    const [settings, setSettings] = useState<OrganizationSettingsResponse | null>(() => {
        if (typeof window !== "undefined") {
            try {
                const targetSlug = orgSlug || (() => {
                    const userStr = localStorage.getItem("user");
                    return userStr ? JSON.parse(userStr)?.org_slug : "";
                })();
                if (targetSlug) {
                    const cached = sessionStorage.getItem(`org_settings_${targetSlug}`);
                    if (cached) return JSON.parse(cached) as OrganizationSettingsResponse;
                }
            } catch {}
        }
        return null;
    });

    const [cachedBranchType, setCachedBranchType] = useState<BranchType | null>(() => {
        if (typeof window !== "undefined") {
            try {
                const targetSlug = orgSlug || (() => {
                    const userStr = localStorage.getItem("user");
                    return userStr ? JSON.parse(userStr)?.org_slug : "";
                })();
                if (targetSlug) {
                    const cached = sessionStorage.getItem(`org_branch_type_${targetSlug}`);
                    return parseBranchType(cached);
                }
            } catch {}
        }
        return null;
    });

    const [departments, setDepartments] = useState<HospitalDepartment[]>([]);
    const [floors, setFloors] = useState<HospitalFloor[]>([]);
    const [hospitalSettings, setHospitalSettings] = useState<HospitalSettings | null>(
        settings?.hospital_settings ?? null
    );
    const [loading, setLoading] = useState(() => !(settings || cachedBranchType));

    const refreshHospitalConfig = useCallback(async () => {
        try {
            const [depts, fls, hCfg] = await Promise.all([
                api.listDepartments().catch(() => [] as HospitalDepartment[]),
                api.listFloors().catch(() => [] as HospitalFloor[]),
                api.getHospitalSettings().catch(() => null),
            ]);
            setDepartments(depts);
            setFloors(fls);
            if (hCfg?.hospital_settings) {
                setHospitalSettings(hCfg.hospital_settings);
            }
        } catch {
            // Keep existing fallback
        }
    }, []);

    const refreshSettings = useCallback(async () => {
        try {
            const s = await api.getOrganizationSettings();
            setSettings(s);
            if (s?.hospital_settings) {
                setHospitalSettings(s.hospital_settings);
            }
            if (typeof window !== "undefined" && s) {
                try {
                    const targetSlug = orgSlug || (() => {
                        const userStr = localStorage.getItem("user");
                        return userStr ? JSON.parse(userStr)?.org_slug : "";
                    })();
                    if (targetSlug) {
                        sessionStorage.setItem(`org_settings_${targetSlug}`, JSON.stringify(s));
                        const parsed = parseBranchType(s.branch_type);
                        if (parsed) {
                            sessionStorage.setItem(`org_branch_type_${targetSlug}`, parsed);
                            setCachedBranchType(parsed);
                        }
                    }
                } catch {}
            }
            if (s?.branch_type === "hospital") {
                await refreshHospitalConfig();
            } else {
                setDepartments([]);
                setFloors([]);
            }
        } catch {
            // Keep existing fallback
        } finally {
            setLoading(false);
        }
    }, [orgSlug, refreshHospitalConfig]);

    useEffect(() => {
        refreshSettings();
    }, [refreshSettings]);

    const branchType: BranchType =
        parseBranchType(settings?.branch_type) || cachedBranchType || "standard";
    const isHospital = branchType === "hospital";
    const isGeneral = branchType === "general";
    const isCounterSystem = branchType === "counter_system";
    const hasAppointmentFeature = isHospital || Boolean(settings?.appointment_feature_enabled);
    const is3DViewEnabled = (isHospital || isGeneral || isCounterSystem) ? false : (settings?.dine_3d_view_enabled ?? true);
    const timezone = settings?.timezone || "Asia/Kolkata";

    return (
        <BranchContext.Provider
            value={{
                settings,
                hasAppointmentFeature,
                is3DViewEnabled,
                branchType,
                isHospital,
                isGeneral,
                isCounterSystem,
                departments,
                floors,
                hospitalSettings,
                timezone,
                loading,
                refreshSettings,
                refreshHospitalConfig,
            }}
        >
            {children}
        </BranchContext.Provider>
    );
}

export function useBranch() {
    return useContext(BranchContext);
}
