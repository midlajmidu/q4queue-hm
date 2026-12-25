"use client";

import React, { useEffect, useMemo, useState } from "react";
import { QRCodeCanvas } from "qrcode.react";
import { PoweredByQ4Queue } from "@/components/ui/PoweredByQ4Queue";
import type { HospitalDisplayRow, HospitalSettings } from "@/types/api";

const STATUS_BADGE: Record<string, { label: string; dot: string; text: string }> = {
    available: { label: "Available", dot: "bg-emerald-500", text: "text-emerald-600" },
    in_consult: { label: "In Consult", dot: "bg-blue-500", text: "text-blue-600" },
    in_consultation: { label: "In Consult", dot: "bg-blue-500", text: "text-blue-600" },
    on_break: { label: "On Break", dot: "bg-amber-500", text: "text-amber-600" },
    on_rounds: { label: "On Rounds", dot: "bg-sky-500", text: "text-sky-600" },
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
        <div className="min-h-screen w-full bg-[#f5f6f8] text-[#111827] flex flex-col select-none overflow-x-hidden">
            {/* ── Clean Q4Queue Header (Matches Dining & Gaming Arcade) ───── */}
            <header className="w-full bg-white border-b border-slate-200 px-6 sm:px-10 py-4 sm:py-5 shadow-xs flex items-center justify-between gap-4 shrink-0">
                <div className="flex items-center gap-4 min-w-0">
                    <div className="w-1.5 h-11 rounded-full bg-blue-400 shrink-0" />
                    <div className="min-w-0">
                        <div className="flex items-center gap-3 flex-wrap">
                            <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight leading-tight truncate text-[#111827]">
                                {title}
                            </h1>
                            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-[#eff6ff] text-[#2563eb] border border-[#dbeafe]">
                                <span className={`w-2 h-2 rounded-full ${isConnected ? "bg-emerald-500 animate-pulse" : "bg-rose-400"}`} />
                                {isConnected ? "LIVE" : "RECONNECTING"}
                            </span>
                        </div>
                        {subtitle && (
                            <p className="text-sm sm:text-base font-medium text-[#64748b] mt-0.5 truncate">
                                {subtitle}
                            </p>
                        )}
                    </div>
                </div>

                <div className="flex items-center gap-6 shrink-0 text-right">
                    <div className="hidden md:block">
                        <div className="text-[11px] font-bold uppercase tracking-widest text-[#64748b]">Waiting</div>
                        <div className="text-3xl font-black text-[#2563eb] tabular-nums leading-none mt-0.5">{totalWaiting}</div>
                    </div>
                    <div className="border-l border-slate-200 pl-5">
                        <div className="text-lg sm:text-2xl font-bold tabular-nums leading-tight text-[#111827]">{clock.time || "—"}</div>
                        <div className="text-xs sm:text-sm font-medium text-[#64748b] tabular-nums">{clock.date}</div>
                    </div>
                </div>
            </header>

            {/* ── Main Board Card (Matches Dining Board Soft Light Blue Style) ── */}
            <main className="flex-1 w-full max-w-[1680px] mx-auto px-4 sm:px-8 py-5 sm:py-6 flex flex-col gap-4 min-h-0">
                <div className="flex-1 flex flex-col min-h-0 overflow-hidden rounded-[20px] border border-[#e2e8f0] bg-white p-2.5 lg:p-3.5 shadow-[0_8px_32px_rgba(59,130,246,0.05)]">
                    {/* Column Header Bar */}
                    <div className={`grid ${gridCols} shrink-0 rounded-t-[14px] overflow-hidden border-b border-[#dbeafe] bg-[#eff6ff] text-[#64748b] text-xs lg:text-sm xl:text-[15px] font-bold uppercase tracking-[0.08em] select-none`}>
                        <div className="px-4 lg:px-6 py-3.5 lg:py-4 flex items-center justify-center">
                            Room No
                        </div>
                        <div className="px-6 lg:px-8 py-3.5 lg:py-4 flex items-center border-l border-[#dbeafe]">
                            Doctor
                        </div>
                        {showMrNo && (
                            <div className="px-4 lg:px-6 py-3.5 lg:py-4 flex items-center justify-center border-l border-[#dbeafe]">
                                MR No
                            </div>
                        )}
                        <div className="px-4 lg:px-6 py-3.5 lg:py-4 flex items-center justify-center border-l border-[#dbeafe]">
                            Token
                        </div>
                    </div>

                    {/* Doctor Rows */}
                    {visibleRows.length === 0 ? (
                        <div className="flex-1 flex flex-col items-center justify-center py-20 text-center">
                            <div className="text-xl sm:text-2xl font-bold text-[#111827]">No Active Doctor Queues</div>
                            <p className="text-sm text-[#64748b] mt-2">
                                Consultations will appear here automatically once sessions open.
                            </p>
                        </div>
                    ) : (
                        <div className="flex-1 flex flex-col">
                            {visibleRows.map((row, index) => {
                                const hasServing = row.current_token_number !== null && row.current_token_number !== undefined;
                                const badge = STATUS_BADGE[row.doctor_status] || STATUS_BADGE.available;
                                const initials = (row.doctor_name || row.queue_name || "DR")
                                    .replace(/^dr\.?\s*/i, "")
                                    .trim()
                                    .slice(0, 2)
                                    .toUpperCase();
                                const isLast = index === visibleRows.length - 1;

                                return (
                                    <div
                                        key={row.queue_id}
                                        className={`grid ${gridCols} items-stretch min-h-[84px] sm:min-h-[96px] ${!isLast ? "border-b border-[#e2e8f0]" : ""}`}
                                    >
                                        {/* ROOM NO */}
                                        <div className={`bg-[#eff6ff] text-[#111827] flex flex-col items-center justify-center px-3 py-3 ${isLast ? "rounded-bl-[14px]" : "border-b-[3px] border-white"}`}>
                                            <span className="text-2xl sm:text-4xl font-extrabold tracking-tight tabular-nums leading-none">
                                                {row.room_number || "—"}
                                            </span>
                                            {row.floor_name && (
                                                <span className="text-[11px] sm:text-xs font-semibold text-[#64748b] mt-1 truncate max-w-full">
                                                    {row.floor_name}
                                                </span>
                                            )}
                                        </div>

                                        {/* DOCTOR */}
                                        <div className="bg-white border-l border-[#e2e8f0] px-5 sm:px-7 py-3 flex items-center justify-between gap-4 min-w-0">
                                            <div className="flex items-center gap-3.5 sm:gap-5 min-w-0">
                                                <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-full overflow-hidden bg-[#eff6ff] border border-[#dbeafe] flex items-center justify-center shrink-0">
                                                    {row.doctor_photo_url ? (
                                                        <img
                                                            src={row.doctor_photo_url}
                                                            alt={row.doctor_name}
                                                            className="w-full h-full object-cover"
                                                        />
                                                    ) : (
                                                        <span className="text-sm sm:text-lg font-extrabold text-[#2563eb]">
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
                                                            <span className="text-xs sm:text-sm font-semibold text-[#64748b] truncate">
                                                                {row.department_name}
                                                            </span>
                                                        )}
                                                        <span className={`inline-flex items-center gap-1.5 text-[11px] sm:text-xs font-bold ${badge.text}`}>
                                                            <span className={`w-2 h-2 rounded-full ${badge.dot}`} />
                                                            {row.is_paused ? "Paused" : !row.is_session_open ? "Closed" : badge.label}
                                                        </span>
                                                        {row.cap_reached && (
                                                            <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full bg-rose-50 text-rose-600 border border-rose-200">
                                                                OPD Full
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>

                                            {row.waiting_count > 0 && (
                                                <div className="hidden xl:flex flex-col items-end shrink-0">
                                                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#64748b]">Waiting</span>
                                                    <span className="text-xl font-extrabold text-[#2563eb] tabular-nums leading-tight">
                                                        {row.waiting_count}
                                                    </span>
                                                </div>
                                            )}
                                        </div>

                                        {/* MR NO */}
                                        {showMrNo && (
                                            <div className="bg-white border-l border-[#e2e8f0] flex items-center justify-center px-3 py-3">
                                                {hasServing && row.mr_number_display ? (
                                                    <span className="inline-flex items-center justify-center rounded-full bg-[#f0f7ff] border border-[#dbeafe] px-4 py-2 text-sm sm:text-lg font-mono font-bold tracking-wide text-[#1e40af] truncate max-w-full">
                                                        {row.mr_number_display}
                                                    </span>
                                                ) : null}
                                            </div>
                                        )}

                                        {/* TOKEN */}
                                        <div className={`bg-white border-l border-[#e2e8f0] flex items-center justify-center px-3 py-3 ${isLast ? "rounded-br-[14px]" : ""}`}>
                                            {hasServing ? (
                                                <span className="inline-flex min-w-[96px] sm:min-w-[132px] items-center justify-center rounded-full bg-[#eff6ff] border border-[#bfdbfe] px-5 sm:px-7 py-2 sm:py-2.5 text-2xl sm:text-4xl font-extrabold text-[#2563eb] tabular-nums leading-none tracking-tight">
                                                    {row.prefix ? `${row.prefix}` : ""}{row.current_token_number}
                                                </span>
                                            ) : null}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>

                {/* Optional Waiting Strip */}
                {waitingStripTokens && waitingStripTokens.length > 0 && (
                    <div className="bg-white border border-[#e2e8f0] rounded-2xl px-5 py-3 flex items-center gap-4 overflow-hidden shadow-xs">
                        <span className="text-xs font-extrabold uppercase tracking-widest text-[#64748b] shrink-0">
                            Next Waiting
                        </span>
                        <div className="flex items-center gap-2.5 overflow-x-auto">
                            {waitingStripTokens.slice(0, 12).map((t) => (
                                <span
                                    key={`${t.prefix}-${t.token_number}`}
                                    className="px-3.5 py-1.5 rounded-full bg-[#eff6ff] border border-[#dbeafe] text-[#2563eb] font-extrabold text-base sm:text-lg tabular-nums shrink-0"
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
                                    className={`h-2 rounded-full transition-all ${idx === page ? "w-6 bg-blue-500" : "w-2 bg-blue-100"}`}
                                />
                            ))}
                            <span className="ml-2 text-xs font-semibold text-[#64748b] tabular-nums">
                                Page {page + 1}/{totalPages}
                            </span>
                        </div>
                    )}
                </div>

                {showQr && qrUrl && (
                    <div className="flex items-center gap-3">
                        <div className="hidden sm:block text-right">
                            <div className="text-xs font-bold text-[#111827]">{qrLabel}</div>
                            <div className="text-[11px] text-[#64748b]">Instant mobile token</div>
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
