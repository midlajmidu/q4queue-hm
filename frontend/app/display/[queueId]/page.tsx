"use client";

import React, { use, useState, useEffect, useCallback, useRef } from "react";
import { useQueueSocket } from "@/hooks/useQueueSocket";
import { NowServingHero } from "@/components/display/NowServingHero";
import { WaitingCountCard } from "@/components/display/WaitingCountCard";
import { UpcomingQueueCard } from "@/components/display/UpcomingQueueCard";
import { FooterTicker } from "@/components/display/FooterTicker";
import { useTheme } from "next-themes";
import { ThemeToggle } from "@/components/ThemeToggle";
import { Logo } from "@/components/ui/Logo";
import { ServingToken, TableConfig } from "@/types/api";
import type { DisplayTheme } from "@/components/display/displayTheme";
import { NowServingDineTable } from "@/components/display/NowServingDineTable";
import { NowServingHospitalBoard } from "@/components/display/NowServingHospitalBoard";
import { getAllTokens } from "@/lib/auth";
import { config } from "@/lib/config";
import type { RestaurantLayout } from "@/components/dine/hooks/useFloorLayout";
import { Sun, Moon, Volume2, VolumeX, Maximize, ExternalLink, Megaphone } from "lucide-react";

interface PageProps {
    params: Promise<{ queueId: string }>;
}

