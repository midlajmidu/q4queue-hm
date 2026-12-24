"use client";

import React, { useEffect, useState } from "react";
import { QRCodeCanvas } from "qrcode.react";
import { PoweredByQ4Queue } from "@/components/ui/PoweredByQ4Queue";
import { Sun, Moon, Volume2, VolumeX, UserRound, Users } from "lucide-react";
import type { HospitalSettings } from "@/types/api";

const DOCTOR_STATUS_META: Record<string, { label: string; dot: string; textLight: string; textDark: string; bgLight: string; bgDark: string }> = {
    available: {
        label: "Available",
        dot: "bg-emerald-500",
        textLight: "text-emerald-700",
        textDark: "text-emerald-300",
        bgLight: "bg-emerald-50 border-emerald-200",
        bgDark: "bg-emerald-500/15 border-emerald-500/30",
    },
    in_consultation: {
        label: "In Consult",
        dot: "bg-indigo-500",
        textLight: "text-indigo-700",
        textDark: "text-indigo-300",
        bgLight: "bg-indigo-50 border-indigo-200",
        bgDark: "bg-indigo-500/15 border-indigo-500/30",
    },
    in_consult: {
        label: "In Consult",
        dot: "bg-indigo-500",
        textLight: "text-indigo-700",
        textDark: "text-indigo-300",
        bgLight: "bg-indigo-50 border-indigo-200",
        bgDark: "bg-indigo-500/15 border-indigo-500/30",
    },
    on_break: {
        label: "On Break",
        dot: "bg-amber-500",
        textLight: "text-amber-700",
        textDark: "text-amber-300",
        bgLight: "bg-amber-50 border-amber-200",
        bgDark: "bg-amber-500/15 border-amber-500/30",
    },
    emergency_away: {
        label: "On Rounds",
        dot: "bg-rose-500",
        textLight: "text-rose-700",
        textDark: "text-rose-300",
        bgLight: "bg-rose-50 border-rose-200",
        bgDark: "bg-rose-500/15 border-rose-500/30",
    },
    ended: {
        label: "Session Ended",
        dot: "bg-slate-400",
        textLight: "text-slate-600",
        textDark: "text-slate-300",
        bgLight: "bg-slate-100 border-slate-200",
        bgDark: "bg-slate-800 border-slate-700",
    },
};

export interface DoctorDisplayServingItem {
    token_number: number;
    customer_name?: string | null;
    mr_number_display?: string | null;
}

export interface DoctorDisplayWaitingItem {
    token_number: number;
    customer_name?: string | null;
}

interface NowServingDoctorDisplayProps {
    doctorName: string;
    roomNumber?: string | null;
    departmentName?: string | null;
    floorName?: string | null;
    doctorStatus?: string | null;
    prefix: string;
    isActive: boolean;
    isPaused: boolean;
    isConnected: boolean;
    servingTokens: DoctorDisplayServingItem[];
    waitingTokens: DoctorDisplayWaitingItem[];
    waitingCount: number;
    announcement?: string | null;
    hospitalSettings?: Partial<HospitalSettings> | null;
    qrUrl?: string | null;
    theme?: "light" | "dark";
    soundEnabled?: boolean;
    onToggleSound?: () => void;
    onToggleTheme?: () => void;
}

