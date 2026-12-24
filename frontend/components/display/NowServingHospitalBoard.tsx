"use client";

import React, { useEffect, useMemo, useState } from "react";
import { QRCodeCanvas } from "qrcode.react";
import { PoweredByQ4Queue } from "@/components/ui/PoweredByQ4Queue";
import type { HospitalDisplayRow, HospitalSettings } from "@/types/api";

const STATUS_BADGE: Record<string, { label: string; dot: string; text: string }> = {
    available: { label: "Available", dot: "bg-emerald-500", text: "text-emerald-600" },
    in_consult: { label: "In Consult", dot: "bg-indigo-600", text: "text-indigo-600" },
    in_consultation: { label: "In Consult", dot: "bg-indigo-600", text: "text-indigo-600" },
    on_break: { label: "On Break", dot: "bg-amber-500", text: "text-amber-600" },
    on_rounds: { label: "On Rounds", dot: "bg-indigo-500", text: "text-indigo-600" },
    emergency_away: { label: "On Rounds", dot: "bg-rose-500", text: "text-rose-600" },
    off_duty: { label: "Off Duty", dot: "bg-slate-400", text: "text-slate-500" },
    ended: { label: "Ended", dot: "bg-slate-400", text: "text-slate-500" },
};

interface NowServingHospitalBoardProps {
    title: string;
    subtitle?: string | null;
    rows: HospitalDisplayRow[];
    hospitalSettings?: Partial<HospitalSettings>;
    qrUrl?: string | null;
    qrLabel?: string;
    isConnected?: boolean;
    pageSize?: number;
    waitingStripTokens?: Array<{ token_number: number; prefix: string }>;
}