export default function DisplayQueuePage({ params }: PageProps) {
    const rawQueueId = use(params).queueId;
    const queueId = rawQueueId.length >= 36 ? rawQueueId.slice(-36) : rawQueueId;
    const [verifiedWsToken, setVerifiedWsToken] = useState<string | undefined>(undefined);
    const [accessDeniedMsg, setAccessDeniedMsg] = useState<string | null>(null);
    const [queueFloorLayout, setQueueFloorLayout] = useState<RestaurantLayout | null>(null);
    const { state, status } = useQueueSocket(queueId, { token: verifiedWsToken });

    // Audio State
    const [soundEnabled, setSoundEnabled] = useState(false);
    const audioRef = useRef<HTMLAudioElement | null>(null);
    const [isMounted, setIsMounted] = useState(false);
    const [timeString, setTimeString] = useState("");
    const [dateString, setDateString] = useState("");
    const { theme: nextTheme, resolvedTheme } = useTheme();
    const isDark = (nextTheme === "system" ? resolvedTheme : nextTheme) === "dark";
    const theme: DisplayTheme = isDark ? "dark" : "light";

    useEffect(() => { setIsMounted(true); }, []);

    useEffect(() => {
        if (!isMounted || !queueId) return;
        const controller = new AbortController();
        const tokens = getAllTokens();
        const candidates = [tokens.staff, tokens.org_admin].filter(
            (tok): tok is string => Boolean(tok && tok.trim())
        );
        if (candidates.length === 0) return;

        (async () => {
            for (const candidate of candidates) {
                if (controller.signal.aborted) return;
                try {
                    const accessRes = await fetch(`${config.apiBaseUrl}/hospital/queues/${queueId}/display-access`, {
                        headers: { Authorization: `Bearer ${candidate}` },
                        signal: controller.signal,
                    });
                    if (accessRes.status === 403) {
                        if (!controller.signal.aborted) {
                            const body = await accessRes.json().catch(() => ({}));
                            setAccessDeniedMsg(body?.detail || "You are not assigned to this doctor's display screen.");
                        }
                        return;
                    }
                    const res = await fetch(`${config.apiBaseUrl}/queues/${queueId}`, {
                        headers: { Authorization: `Bearer ${candidate}` },
                        signal: controller.signal,
                    });
                    if (res.ok) {
                        const data = await res.json();
                        if (!controller.signal.aborted) {
                            setVerifiedWsToken(candidate);
                            if (data?.floor_layout) {
                                setQueueFloorLayout(data.floor_layout as RestaurantLayout);
                            }
                        }
                        return;
                    }
                } catch {
                    // Unauthenticated / network abort — keep public display socket active
                }
            }
        })();

        return () => controller.abort();
    }, [isMounted, queueId]);

    useEffect(() => {
        const update = () => {
            const now = new Date();
            setTimeString(now.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true }));
            setDateString(now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" }));
        };
        update();
        const id = setInterval(update, 1000);
        return () => clearInterval(id);
    }, []);

    // Track previously seen serving token keys (null until initial snapshot arrives)
    const previousServingKeysRef = useRef<Set<string> | null>(null);
    useEffect(() => {
        previousServingKeysRef.current = null;
    }, [queueId]);

    useEffect(() => {
        if (!isMounted) return;
        const enabled = localStorage.getItem("display_sound_enabled");
        // Default to true on first load (TV display should have sound on by default)
        setSoundEnabled(enabled === null ? true : enabled === "true");
        if (enabled === null) localStorage.setItem("display_sound_enabled", "true");
        const audio = new Audio("/sounds/airport-ding-dong.wav");
        audio.preload = "auto";
        audio.volume = 1.0;
        audioRef.current = audio;
    }, [isMounted]);

    const handleToggleSound = () => {
        setSoundEnabled((prev) => {
            const next = !prev;
            try { localStorage.setItem("display_sound_enabled", String(next)); } catch {}
            return next;
        });
    };

    // Fire sound only when a NEW serving token or table assignment appears (not on departures)
    useEffect(() => {
        if (!state) return;
        const allTokens = state.all_serving_tokens || [];
        const currentKeys = new Set<string>();
        for (const t of allTokens as any[]) {
            if (!t || !t.token_number) continue;
            const completed = new Set(Array.isArray(t.completed_lines) ? t.completed_lines.map(String) : []);
            const lines: string[] = [];
            if (t.assigned_line !== null && t.assigned_line !== undefined && !completed.has(String(t.assigned_line))) {
                lines.push(String(t.assigned_line));
            }
            if (Array.isArray(t.shared_lines)) {
                for (const sl of t.shared_lines) {
                    const sk = String(sl);
                    if (!completed.has(sk) && !lines.includes(sk)) lines.push(sk);
                }
            }
            lines.sort();
            currentKeys.add(`${lines.join("+")}:${t.token_number}`);
        }
        if (currentKeys.size === 0 && (state.current_serving ?? 0) > 0) {
            currentKeys.add(`single:${state.current_serving}`);
        }

        const prev = previousServingKeysRef.current;
        if (prev !== null) {
            let hasNewArrival = false;
            for (const key of currentKeys) {
                if (!prev.has(key)) {
                    hasNewArrival = true;
                    break;
                }
            }
            if (hasNewArrival && soundEnabled && audioRef.current) {
                audioRef.current.currentTime = 0;
                audioRef.current.play().catch(() => { });
            }
        }
        previousServingKeysRef.current = currentKeys;
    }, [state, soundEnabled]);

    if (!isMounted) return null;

    const prefix = state?.prefix || "";
    const serving = state?.current_serving || 0;
    const queueName = state?.queue_name || "Loading…";
    const waiting = state?.waiting_count ?? 0;
    const recentTokens = state?.recent_tokens || [];
    const waitingTokens = state?.waiting_tokens || [];
    const serviceLines = state?.service_lines ?? 0;
    const assignedLine = state?.serving_details?.assigned_line;
    const customerName = state?.serving_details?.customer_name;
    const allServingTokens = state?.all_serving_tokens || [];
    const rawLogoUrl = state?.org_logo_url;
    const logoUrl = rawLogoUrl ? (rawLogoUrl.startsWith('http') ? rawLogoUrl : `${(process.env.NEXT_PUBLIC_API_URL || '').replace(/\/api\/v1\/?$/, '')}${rawLogoUrl}`) : null;
    const isConnected = status === "connected";
    const isPaused = Boolean(state?.is_paused);
    const isActive = state?.is_active ?? false;
    const isDineMode = Boolean((state?.table_config && state.table_config.length > 0) || state?.branch_type === "dine");
    const isHospitalQueueDisplay = state?.branch_type === "hospital";
    const statusLabel = !isConnected ? "OFFLINE" : isPaused ? "PAUSED" : !isActive ? "CLOSED" : "LIVE";
    const statusDotClass = !isConnected ? "bg-red-500" : isPaused ? "bg-amber-500" : !isActive ? "bg-slate-400" : "bg-[#10B981] animate-pulse";

    if (accessDeniedMsg) {
        return (
            <div className="min-h-screen bg-[#F7F8FC] flex items-center justify-center p-8 text-center">
                <div className="bg-white border border-rose-200 rounded-2xl p-8 max-w-md shadow-sm space-y-3">
                    <div className="text-xs font-extrabold uppercase tracking-widest text-rose-600">403 · Access Restricted</div>
                    <h1 className="text-xl font-bold text-[#151B35]">Display Screen Locked</h1>
                    <p className="text-sm text-[#71809F]">{accessDeniedMsg}</p>
                </div>
            </div>
        );
    }

    if (isHospitalQueueDisplay && state) {
        const origin = typeof window !== "undefined" ? window.location.origin : "";
        return (
            <NowServingHospitalBoard
                title={state.doctor_name || state.queue_name}
                subtitle={[
                    state.room_number ? `Room ${state.room_number}` : null,
                    state.queue_name !== state.doctor_name ? state.queue_name : null,
                ].filter(Boolean).join(" · ") || "Doctor OPD Display"}
                rows={[
                    {
                        queue_id: state.queue_id,
                        queue_name: state.queue_name,
                        doctor_name: state.doctor_name || state.queue_name,
                        doctor_photo_url: state.doctor_photo_url || null,
                        doctor_status: state.doctor_status || "available",
                        room_number: state.room_number || null,
                        prefix: state.prefix || "",
                        department_id: state.department_id || null,
                        department_name: null,
                        floor_id: state.floor_id || null,
                        floor_name: null,
                        is_paused: Boolean(state.is_paused),
                        is_session_open: Boolean(state.is_active),
                        current_token_number: state.current_serving > 0 ? state.current_serving : null,
                        mr_number_display: null,
                        waiting_count: state.waiting_count ?? 0,
                        waiting_preview: (state.waiting_tokens || []).slice(0, 4).map((t) => ({ token_number: t.token_number })),
                        session_token_cap: state.session_token_cap || null,
                        cap_used: 0,
                        cap_reached: false,
                    },
                ]}
                waitingStripTokens={(state.waiting_tokens || []).slice(0, 12).map((t) => ({
                    token_number: t.token_number,
                    prefix: state.prefix || "",
                }))}
                qrUrl={`${origin}/join/${queueId}`}
                qrLabel="Scan to join this doctor"
                isConnected={isConnected}
                pageSize={1}
            />
        );
    }

    return (
        <>
            <style>{`
                body { font-family: var(--font-sans), 'Inter', system-ui, -apple-system, sans-serif; }
                .hide-scrollbar::-webkit-scrollbar { display: none; }
                .hide-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
            `}</style>

            {/* ═══════════════════════════════════════════════════════════
                MOBILE LAYOUT  (hidden on lg+)
            ═══════════════════════════════════════════════════════════ */}
            <div className={`lg:hidden min-h-screen flex flex-col transition-colors duration-300 ${isDark ? "bg-[#0B0F1E] text-slate-100" : "bg-[#F7F8FC] text-[#151B35]"}`}>
                {/* Mobile Header */}
                <header className={`${isDark ? "bg-[#12172B] border-[#232A45]" : "bg-white border-[#E6E8F5] shadow-[0_2px_12px_rgba(21,27,53,0.05)]"} border-b px-4 py-3 flex items-center justify-between shrink-0 sticky top-0 z-20`}>
                    <div className="flex items-center min-w-0">
                        {isDineMode ? (
                            <span className={`font-[family-name:var(--font-display)] text-2xl font-extrabold leading-[1.25] py-0.5 tracking-tight truncate ${isDark ? "text-white" : "text-[#151B35]"}`}>
                                {queueName || "Dining"}
                            </span>
                        ) : (
                            <div className={`rounded-lg px-2.5 py-1.5 shrink-0 ${isDark ? "bg-white/95" : "bg-[#F0EEFF]"}`}>
                                <Logo size="sm" imageClassName="h-[18px]" />
                            </div>
                        )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                        <button
                            type="button"
                            onClick={handleToggleSound}
                            aria-label={soundEnabled ? "Mute announcement chime" : "Unmute announcement chime"}
                            className={`w-8 h-8 rounded-full flex items-center justify-center border transition-colors cursor-pointer ${isDark ? "border-[#2A3054] bg-[#1A1F3A] text-slate-200 hover:bg-[#232A45]" : "border-[#E6E8F5] bg-[#F7F8FC] text-[#151B35] hover:bg-[#F0EEFF]"}`}
                        >
                            {soundEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
                        </button>
                        {/* Theme toggle */}
                        <ThemeToggle />
                        {/* Live badge */}
                        <div className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold tracking-wider border ${isConnected && !isPaused && isActive ? (isDark ? "bg-[#513BFA]/20 text-[#C4B5FD] border-[#513BFA]/35" : "bg-[#F0EEFF] text-[#513BFA] border-[#E2DFFD]") : isPaused ? "bg-amber-500/10 text-amber-600 dark:text-amber-300 border-amber-500/30" : "bg-red-500/10 text-red-500 border-red-500/25"}`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${statusDotClass}`} />
                            {statusLabel}
                        </div>
                    </div>
                </header>

                {/* Scrollable body */}
                <div className="flex-1 overflow-y-auto hide-scrollbar">
                    <div className="p-3 space-y-3 pb-6">
                        {/* Info bar: Time + Waiting */}
                        <div className="flex gap-3">
                            <div className={`flex-1 rounded-xl border p-3 flex items-center gap-3 ${isDark ? "bg-white/[0.04] border-white/[0.06]" : "bg-white border-slate-200 shadow-sm"}`}>
                                <div className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${isDark ? "bg-white/[0.06] border-white/[0.06]" : "bg-slate-50 border-slate-200"}`}>
                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#64748b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                        <circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" />
                                    </svg>
                                </div>
                                <div>
                                    <p className={`text-sm font-bold leading-none tracking-tight tabular-nums ${isDark ? "text-white" : "text-slate-900"}`}>{timeString || "--:--"}</p>
                                    <p className={`text-[10px] mt-0.5 ${isDark ? "text-slate-500" : "text-slate-500"}`}>{dateString || "---"}</p>
                                </div>
                            </div>
                            <div className={`flex-1 rounded-xl border p-3 flex items-center gap-3 ${isDark ? "bg-white/[0.04] border-white/[0.06]" : "bg-white border-slate-200 shadow-sm"}`}>
                                <div className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${isDark ? "bg-white/[0.06] border-white/[0.06]" : "bg-slate-50 border-slate-200"}`}>
                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#64748b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                        <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" />
                                        <path d="M23 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" />
                                    </svg>
                                </div>
                                <div>
                                    <p className="text-[10px] font-semibold tracking-widest text-slate-500 uppercase">Waiting</p>
                                    <p className={`text-xl font-bold leading-none tabular-nums mt-0.5 ${isDark ? "text-white" : "text-slate-900"}`}>{waiting}</p>
                                </div>
                            </div>
                        </div>

                        {/* High-contrast announcement banner on mobile/tablet */}
                        {state?.announcement && (
                            <div className={`rounded-2xl overflow-hidden flex items-stretch border ${isDark ? "bg-[#181C36] border-[#2A3054]" : "bg-[#F0EEFF] border-[#E4E0FD] shadow-sm"}`}>
                                <div className="bg-[#513BFA] text-white px-3.5 py-3 flex items-center gap-2 shrink-0 rounded-2xl">
                                    <Megaphone className="w-4 h-4 text-white shrink-0" />
                                    <span className="text-[10px] font-extrabold uppercase tracking-wider">Notice</span>
                                </div>
                                <div className="px-3.5 py-2.5 flex items-center min-w-0 flex-1">
                                    <p className={`text-sm font-bold leading-snug break-words ${isDark ? "text-white" : "text-[#151B35]"}`}>{state.announcement}</p>
                                </div>
                            </div>
                        )}

                        {/* Now Serving — mobile counter grid */}
                        <MobileNowServing
                            serving={serving}
                            prefix={prefix}
                            assignedLine={assignedLine}
                            customerName={customerName}
                            serviceLines={serviceLines}
                            allServingTokens={allServingTokens}
                            queueName={queueName}
                            isActive={isActive}
                            isDark={isDark}
                            queueType={state?.queue_type}
                            maxCapacity={state?.max_capacity}
                            tableConfig={state?.table_config}
                            floorLayout={state?.floor_layout ?? queueFloorLayout}
                            servingPax={state?.serving_details?.pax_count}
                            branchType={state?.branch_type}
                            recentTokens={state?.recent_tokens}
                        />

                        {/* Upcoming */}
                        <MobileUpcoming waitingTokens={waitingTokens} prefix={prefix} isDark={isDark} />
                    </div>
                </div>

                <div className={`py-4 flex items-center justify-center gap-2 shrink-0 border-t ${isDark ? "bg-[#0B0F1E] border-[#232A45]" : "bg-[#F7F8FC] border-[#E6E8F5]"}`}>
                    <span className={`text-[10px] font-semibold tracking-[0.16em] uppercase ${isDark ? "text-slate-400" : "text-[#71809F]"}`}>
                        Powered by
                    </span>
                    {isDark ? (
                        <div className="h-5 w-[92px] overflow-hidden flex items-center justify-center">
                            <img src="/q4queue-darkThemeLogo.png" alt="Q4Queue" className="w-[130px] max-w-none h-auto" />
                        </div>
                    ) : (
                        <Logo size="sm" imageClassName="h-[18px]" />
                    )}
                </div>
            </div>

            {/* ═══════════════════════════════════════════════════════════
                DESKTOP LAYOUT  (hidden below lg)
            ═══════════════════════════════════════════════════════════ */}
            <main className={`hidden lg:flex h-[100dvh] w-full flex-col select-none overflow-hidden font-sans relative transition-colors duration-300 ${isDineMode ? (isDark ? "text-slate-100 bg-[#0B0F1E] p-3.5 lg:p-5 gap-3.5 lg:gap-4" : "text-[#151B35] bg-[#F7F8FC] p-3.5 lg:p-5 gap-3.5 lg:gap-4") : (isDark ? "text-slate-100 bg-slate-950" : "text-slate-900 bg-[#f5f6f8]")}`}>
                {/* Background */}
                <div className={`absolute inset-0 z-0 transition-colors duration-300 ${isDineMode ? (isDark ? "bg-[#0B0F1E]" : "bg-[#F7F8FC]") : (isDark ? "bg-[#0a0e1a]" : "bg-[#f5f6f8]")}`}></div>

                {/* Desktop Header */}
                <DesktopHeader
                    logoUrl={logoUrl}
                    status={status}
                    isActive={isActive}
                    isPaused={isPaused}
                    timeString={timeString}
                    dateString={dateString}
                    isDark={isDark}
                    soundEnabled={soundEnabled}
                    onToggleSound={handleToggleSound}
                    queueName={isDineMode ? queueName : undefined}
                    isDineMode={isDineMode}
                />

                {isDineMode ? (
                    <>
                        <div className="flex-1 flex flex-col overflow-hidden min-h-0 relative z-10">
                            <NowServingDineTable
                                prefix={prefix}
                                queueName={queueName}
                                isActive={state?.is_active ?? false}
                                theme={theme}
                                tableConfig={state?.table_config}
                                floorLayout={state?.floor_layout ?? queueFloorLayout}
                                allServingTokens={allServingTokens}
                                serving={serving}
                                assignedLine={assignedLine}
                                customerName={customerName}
                                servingPax={state?.serving_details?.pax_count}
                                recentTokens={state?.recent_tokens}
                            />
                        </div>
                        <FooterTicker announcement={state?.announcement || null} theme={theme} variant="dine" />
                    </>
                ) : (
                    <>
                        {/* 70 / 30 split for non-dine standard queues */}
                        <div className="flex-1 flex gap-5 p-5 overflow-hidden min-h-0 relative z-10">
                            <div className="w-[68%] flex flex-col min-h-0">
                                <NowServingHero
                                    serving={serving}
                                    prefix={prefix}
                                    assignedLine={assignedLine}
                                    serviceLines={serviceLines}
                                    customerName={customerName}
                                    allServingTokens={allServingTokens}
                                    queueName={queueName}
                                    isActive={state?.is_active ?? false}
                                    theme={theme}
                                    tableConfig={state?.table_config}
                                    queueType={state?.queue_type}
                                    maxCapacity={state?.max_capacity}
                                    zoneDurationMins={state?.zone_duration_mins}
                                    branchType={state?.branch_type}
                                    recentTokens={state?.recent_tokens}
                                />
                            </div>
                            <div className="w-[32%] flex flex-col gap-4 min-h-0">
                                <WaitingCountCard count={waiting} theme={theme} />
                                <UpcomingQueueCard waitingTokens={waitingTokens} prefix={prefix} theme={theme} />
                            </div>
                        </div>
                        <FooterTicker announcement={state?.announcement || null} theme={theme} />
                    </>
                )}
            </main>
        </>
    );
}

