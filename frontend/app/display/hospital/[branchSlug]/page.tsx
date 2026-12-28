"use client";

import React, { Suspense, use, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { api } from "@/lib/api";
import { config } from "@/lib/config";
import { getToken } from "@/lib/auth";
import type { HospitalDisplayResponse } from "@/types/api";
import { NowServingHospitalBoard } from "@/components/display/NowServingHospitalBoard";

interface PageProps {
    params: Promise<{ branchSlug: string }>;
}

function HospitalDisplayContent({ branchSlug }: { branchSlug: string }) {
    const searchParams = useSearchParams();
    const floorId = searchParams.get("floor") || undefined;
    const deptId = searchParams.get("dept") || undefined;

    const [snapshot, setSnapshot] = useState<HospitalDisplayResponse | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [accessDenied, setAccessDenied] = useState<string | null>(null);
    const [connected, setConnected] = useState(false);
    const wsRef = useRef<WebSocket | null>(null);
    const reconnectRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const unmountedRef = useRef(false);

    const fetchSnapshot = useCallback(async () => {
        try {
            const data = await api.getHospitalDisplay(branchSlug, {
                floor_id: floorId,
                department_id: deptId,
            });
            if (!unmountedRef.current) {
                setSnapshot(data);
                setError(null);
            }
        } catch (err: any) {
            if (!unmountedRef.current) {
                setError(err?.detail || err?.message || "Unable to load hospital display board.");
            }
        }
    }, [branchSlug, floorId, deptId]);

    useEffect(() => {
        unmountedRef.current = false;
        setAccessDenied(null);

        const init = async () => {
            // If a logged-in browser (e.g., Doctor) opens a dept/floor display, enforce assignment guard.
            // Unauthenticated Smart TVs have no token and remain public.
            const hasSessionToken = typeof window !== "undefined" && Boolean(getToken());
            if (hasSessionToken && (deptId || floorId)) {
                try {
                    await api.checkHospitalDisplayAccess(branchSlug, {
                        department_id: deptId,
                        floor_id: floorId,
                    });
                } catch (err: any) {
                    if (err?.status === 403 && !unmountedRef.current) {
                        setAccessDenied(err?.detail || "You are not assigned to this display screen.");
                        return;
                    }
                }
            }
            fetchSnapshot();
        };

        init();

        const connectWs = () => {
            if (unmountedRef.current) return;
            try {
                const qs = new URLSearchParams();
                if (floorId) qs.set("floor_id", floorId);
                if (deptId) qs.set("department_id", deptId);
                const query = qs.toString();
                const wsUrl = `${config.wsBaseUrl}/hospital/${encodeURIComponent(branchSlug)}${query ? `?${query}` : ""}`;
                const ws = new WebSocket(wsUrl);
                wsRef.current = ws;

                ws.onopen = () => {
                    if (!unmountedRef.current) setConnected(true);
                };

                ws.onmessage = (event) => {
                    try {
                        const msg = JSON.parse(event.data);
                        const payload = msg?.type === "hospital_display_snapshot" ? msg.data : msg;
                        if (payload && Array.isArray(payload.rows) && !unmountedRef.current) {
                            setSnapshot(payload as HospitalDisplayResponse);
                            setError(null);
                            return;
                        }
                    } catch {
                        // Fall through to authoritative HTTP refresh
                    }
                    fetchSnapshot();
                };

                ws.onclose = () => {
                    if (unmountedRef.current) return;
                    setConnected(false);
                    reconnectRef.current = setTimeout(connectWs, 3500);
                };

                ws.onerror = () => {
                    ws.close();
                };
            } catch {
                if (!unmountedRef.current) {
                    setConnected(false);
                    reconnectRef.current = setTimeout(connectWs, 4000);
                }
            }
        };

        connectWs();
        const fallbackPoll = setInterval(fetchSnapshot, 15000);

        return () => {
            unmountedRef.current = true;
            clearInterval(fallbackPoll);
            if (reconnectRef.current) clearTimeout(reconnectRef.current);
            if (wsRef.current) wsRef.current.close();
        };
    }, [branchSlug, floorId, deptId, fetchSnapshot]);

    const origin = typeof window !== "undefined" ? window.location.origin : "";
    const qrUrl = `${origin}/join/hospital/${branchSlug}`;

    if (accessDenied) {
        return (
            <div className="min-h-screen bg-[#f5f6f8] flex items-center justify-center p-8 text-center">
                <div className="bg-white border border-slate-200 rounded-2xl p-8 max-w-md shadow-sm">
                    <div className="text-xs font-bold uppercase tracking-widest text-rose-600 mb-2">403 · Access Restricted</div>
                    <h1 className="text-xl font-bold text-[#111827]">Display Screen Locked</h1>
                    <p className="text-sm text-[#6b7280] mt-2">{accessDenied}</p>
                </div>
            </div>
        );
    }

    if (error && !snapshot) {
        return (
            <div className="min-h-screen bg-[#f9fafb] flex items-center justify-center p-8 text-center">
                <div className="bg-white border border-slate-200 rounded-2xl p-8 max-w-md shadow-sm">
                    <h1 className="text-xl font-bold text-[#111827]">Hospital Display Unavailable</h1>
                    <p className="text-sm text-[#6b7280] mt-2">{error}</p>
                </div>
            </div>
        );
    }

    const subtitleParts: string[] = [];
    if (snapshot?.department_name) subtitleParts.push(snapshot.department_name);
    if (snapshot?.floor_name) subtitleParts.push(snapshot.floor_name);
    const subtitle = subtitleParts.length > 0 ? subtitleParts.join(" · ") : "All Departments & Floors";

    return (
        <NowServingHospitalBoard
            title={snapshot?.branch_name || "Hospital OPD Board"}
            subtitle={subtitle}
            rows={snapshot?.rows || []}
            hospitalSettings={snapshot?.hospital_settings}
            qrUrl={qrUrl}
            qrLabel="Scan to check in"
            isConnected={connected}
        />
    );
}

export default function HospitalDisplayPage({ params }: PageProps) {
    const { branchSlug } = use(params);
    return (
        <Suspense
            fallback={
                <div className="min-h-screen bg-[#f9fafb] flex items-center justify-center text-sm font-semibold text-[#6b7280]">
                    Loading hospital display…
                </div>
            }
        >
            <HospitalDisplayContent branchSlug={branchSlug} />
        </Suspense>
    );
}