export function NowServingHospitalBoard({
    title,
    subtitle,
    rows,
    hospitalSettings,
    qrUrl,
    qrLabel = "Scan to join queue",
    isConnected = true,
    pageSize = 7,
    waitingStripTokens,
}: NowServingHospitalBoardProps) {
    const showMrNo = Boolean(hospitalSettings?.show_mr_no_on_display);
    const showQr = hospitalSettings?.show_qr_on_display ?? true;
    const rotateMs = Math.max(4, Math.min(120, hospitalSettings?.display_rotate_seconds || 10)) * 1000;

    const [clock, setClock] = useState({ date: "", time: "" });
    const [page, setPage] = useState(0);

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

    const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
    useEffect(() => {
        if (page >= totalPages) setPage(0);
    }, [page, totalPages]);

    useEffect(() => {
        if (totalPages <= 1) return;
        const id = setInterval(() => {
            setPage((prev) => (prev + 1) % totalPages);
        }, rotateMs);
        return () => clearInterval(id);
    }, [totalPages, rotateMs]);

    const visibleRows = useMemo(() => {
        const start = page * pageSize;
        return rows.slice(start, start + pageSize);
    }, [rows, page, pageSize]);

    const totalWaiting = useMemo(
        () => rows.reduce((sum, r) => sum + (r.waiting_count || 0), 0),
        [rows]
    );

    const gridCols = showMrNo
        ? "grid-cols-[minmax(90px,13%)_minmax(0,1fr)_minmax(150px,22%)_minmax(100px,14%)]"
        : "grid-cols-[minmax(100px,15%)_minmax(0,1fr)_minmax(120px,18%)]";

    return (
        <div className="min-h-screen w-full bg-[#f9fafb] text-[#111827] flex flex-col select-none overflow-x-hidden">
            {/* ── Official Q4Queue Brand Header ──────────────────────────── */}
            <header className="w-full bg-white border-b border-slate-200 px-6 sm:px-10 py-4 sm:py-5 shadow-xs flex items-center justify-between gap-4 shrink-0">
                <div className="flex items-center gap-4 min-w-0">
                    <div className="w-1.5 h-12 rounded-full bg-indigo-600 shrink-0" />
                    <div className="min-w-0">
                        <div className="flex items-center gap-3 flex-wrap">
                            <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight leading-tight truncate text-[#111827]">
                                {title}
                            </h1>
                            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                                <span className={`w-2 h-2 rounded-full ${isConnected ? "bg-emerald-500 animate-pulse" : "bg-rose-400"}`} />
                                {isConnected ? "LIVE" : "RECONNECTING"}
                            </span>
                        </div>
                        {subtitle && (
                            <p className="text-sm sm:text-base font-medium text-[#6b7280] mt-0.5 truncate">
                                {subtitle}
                            </p>
                        )}
                    </div>
                </div>

                <div className="flex items-center gap-6 shrink-0 text-right">
                    <div className="hidden md:block">
                        <div className="text-[11px] font-bold uppercase tracking-widest text-[#6b7280]">Waiting</div>
                        <div className="text-3xl font-black text-indigo-600 tabular-nums leading-none mt-0.5">{totalWaiting}</div>
                    </div>
                    <div className="border-l border-slate-200 pl-5">
                        <div className="text-lg sm:text-2xl font-bold tabular-nums leading-tight text-[#111827]">{clock.time || "—"}</div>
                        <div className="text-xs sm:text-sm font-medium text-[#6b7280] tabular-nums">{clock.date}</div>
                    </div>
                </div>
            </header>

            {/* ── Main Board Table (ROOM NO | DOCTOR | MR NO | TOKEN) ───── */}
            <main className="flex-1 w-full max-w-[1680px] mx-auto px-4 sm:px-8 py-5 sm:py-6 flex flex-col gap-3 min-h-0">
                {/* Column Header Pill Row */}
                <div className={`grid ${gridCols} items-center gap-2 sm:gap-3 px-2`}>
                    <div className="bg-indigo-600 text-white text-xs sm:text-base font-extrabold uppercase tracking-wider text-center py-2.5 px-3 rounded-xl shadow-xs">
                        Room No
                    </div>
                    <div className="bg-white border border-slate-200 text-[#111827] text-xs sm:text-base font-extrabold uppercase tracking-wider px-5 py-2.5 rounded-xl shadow-xs">
                        Doctor
                    </div>
                    {showMrNo && (
                        <div className="bg-indigo-600 text-white text-xs sm:text-base font-extrabold uppercase tracking-wider text-center py-2.5 px-3 rounded-xl shadow-xs">
                            MR No
                        </div>
                    )}
                    <div className="bg-indigo-600 text-white text-xs sm:text-base font-extrabold uppercase tracking-wider text-center py-2.5 px-3 rounded-xl shadow-xs">
                        Token
                    </div>
                </div>

                {/* Doctor Rows */}
                {visibleRows.length === 0 ? (
                    <div className="flex-1 bg-white border border-slate-200 rounded-2xl flex flex-col items-center justify-center py-20 text-center shadow-xs">
                        <div className="text-xl sm:text-2xl font-bold text-[#111827]">No Active Doctor Queues</div>
                        <p className="text-sm text-[#6b7280] mt-2">
                            Consultations will appear here automatically once sessions open.
                        </p>
                    </div>
                ) : (
                    <div className="flex-1 flex flex-col gap-2.5 sm:gap-3">
                        {visibleRows.map((row) => {
                            const hasServing = row.current_token_number !== null && row.current_token_number !== undefined;
                            const badge = STATUS_BADGE[row.doctor_status] || STATUS_BADGE.available;
                            const initials = (row.doctor_name || row.queue_name || "DR")
                                .replace(/^dr\.?\s*/i, "")
                                .trim()
                                .slice(0, 2)
                                .toUpperCase();

                            return (
                                <div
                                    key={row.queue_id}
                                    className={`grid ${gridCols} items-stretch gap-2 sm:gap-3 min-h-[76px] sm:min-h-[88px] transition-all duration-300`}
                                >
                                    {/* ROOM NO */}
                                    <div className="bg-indigo-600 text-white rounded-2xl flex flex-col items-center justify-center px-2 shadow-sm">
                                        <span className="text-xl sm:text-3xl font-black tracking-tight tabular-nums leading-none">
                                            {row.room_number || "—"}
                                        </span>
                                        {row.floor_name && (
                                            <span className="text-[10px] sm:text-[11px] font-semibold text-indigo-100 mt-1 truncate max-w-full">
                                                {row.floor_name}
                                            </span>
                                        )}
                                    </div>

                                    {/* DOCTOR */}
                                    <div className="bg-indigo-50/70 border border-indigo-200/80 rounded-2xl px-4 sm:px-6 py-2.5 flex items-center justify-between gap-4 shadow-xs min-w-0">
                                        <div className="flex items-center gap-3.5 sm:gap-5 min-w-0">
                                            <div className="w-12 h-12 sm:w-16 sm:h-16 rounded-full overflow-hidden bg-white border-2 border-white shadow-sm flex items-center justify-center shrink-0">
                                                {row.doctor_photo_url ? (
                                                    <img
                                                        src={row.doctor_photo_url}
                                                        alt={row.doctor_name}
                                                        className="w-full h-full object-cover"
                                                    />
                                                ) : (
                                                    <span className="text-base sm:text-xl font-black text-indigo-600">
                                                        {initials}
                                                    </span>
                                                )}
                                            </div>
                                            <div className="min-w-0">
                                                <div className="text-lg sm:text-2xl lg:text-[28px] font-extrabold text-[#111827] tracking-tight truncate uppercase">
                                                    {row.doctor_name}
                                                </div>
                                                <div className="flex items-center gap-2.5 mt-0.5 flex-wrap">
                                                    {row.department_name && (
                                                        <span className="text-xs sm:text-sm font-semibold text-[#6b7280] truncate">
                                                            {row.department_name}
                                                        </span>
                                                    )}
                                                    <span className={`inline-flex items-center gap-1.5 text-[11px] sm:text-xs font-bold ${badge.text}`}>
                                                        <span className={`w-2 h-2 rounded-full ${badge.dot}`} />
                                                        {row.is_paused ? "Paused" : !row.is_session_open ? "Closed" : badge.label}
                                                    </span>
                                                    {row.cap_reached && (
                                                        <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 border border-rose-200">
                                                            OPD Full
                                                        </span>
                                                    )}
                                                </div>
                                            </div>
                                        </div>

                                        {row.waiting_count > 0 && (
                                            <div className="hidden xl:flex flex-col items-end shrink-0">
                                                <span className="text-[10px] font-bold uppercase tracking-wider text-[#6b7280]">Waiting</span>
                                                <span className="text-xl font-black text-indigo-600 tabular-nums leading-tight">
                                                    {row.waiting_count}
                                                </span>
                                            </div>
                                        )}
                                    </div>

                                    {/* MR NO (blank when idle or hidden) */}
                                    {showMrNo && (
                                        <div className="bg-indigo-700 text-white rounded-2xl flex items-center justify-center px-3 shadow-sm">
                                            <span className="text-sm sm:text-lg lg:text-xl font-mono font-bold tracking-wide truncate">
                                                {hasServing && row.mr_number_display ? row.mr_number_display : ""}
                                            </span>
                                        </div>
                                    )}

                                    {/* TOKEN (blank box when idle) */}
                                    <div className="bg-indigo-700 text-white rounded-2xl flex items-center justify-center px-3 shadow-sm">
                                        {hasServing ? (
                                            <span className="text-3xl sm:text-5xl font-black tabular-nums leading-none tracking-tight">
                                                {row.prefix ? `${row.prefix}` : ""}{row.current_token_number}
                                            </span>
                                        ) : null}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}

                {/* Optional Waiting Strip */}
                {waitingStripTokens && waitingStripTokens.length > 0 && (
                    <div className="bg-white border border-slate-200 rounded-2xl px-5 py-3 flex items-center gap-4 overflow-hidden shadow-xs">
                        <span className="text-xs font-extrabold uppercase tracking-widest text-[#6b7280] shrink-0">
                            Next Waiting
                        </span>
                        <div className="flex items-center gap-2.5 overflow-x-auto">
                            {waitingStripTokens.slice(0, 12).map((t) => (
                                <span
                                    key={`${t.prefix}-${t.token_number}`}
                                    className="px-3.5 py-1.5 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-700 font-black text-base sm:text-lg tabular-nums shrink-0"
                                >
                                    {t.prefix}{t.token_number}
                                </span>
                            ))}
                        </div>
                    </div>
                )}
            </main>

            {/* ── Official Footer Bar (Pagination + Corner QR + Real Logo) ── */}
            <footer className="w-full bg-white border-t border-slate-200 px-6 sm:px-10 py-3 flex items-center justify-between gap-4 shrink-0">
                <div className="flex items-center gap-4">
                    <PoweredByQ4Queue theme="light" size="sm" />
                    {totalPages > 1 && (
                        <div className="flex items-center gap-1.5">
                            {Array.from({ length: totalPages }).map((_, idx) => (
                                <span
                                    key={idx}
                                    className={`h-2 rounded-full transition-all ${idx === page ? "w-6 bg-indigo-600" : "w-2 bg-indigo-200"}`}
                                />
                            ))}
                            <span className="ml-2 text-xs font-semibold text-[#6b7280] tabular-nums">
                                Page {page + 1}/{totalPages}
                            </span>
                        </div>
                    )}
                </div>

                {showQr && qrUrl && (
                    <div className="flex items-center gap-3">
                        <div className="hidden sm:block text-right">
                            <div className="text-xs font-bold text-[#111827]">{qrLabel}</div>
                            <div className="text-[11px] text-[#6b7280]">Instant mobile token</div>
                        </div>
                        <div className="p-1.5 bg-white rounded-lg border border-slate-200 shadow-xs">
                            <QRCodeCanvas value={qrUrl} size={48} level="M" includeMargin={false} />
                        </div>
                    </div>
                )}
            </footer>
        </div>
    );
}