// ─────────────────────────────────────────────────────────────────────────────
// Desktop Header (extracted to keep main component lean)
// ─────────────────────────────────────────────────────────────────────────────
function DesktopHeader({ status, isActive, isPaused, timeString, dateString, isDark, soundEnabled, onToggleSound, queueName, isDineMode }: {
    logoUrl?: string | null;
    status: string;
    isActive: boolean;
    isPaused: boolean;
    timeString: string;
    dateString: string;
    isDark: boolean;
    soundEnabled: boolean;
    onToggleSound: () => void;
    queueName?: string;
    isDineMode?: boolean;
}) {
    const isConnected = status === "connected";
    const statusLabel = !isConnected ? "OFFLINE" : isPaused ? "PAUSED" : !isActive ? "CLOSED" : "LIVE";
    const dotClass = !isConnected ? "bg-red-500" : isPaused ? "bg-amber-500" : !isActive ? "bg-slate-400" : "bg-[#10B981] animate-pulse";

    if (isDineMode) {
        return (
            <header
                className={`h-[76px] lg:h-[82px] rounded-[18px] border px-6 lg:px-8 flex items-center justify-between shrink-0 z-10 relative transition-colors duration-300 ${
                    isDark
                        ? "bg-[#12172B] border-[#232A45] text-white shadow-lg"
                        : "bg-white border-[#E6E8F5] text-[#151B35] shadow-[0_4px_20px_rgba(21,27,53,0.04)]"
                }`}
            >
                <div className="flex items-center min-w-0">
                    <h1
                        className={`font-[family-name:var(--font-display)] text-[32px] lg:text-[36px] font-extrabold leading-[1.25] py-1 tracking-tight truncate ${
                            isDark ? "text-white" : "text-[#151B35]"
                        }`}
                    >
                        {queueName || "Dining"}
                    </h1>
                </div>

                <div className="flex items-center gap-4 lg:gap-5 shrink-0">
                    {/* Sound toggle */}
                    <button
                        type="button"
                        onClick={onToggleSound}
                        aria-label={soundEnabled ? "Mute announcement chime" : "Unmute announcement chime"}
                        title={soundEnabled ? "Mute chime" : "Enable chime"}
                        className={`w-9 h-9 rounded-full flex items-center justify-center border transition-colors cursor-pointer ${
                            isDark
                                ? "border-[#2A3054] bg-[#1A1F3A] text-slate-200 hover:bg-[#232A45]"
                                : "border-[#E6E8F5] bg-[#F7F8FC] text-[#151B35] hover:bg-[#F0EEFF]"
                        }`}
                    >
                        {soundEnabled ? <Volume2 size={16} /> : <VolumeX size={16} />}
                    </button>

                    {/* Theme toggle */}
                    <ThemeToggle />

                    {/* Status badge */}
                    <div
                        className={`flex items-center gap-2 px-4 py-1.5 rounded-full text-xs lg:text-[13px] font-bold tracking-wider border ${
                            isConnected && !isPaused && isActive
                                ? isDark
                                    ? "bg-[#513BFA]/20 text-[#C4B5FD] border-[#513BFA]/35"
                                    : "bg-[#F0EEFF] text-[#513BFA] border-[#E2DFFD]"
                                : isPaused
                                    ? isDark
                                        ? "bg-amber-500/15 text-amber-300 border-amber-400/30"
                                        : "bg-amber-50 text-amber-700 border-amber-200"
                                    : isDark
                                        ? "bg-red-500/15 text-red-300 border-red-400/30"
                                        : "bg-red-50 text-red-600 border-red-200"
                        }`}
                    >
                        <span className={`w-2.5 h-2.5 rounded-full ${dotClass}`} />
                        {statusLabel}
                    </div>

                    {/* Time & Date */}
                    <div
                        className={`flex flex-col items-end justify-center leading-none border-l pl-4 lg:pl-5 ${
                            isDark ? "border-white/15" : "border-[#E5E7F2]"
                        }`}
                    >
                        <span
                            className={`font-[family-name:var(--font-display)] text-lg lg:text-[1.35rem] font-extrabold tracking-tight tabular-nums ${
                                isDark ? "text-white" : "text-[#151B35]"
                            }`}
                        >
                            {timeString || "--:--"}
                        </span>
                        <span
                            className={`text-[10px] lg:text-[11px] font-semibold uppercase tracking-[0.06em] mt-1 ${
                                isDark ? "text-slate-400" : "text-[#71809F]"
                            }`}
                        >
                            {dateString || "---"}
                        </span>
                    </div>
                </div>
            </header>
        );
    }

    return (
        <header className={`h-14 lg:h-16 ${isDark ? "bg-white/[0.02] border-white/[0.06]" : "bg-white border-slate-200"} border-b px-6 lg:px-8 flex items-center justify-between shrink-0 z-10 relative transition-colors duration-500`}>
            <div className="flex items-center gap-3 min-w-0">
                <Logo size="sm" />
            </div>

            <div className="flex items-center gap-4">
                <button
                    type="button"
                    onClick={onToggleSound}
                    aria-label={soundEnabled ? "Mute announcement chime" : "Unmute announcement chime"}
                    className={`w-8 h-8 rounded-full flex items-center justify-center border transition-colors cursor-pointer ${isDark ? "border-white/[0.08] bg-white/[0.04] text-slate-200" : "border-slate-200 bg-slate-50 text-slate-700"}`}
                >
                    {soundEnabled ? <Volume2 size={15} /> : <VolumeX size={15} />}
                </button>
                {/* Theme toggle */}
                <ThemeToggle />

                {/* Status badge */}
                <div className={`flex items-center gap-2 px-3 py-1 rounded-full text-[11px] font-semibold border ${isConnected && !isPaused && isActive
                        ? isDark ? "bg-white/[0.06] text-slate-300 border-white/[0.08]" : "bg-emerald-50 text-emerald-700 border-emerald-200"
                        : isPaused
                            ? "bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-400/30"
                            : "bg-red-500/15 text-red-200 border-red-400/30"
                    }`}>
                    <span className={`w-2 h-2 rounded-full ${dotClass}`} />
                    {statusLabel}
                </div>

                {/* Time */}
                <div className={`flex flex-col items-end leading-none ${isDark ? "border-white/[0.08]" : "border-slate-200"} border-l pl-5`}>
                    <span className={`text-base lg:text-lg font-bold ${isDark ? "text-white" : "text-slate-900"} tracking-tight tabular-nums`}>{timeString || "--:--"}</span>
                    <span className={`text-[10px] font-medium ${isDark ? "text-slate-500" : "text-slate-400"} uppercase tracking-widest mt-1`}>{dateString || "---"}</span>
                </div>
            </div>
        </header>
    );
}