export function NowServingDoctorDisplay({
    doctorName,
    roomNumber,
    departmentName,
    floorName,
    doctorStatus = "available",
    prefix,
    isActive,
    isPaused,
    isConnected,
    servingTokens,
    waitingTokens,
    waitingCount,
    announcement,
    hospitalSettings,
    qrUrl,
    theme = "light",
    soundEnabled,
    onToggleSound,
    onToggleTheme,
}: NowServingDoctorDisplayProps) {
    const isDark = theme === "dark";
    const showQr = hospitalSettings?.show_qr_on_display ?? true;
    const showPatientName = hospitalSettings?.show_patient_name_on_display ?? true;
    const showMrNo = Boolean(hospitalSettings?.show_mr_no_on_display);

    const [clock, setClock] = useState({ date: "", time: "" });
    useEffect(() => {
        const tick = () => {
            const now = new Date();
            setClock({
                date: now.toLocaleDateString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric" }),
                time: now.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", second: "2-digit", hour12: true }),
            });
        };
        tick();
        const id = setInterval(tick, 1000);
        return () => clearInterval(id);
    }, []);

    const subtitle = [
        roomNumber ? `Room ${roomNumber}` : null,
        departmentName || null,
        floorName || null,
    ]
        .filter(Boolean)
        .join(" · ");

    const docMeta = DOCTOR_STATUS_META[doctorStatus || "available"] || DOCTOR_STATUS_META.available;
    const statusLabel = !isConnected ? "OFFLINE" : isPaused ? "PAUSED" : !isActive ? "CLOSED" : "LIVE";
    const liveDot = !isConnected ? "bg-red-400" : isPaused ? "bg-amber-400" : !isActive ? "bg-slate-400" : "bg-emerald-400 animate-pulse";

    const visibleWaiting = waitingTokens.slice(0, 8);
    const overflowCount = Math.max(0, waitingCount - visibleWaiting.length);

    return (
        <div
            className={`min-h-screen w-full flex flex-col select-none overflow-x-hidden transition-colors duration-300 ${
                isDark ? "bg-slate-950 text-slate-100" : "bg-[#f9fafb] text-[#111827]"
            }`}
        >
            {/* ── Official Q4Queue Indigo Header ─────────────────────────── */}
            <header
                className={`w-full px-6 sm:px-10 py-4 sm:py-5 border-b flex items-center justify-between gap-4 shrink-0 ${
                    isDark
                        ? "bg-slate-900 border-slate-800 text-white"
                        : "bg-white border-slate-200 text-[#111827] shadow-xs"
                }`}
            >
                <div className="flex items-center gap-4 min-w-0">
                    <div className="w-1.5 h-12 rounded-full bg-indigo-600 shrink-0" />
                    <div className="min-w-0">
                        <div className="flex items-center gap-3 flex-wrap">
                            <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight leading-tight truncate">
                                {doctorName}
                            </h1>
                            <span
                                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border ${
                                    isDark
                                        ? "bg-indigo-500/15 text-indigo-300 border-indigo-500/30"
                                        : "bg-indigo-50 text-indigo-700 border-indigo-200"
                                }`}
                            >
                                <span className={`w-2 h-2 rounded-full ${liveDot}`} />
                                {statusLabel}
                            </span>
                            <span
                                className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${
                                    isDark ? `${docMeta.bgDark} ${docMeta.textDark}` : `${docMeta.bgLight} ${docMeta.textLight}`
                                }`}
                            >
                                <span className={`w-1.5 h-1.5 rounded-full ${docMeta.dot}`} />
                                {docMeta.label}
                            </span>
                        </div>
                        {subtitle && (
                            <p className={`text-sm sm:text-base font-medium mt-0.5 truncate ${isDark ? "text-slate-400" : "text-[#6b7280]"}`}>
                                {subtitle}
                            </p>
                        )}
                    </div>
                </div>

                <div className="flex items-center gap-4 sm:gap-5 shrink-0">
                    {(onToggleSound || onToggleTheme) && (
                        <div className="hidden sm:flex items-center gap-2">
                            {onToggleSound && (
                                <button
                                    type="button"
                                    onClick={onToggleSound}
                                    className={`w-9 h-9 rounded-xl border flex items-center justify-center transition-colors cursor-pointer ${
                                        isDark
                                            ? "border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700"
                                            : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-indigo-50 hover:text-indigo-600"
                                    }`}
                                    aria-label={soundEnabled ? "Mute alerts" : "Enable alerts"}
                                >
                                    {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                                </button>
                            )}
                            {onToggleTheme && (
                                <button
                                    type="button"
                                    onClick={onToggleTheme}
                                    className={`w-9 h-9 rounded-xl border flex items-center justify-center transition-colors cursor-pointer ${
                                        isDark
                                            ? "border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700"
                                            : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-indigo-50 hover:text-indigo-600"
                                    }`}
                                    aria-label="Toggle theme"
                                >
                                    {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                                </button>
                            )}
                        </div>
                    )}

                    <div className={`text-right pl-4 border-l ${isDark ? "border-slate-800" : "border-slate-200"}`}>
                        <div className="text-lg sm:text-2xl font-bold tabular-nums leading-tight">{clock.time || "—"}</div>
                        <div className={`text-xs sm:text-sm font-medium tabular-nums ${isDark ? "text-slate-400" : "text-[#6b7280]"}`}>
                            {clock.date}
                        </div>
                    </div>
                </div>
            </header>

            {/* ── Main Content: Now Serving Patient + Next Waiting ────────── */}
            <main className="flex-1 w-full max-w-[1680px] mx-auto px-5 sm:px-8 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6 min-h-0">
                {/* Left 70%: NOW SERVING (Patient Name + Token) */}
                <section className="lg:col-span-8 flex flex-col gap-4 min-h-0">
                    <div
                        className={`flex-1 rounded-3xl border p-6 sm:p-10 flex flex-col justify-between transition-colors ${
                            isDark
                                ? "bg-slate-900 border-slate-800 shadow-2xl"
                                : "bg-white border-slate-200 shadow-sm"
                        }`}
                    >
                        <div className="flex items-center justify-between gap-4">
                            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-indigo-600 text-white text-xs sm:text-sm font-extrabold uppercase tracking-widest">
                                <span className="w-2 h-2 rounded-full bg-emerald-300 animate-pulse" />
                                Now Serving
                            </div>
                            {roomNumber && (
                                <span
                                    className={`px-3.5 py-1.5 rounded-xl text-xs sm:text-sm font-bold border ${
                                        isDark
                                            ? "bg-slate-800 border-slate-700 text-slate-200"
                                            : "bg-indigo-50 border-indigo-200 text-indigo-700"
                                    }`}
                                >
                                    Room {roomNumber}
                                </span>
                            )}
                        </div>

                        {servingTokens.length === 0 ? (
                            <div className="flex-1 flex flex-col items-center justify-center text-center py-12">
                                <div
                                    className={`w-20 h-20 rounded-2xl flex items-center justify-center mb-5 ${
                                        isDark ? "bg-indigo-500/15 text-indigo-300" : "bg-indigo-50 text-indigo-600"
                                    }`}
                                >
                                    <UserRound className="w-10 h-10" />
                                </div>
                                <p className="text-2xl sm:text-4xl font-extrabold tracking-tight">
                                    Ready for Next Patient
                                </p>
                                <p className={`text-sm sm:text-lg mt-2 ${isDark ? "text-slate-400" : "text-[#6b7280]"}`}>
                                    Called patients will appear here automatically.
                                </p>
                            </div>
                        ) : servingTokens.length === 1 ? (
                            <div className="flex-1 flex flex-col md:flex-row items-center justify-between gap-8 py-6">
                                <div className="min-w-0 flex-1 text-center md:text-left">
                                    <div
                                        className={`text-xs font-bold uppercase tracking-[0.18em] mb-2 ${
                                            isDark ? "text-indigo-300" : "text-indigo-600"
                                        }`}
                                    >
                                        {showPatientName && servingTokens[0].customer_name
                                            ? "Patient Name"
                                            : "Proceed to Room"}
                                    </div>
                                    <div className="text-4xl sm:text-6xl xl:text-7xl font-black tracking-tight leading-tight break-words">
                                        {showPatientName && servingTokens[0].customer_name
                                            ? servingTokens[0].customer_name
                                            : `Token ${prefix}${servingTokens[0].token_number}`}
                                    </div>
                                    {showMrNo && servingTokens[0].mr_number_display && (
                                        <div
                                            className={`mt-4 inline-flex items-center gap-2 px-4 py-1.5 rounded-xl font-mono text-sm sm:text-lg font-bold border ${
                                                isDark
                                                    ? "bg-slate-800 border-slate-700 text-slate-200"
                                                    : "bg-slate-50 border-slate-200 text-slate-700"
                                            }`}
                                        >
                                            <span className="text-[11px] font-sans uppercase tracking-wider text-slate-400">
                                                MR No
                                            </span>
                                            <span>{servingTokens[0].mr_number_display}</span>
                                        </div>
                                    )}
                                </div>

                                <div className="shrink-0 bg-indigo-600 text-white rounded-3xl px-10 py-8 sm:px-12 sm:py-10 flex flex-col items-center justify-center shadow-lg min-w-[200px] sm:min-w-[260px]">
                                    <span className="text-xs font-bold uppercase tracking-[0.2em] text-indigo-100 mb-1">
                                        Token
                                    </span>
                                    <span className="text-6xl sm:text-8xl font-black tabular-nums leading-none tracking-tight">
                                        {prefix}
                                        {servingTokens[0].token_number}
                                    </span>
                                </div>
                            </div>
                        ) : (
                            <div className="flex-1 grid grid-cols-1 md:grid-cols-2 gap-4 py-6 content-center">
                                {servingTokens.map((item) => (
                                    <div
                                        key={`${prefix}-${item.token_number}`}
                                        className={`rounded-2xl border p-5 flex items-center justify-between gap-4 ${
                                            isDark
                                                ? "bg-slate-800/70 border-slate-700"
                                                : "bg-indigo-50/50 border-indigo-100"
                                        }`}
                                    >
                                        <div className="min-w-0">
                                            <div className="text-xl sm:text-2xl font-extrabold truncate">
                                                {showPatientName && item.customer_name
                                                    ? item.customer_name
                                                    : `Patient ${prefix}${item.token_number}`}
                                            </div>
                                            {showMrNo && item.mr_number_display && (
                                                <div className="text-xs font-mono text-slate-500 mt-0.5">
                                                    MR {item.mr_number_display}
                                                </div>
                                            )}
                                        </div>
                                        <div className="bg-indigo-600 text-white rounded-2xl px-5 py-3 text-2xl sm:text-3xl font-black tabular-nums shrink-0">
                                            {prefix}
                                            {item.token_number}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}

                        {announcement && (
                            <div
                                className={`rounded-2xl px-4 py-3 border flex items-center gap-3 text-sm font-semibold ${
                                    isDark
                                        ? "bg-indigo-500/10 border-indigo-500/25 text-indigo-200"
                                        : "bg-indigo-50 border-indigo-200 text-indigo-900"
                                }`}
                            >
                                <span className="px-2 py-0.5 rounded-md bg-indigo-600 text-white text-[10px] font-extrabold uppercase tracking-wider shrink-0">
                                    Notice
                                </span>
                                <span className="truncate">{announcement}</span>
                            </div>
                        )}
                    </div>
                </section>

                {/* Right 30%: WAITING COUNT + NEXT PATIENTS */}
                <aside className="lg:col-span-4 flex flex-col gap-4 min-h-0">
                    <div
                        className={`rounded-3xl border px-6 py-5 flex items-center justify-between ${
                            isDark
                                ? "bg-slate-900 border-slate-800"
                                : "bg-white border-slate-200 shadow-xs"
                        }`}
                    >
                        <div className="flex items-center gap-3">
                            <div
                                className={`w-11 h-11 rounded-2xl flex items-center justify-center ${
                                    isDark ? "bg-indigo-500/15 text-indigo-300" : "bg-indigo-50 text-indigo-600"
                                }`}
                            >
                                <Users className="w-5 h-5" />
                            </div>
                            <div>
                                <div className={`text-xs font-bold uppercase tracking-wider ${isDark ? "text-slate-400" : "text-[#6b7280]"}`}>
                                    Waiting
                                </div>
                                <div className="text-xs text-slate-400">Patients in queue</div>
                            </div>
                        </div>
                        <div className="text-4xl sm:text-5xl font-black text-indigo-600 dark:text-indigo-400 tabular-nums leading-none">
                            {waitingCount}
                        </div>
                    </div>

                    <div
                        className={`flex-1 rounded-3xl border p-5 flex flex-col min-h-0 ${
                            isDark
                                ? "bg-slate-900 border-slate-800"
                                : "bg-white border-slate-200 shadow-xs"
                        }`}
                    >
                        <div className="flex items-center justify-between mb-3 px-1">
                            <h2 className={`text-xs font-extrabold uppercase tracking-[0.14em] ${isDark ? "text-slate-400" : "text-[#6b7280]"}`}>
                                Next Waiting
                            </h2>
                            {overflowCount > 0 && (
                                <span className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400">
                                    +{overflowCount} more
                                </span>
                            )}
                        </div>

                        {visibleWaiting.length === 0 ? (
                            <div className={`flex-1 flex items-center justify-center text-sm ${isDark ? "text-slate-500" : "text-slate-400"}`}>
                                No patients currently waiting
                            </div>
                        ) : (
                            <div className="flex-1 flex flex-col gap-2.5 overflow-y-auto">
                                {visibleWaiting.map((t, idx) => (
                                    <div
                                        key={`${prefix}-${t.token_number}`}
                                        className={`rounded-2xl border px-4 py-3 flex items-center justify-between gap-3 ${
                                            idx === 0
                                                ? isDark
                                                    ? "bg-indigo-500/15 border-indigo-500/35"
                                                    : "bg-indigo-50 border-indigo-200"
                                                : isDark
                                                ? "bg-slate-800/50 border-slate-800"
                                                : "bg-slate-50 border-slate-100"
                                        }`}
                                    >
                                        <div className="flex items-center gap-3 min-w-0">
                                            <span
                                                className={`px-3 py-1 rounded-xl text-base sm:text-lg font-black tabular-nums shrink-0 ${
                                                    idx === 0
                                                        ? "bg-indigo-600 text-white"
                                                        : isDark
                                                        ? "bg-slate-700 text-slate-100"
                                                        : "bg-white border border-slate-200 text-indigo-700"
                                                }`}
                                            >
                                                {prefix}
                                                {t.token_number}
                                            </span>
                                            <span
                                                className={`text-sm sm:text-base font-bold truncate ${
                                                    isDark ? "text-slate-100" : "text-[#111827]"
                                                }`}
                                            >
                                                {showPatientName && t.customer_name
                                                    ? t.customer_name
                                                    : "Waiting Patient"}
                                            </span>
                                        </div>
                                        {idx === 0 && (
                                            <span className="text-[10px] font-extrabold uppercase tracking-wider text-indigo-600 dark:text-indigo-300 shrink-0">
                                                Next
                                            </span>
                                        )}
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </aside>
            </main>

            {/* ── Official Footer with Real Q4Queue Logo + QR ────────────── */}
            <footer
                className={`w-full px-6 sm:px-10 py-3 border-t flex items-center justify-between gap-4 shrink-0 ${
                    isDark ? "bg-slate-900 border-slate-800" : "bg-white border-slate-200"
                }`}
            >
                <PoweredByQ4Queue theme={theme} size="sm" />

                {showQr && qrUrl && (
                    <div className="flex items-center gap-3">
                        <div className="hidden sm:block text-right">
                            <div className={`text-xs font-bold ${isDark ? "text-white" : "text-[#111827]"}`}>
                                Scan to join this doctor
                            </div>
                            <div className={`text-[11px] ${isDark ? "text-slate-400" : "text-[#6b7280]"}`}>
                                Instant mobile token
                            </div>
                        </div>
                        <div className="p-1.5 bg-white rounded-lg border border-slate-200 shadow-xs">
                            <QRCodeCanvas value={qrUrl} size={46} level="M" includeMargin={false} />
                        </div>
                    </div>
                )}
            </footer>
        </div>
    );
}