// ─────────────────────────────────────────────────────────────────────────────
// Mobile: Now Serving grid
// ─────────────────────────────────────────────────────────────────────────────
function MobileNowServing({ serving, prefix, assignedLine, customerName, serviceLines, allServingTokens, queueName, isActive, isDark, queueType, maxCapacity, tableConfig, floorLayout, servingPax, branchType, recentTokens }: {
    serving: number;
    prefix: string;
    assignedLine?: number | null;
    customerName?: string;
    serviceLines: number;
    allServingTokens: ServingToken[];
    queueName: string;
    isActive: boolean;
    isDark: boolean;
    queueType?: string;
    maxCapacity?: number;
    tableConfig?: TableConfig[];
    floorLayout?: RestaurantLayout | null;
    servingPax?: number | null;
    branchType?: "standard" | "dine" | "hospital";
    recentTokens?: any[];
}) {
    const isDineMode = Boolean((tableConfig && tableConfig.length > 0) || branchType === "dine");

    if (isDineMode) {
        return (
            <NowServingDineTable
                prefix={prefix}
                queueName={queueName}
                isActive={isActive}
                theme={isDark ? "dark" : "light"}
                tableConfig={tableConfig}
                floorLayout={floorLayout}
                allServingTokens={allServingTokens}
                serving={serving}
                assignedLine={assignedLine}
                customerName={customerName}
                servingPax={servingPax}
                recentTokens={recentTokens}
                isMobile={true}
            />
        );
    }

    const activeTokens = allServingTokens.length > 0
        ? allServingTokens
        : serving !== 0 ? [{ id: "single", token_number: serving, assigned_line: null } as any] : [];

    const isZoneMode = queueType === "zone" || ((maxCapacity ?? 0) > 0 && serviceLines === 0);
    const isMulti = !isZoneMode && serviceLines > 1;
    const counters = isMulti ? Array.from({ length: serviceLines }, (_, i) => i + 1) : [];
    const currentPax = activeTokens.reduce((sum: number, t: any) => sum + (Number(t.pax_count) || 1), 0);

    return (
        <div className={`rounded-xl border overflow-hidden ${isDark ? "bg-white/[0.04] border-white/[0.06]" : "bg-white border-slate-200 shadow-sm"}`}>
            {/* Section header */}
            <div className={`flex items-center gap-2.5 px-4 pt-4 pb-3 border-b ${isDark ? "border-white/[0.04]" : "border-slate-100"}`}>
                <div className={`w-7 h-7 rounded-lg border flex items-center justify-center ${isDark ? "bg-white/[0.06] border-white/[0.06]" : "bg-slate-50 border-slate-200"}`}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#64748b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" />
                        <path d="M23 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" />
                    </svg>
                </div>
                <h2 className="text-xs font-semibold tracking-[0.15em] text-slate-500 uppercase">
                    {isZoneMode ? "Zone Occupancy" : "Now Serving"}
                </h2>
                {isZoneMode && (
                    <span className="ml-auto text-[10px] font-bold text-indigo-600 dark:text-indigo-400 bg-indigo-500/10 px-2 py-0.5 rounded-full border border-indigo-500/20">
                        {currentPax} / {maxCapacity || 15} Inside
                    </span>
                )}
                {!isActive && (
                    <span className={`${isZoneMode ? "ml-2" : "ml-auto"} text-[10px] font-semibold tracking-widest uppercase text-red-400 bg-red-500/10 px-2 py-0.5 rounded-full border border-red-500/20`}>Closed</span>
                )}
            </div>

            {/* Content */}
            {isZoneMode ? (
                activeTokens.length > 0 ? (
                    <div className="p-3 grid grid-cols-3 sm:grid-cols-4 gap-2">
                        {activeTokens.map((token: any, idx: number) => (
                            <div
                                key={token.id || token.token_number || idx}
                                className={`flex flex-col items-center justify-center py-2.5 px-2 rounded-lg border ${
                                    isDark ? "bg-white/[0.08] border-white/[0.12]" : "bg-slate-50 border-slate-200"
                                }`}
                            >
                                <span className="text-[9px] font-bold text-indigo-600 dark:text-indigo-400 uppercase tracking-wider mb-0.5">
                                    Inside
                                </span>
                                <span className={`text-base font-black tabular-nums ${isDark ? "text-white" : "text-slate-900"}`}>
                                    {prefix}{token.token_number}
                                </span>
                                {token.pax_count && token.pax_count > 1 && (
                                    <span className="text-[9px] font-bold text-slate-500 dark:text-slate-400 mt-0.5">
                                        {token.pax_count}p
                                    </span>
                                )}
                            </div>
                        ))}
                    </div>
                ) : (
                    <div className="p-6 flex flex-col items-center justify-center text-center">
                        <span className="text-xs font-bold text-indigo-600 dark:text-indigo-400 uppercase tracking-widest mb-1">
                            Zone Open
                        </span>
                        <div className={`text-2xl font-light ${isDark ? "text-slate-600" : "text-slate-400"}`}>
                            0 / {maxCapacity || 15} Inside
                        </div>
                    </div>
                )
            ) : isMulti ? (
                <div className="px-3 pb-4 pt-2 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2">
                    {counters.map(counterNum => {
                        const activeToken = activeTokens.find((t: any) => t.assigned_line === counterNum || t.shared_lines?.includes(counterNum));
                        const hasToken = !!activeToken;
                        return (
                            <div
                                key={counterNum}
                                className={`flex flex-col items-center justify-center py-3 px-2 rounded-lg border overflow-hidden ${hasToken ? (isDark ? "bg-white/[0.08] border-white/[0.12]" : "bg-slate-50 border-slate-200") : (isDark ? "bg-white/[0.02] border-white/[0.04] opacity-40" : "bg-slate-50/50 border-slate-100 opacity-40")}`}
                            >
                                <span className={`text-[9px] font-semibold tracking-wider mb-1 ${hasToken ? (isDark ? "text-slate-400" : "text-slate-500") : "text-slate-400"}`}>
                                    {String(counterNum).padStart(2, "0")}
                                </span>
                                <span className={`text-sm md:text-base font-medium tracking-tight leading-none tabular-nums whitespace-nowrap w-full text-center ${hasToken ? (isDark ? "text-white" : "text-slate-900") : "text-slate-400"}`}>
                                    {hasToken ? `${prefix}${activeToken.token_number}` : "—"}
                                </span>
                            </div>
                        );
                    })}
                </div>
            ) : (
                <div className="p-6 flex flex-col items-center justify-center text-center">
                    <div className="text-[10px] font-semibold tracking-widest text-slate-500 uppercase mb-2">Token</div>
                    {activeTokens.length > 0 ? (
                        <div className={`text-5xl font-bold tracking-tight ${isDark ? "text-white" : "text-slate-900"}`}>
                            {prefix}{activeTokens[0].token_number}
                        </div>
                    ) : (
                        <div className={`text-2xl font-light ${isDark ? "text-slate-600" : "text-slate-400"}`}>--</div>
                    )}
                </div>
            )}
        </div>
    );
}

// ─────────────────────────────────────────────────────────────────────────────
// Mobile: Recently Called
// ─────────────────────────────────────────────────────────────────────────────
function MobileRecentCalls({ recentTokens, prefix }: { recentTokens: any[]; prefix: string }) {
    const [showAll, setShowAll] = useState(false);
    const calls = recentTokens.filter(t => t.status === "serving" || t.status === "done");
    const visible = showAll ? calls : calls.slice(0, 3);

    return (
        <div className="bg-white/[0.04] rounded-xl border border-white/[0.06] overflow-hidden">
            <div className="flex items-center gap-2.5 px-4 pt-4 pb-2 border-b border-white/[0.04]">
                <div className="w-7 h-7 rounded-lg bg-white/[0.06] border border-white/[0.06] flex items-center justify-center">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#64748b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.69 13a19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 3.6 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z" />
                    </svg>
                </div>
                <h2 className="text-xs font-semibold tracking-[0.15em] text-slate-500 uppercase">Recently Called</h2>
                {calls.length > 3 && (
                    <button onClick={() => setShowAll(v => !v)} className="ml-auto text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                        {showAll ? "Show less" : "View all"}
                    </button>
                )}
            </div>
            <div className="divide-y divide-white/[0.04]">
                {visible.length > 0 ? visible.map((token, i) => {
                    const timeStr = token.served_at
                        ? new Date(token.served_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
                        : "--:--";
                    return (
                        <div key={`${token.token_number}-${i}`} className="flex items-center px-4 py-3">
                            <span className="text-base font-bold text-white tabular-nums w-14">{prefix}{token.token_number}</span>
                            <span className="flex-1 text-[11px] text-slate-500 font-medium">
                                {token.assigned_line ? `Counter ${String(token.assigned_line).padStart(2, "0")}` : ""}
                            </span>
                            <span className="text-[11px] text-slate-500 font-medium tabular-nums">{timeStr}</span>
                        </div>
                    );
                }) : (
                    <div className="px-4 py-6 text-center text-slate-600 text-xs">No tokens called yet</div>
                )}
            </div>
        </div>
    );
}

// ─────────────────────────────────────────────────────────────────────────────
// Mobile: Upcoming
// ─────────────────────────────────────────────────────────────────────────────
function MobileUpcoming({ waitingTokens, prefix, isDark }: { waitingTokens: any[]; prefix: string; isDark: boolean }) {
    const [showAll, setShowAll] = useState(false);
    const visible = showAll ? waitingTokens : waitingTokens.slice(0, 3);

    return (
        <div className={`rounded-xl border overflow-hidden ${isDark ? "bg-white/[0.04] border-white/[0.06]" : "bg-white border-slate-200 shadow-sm"}`}>
            <div className={`flex items-center gap-2.5 px-4 pt-4 pb-2 border-b ${isDark ? "border-white/[0.04]" : "border-slate-100"}`}>
                <div className={`w-7 h-7 rounded-lg border flex items-center justify-center ${isDark ? "bg-white/[0.06] border-white/[0.06]" : "bg-slate-50 border-slate-200"}`}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#64748b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="3" y="4" width="18" height="18" rx="2" ry="2" /><line x1="16" y1="2" x2="16" y2="6" />
                        <line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" />
                        <path d="M8 14h.01" /><path d="M12 14h.01" /><path d="M16 14h.01" /><path d="M8 18h.01" /><path d="M12 18h.01" />
                    </svg>
                </div>
                <h2 className="text-xs font-semibold tracking-[0.15em] text-slate-500 uppercase">Upcoming</h2>
                {waitingTokens.length > 3 && (
                    <button onClick={() => setShowAll(v => !v)} className="ml-auto text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                        {showAll ? "Show less" : "View all"}
                    </button>
                )}
            </div>
            <div className={`divide-y ${isDark ? "divide-white/[0.04]" : "divide-slate-100"}`}>
                {visible.length > 0 ? visible.map((token, i) => {
                    const joinTime = token.created_at
                        ? new Date(token.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
                        : "--:--";
                    return (
                        <div key={`${token.token_number}-${i}`} className="flex items-center px-4 py-3">
                            <span className={`text-base font-bold tabular-nums w-14 ${isDark ? "text-white" : "text-slate-900"}`}>{prefix}{token.token_number}</span>
                            {token.pax_count && token.pax_count > 1 && (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-100 dark:bg-white/10 text-slate-600 dark:text-slate-300 border border-slate-200/50 dark:border-white/10 mr-2 shrink-0">
                                    {token.pax_count} Pax
                                </span>
                            )}
                            <span className="flex-1 text-[11px] text-slate-500 font-medium">
                                {token.assigned_line ? `Counter ${String(token.assigned_line).padStart(2, "0")}` : ""}
                            </span>
                            <span className="text-[11px] text-slate-500 font-medium tabular-nums">{joinTime}</span>
                        </div>
                    );
                }) : (
                    <div className="px-4 py-6 text-center text-slate-600 text-xs">Queue is empty</div>
                )}
            </div>
        </div>
    );
}
