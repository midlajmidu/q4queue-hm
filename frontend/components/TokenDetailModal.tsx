"use client";

import React, { useState, useEffect } from "react";
import ModalPortal from "@/components/ui/ModalPortal";
import { ApiError, api } from "@/lib/api";
import { useBranchTimezone } from "@/context/BranchTimezoneContext";
import { fmtTime, fmtDateTime } from "@/lib/tzformat";
import { formatDisplayPhone } from "@/components/dine/floorLabels";

export interface TokenDetailData {
    id?: string;
    token_number: number;
    prefix?: string;
    customer_name: string;

    customer_phone: string;
    pax_count?: number;
    status: string;
    created_at?: string | null;
    served_at?: string | null;
    completed_at?: string | null;
    entry_type?: "manual" | "qr" | "auto" | "appointment" | null;
    queue_name?: string;
    removed_by?: string | null;
    assigned_line?: number | null;
    shared_lines?: number[];
    completed_lines?: number[];
    called_via_invite?: boolean;
    served_by_staff_name?: string | null;
    completed_by_staff_name?: string | null;
    deleted_at?: string | null;
    skipped_at?: string | null;
    recalled_at?: string | null;
    custom_data?: Record<string, any> | null;
    field_schema?: Array<{ key: string; label: string; type?: string; options?: string[] }> | null;
    appointment_time?: string | null;
    appointment_date?: string | null;
    appointment_booking_ref?: string | null;
    payment_status?: "pending" | "unpaid" | "paid";
}

interface TokenDetailModalProps {
    token: TokenDetailData | null;
    onClose: () => void;
    onRecall?: () => void;
    onRemove?: () => void;
    onUndo?: () => void;
    isDineMode?: boolean;
    readOnly?: boolean;
    tables?: Array<{ id: number; name: string }>;
    onUpdatePaymentStatus?: (tokenId: string, nextStatus: "pending" | "unpaid" | "paid") => void | Promise<void>;
}


function calcWaitingTime(
    created?: string | null,
    served?: string | null,
    status?: string,
    skippedAt?: string | null,
    deletedAt?: string | null,
    nowMs: number = Date.now()
): string {
    if (!created) return "—";
    const startMs = new Date(created).getTime();
    if (isNaN(startMs)) return "—";

    const s = status?.toLowerCase();
    let endMs: number;
    if (served) {
        endMs = new Date(served).getTime();
    } else if (s === "skipped" && skippedAt) {
        endMs = new Date(skippedAt).getTime();
    } else if (s === "deleted" && deletedAt) {
        endMs = new Date(deletedAt).getTime();
    } else if (s === "skipped" || s === "deleted") {
        return "—";
    } else {
        // Active waiting token: calculate real elapsed wait time from created_at until current moment
        endMs = nowMs;
    }

    const diffMs = endMs - startMs;
    if (diffMs < 0) return "< 1 min";

    const totalSecs = Math.floor(diffMs / 1000);
    const mins = Math.floor(totalSecs / 60);
    const hours = Math.floor(mins / 60);

    if (hours >= 24) {
        const days = Math.floor(hours / 24);
        const remHours = hours % 24;
        return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
    }
    if (hours > 0) {
        const remMins = mins % 60;
        return remMins > 0 ? `${hours}h ${remMins}m` : `${hours}h`;
    }
    if (mins === 0) {
        return "< 1 min";
    }
    return `${mins} min${mins !== 1 ? "s" : ""}`;
}

function calcServiceTime(served?: string | null, completed?: string | null, nowMs: number = Date.now()): string {
    if (!served) return "—";
    const startMs = new Date(served).getTime();
    if (isNaN(startMs)) return "—";

    const endMs = completed ? new Date(completed).getTime() : nowMs;
    const diffMs = endMs - startMs;
    if (diffMs < 0) return "< 1 min";

    const totalSecs = Math.floor(diffMs / 1000);
    const mins = Math.floor(totalSecs / 60);
    const hours = Math.floor(mins / 60);

    if (hours >= 24) {
        const days = Math.floor(hours / 24);
        const remHours = hours % 24;
        return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
    }
    if (hours > 0) {
        const remMins = mins % 60;
        return remMins > 0 ? `${hours}h ${remMins}m` : `${hours}h`;
    }
    if (mins === 0) {
        return "< 1 min";
    }
    return `${mins} min${mins !== 1 ? "s" : ""}`;
}

const STATUS_STYLES: Record<string, { badge: string; dot: string; label: string }> = {
    waiting: { badge: "bg-white/15 text-white border border-white/25 backdrop-blur-sm", dot: "bg-white", label: "Waiting" },
    serving: { badge: "bg-white/15 text-white border border-white/25 backdrop-blur-sm", dot: "bg-sky-300", label: "Serving" },
    done: { badge: "bg-emerald-500/25 text-white border border-emerald-300/40 backdrop-blur-sm", dot: "bg-emerald-300", label: "Completed" },
    skipped: { badge: "bg-white/10 text-white/90 border border-white/20 backdrop-blur-sm", dot: "bg-slate-300", label: "Skipped" },
    deleted: { badge: "bg-rose-500/25 text-white border border-rose-300/40 backdrop-blur-sm", dot: "bg-rose-300", label: "Removed" },
};

const ENTRY_STYLES: Record<string, string> = {
    manual: "bg-violet-100 dark:bg-violet-950/80 text-violet-700 dark:text-violet-300",
    qr: "bg-cyan-100 dark:bg-cyan-950/80 text-cyan-700 dark:text-cyan-300",
    auto: "bg-orange-100 dark:bg-amber-950/80 text-orange-700 dark:text-amber-300",
    appointment: "bg-purple-100 dark:bg-purple-950/80 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800",
};

export default function TokenDetailModal({
    token,
    onClose,
    onRecall,
    onRemove,
    onUndo,
    isDineMode,
    readOnly = false,
    tables,
    onUpdatePaymentStatus,
}: TokenDetailModalProps) {
    const [fullToken, setFullToken] = useState<TokenDetailData | null>(token);
    const [nowMs, setNowMs] = useState<number>(() => Date.now());
    const [isUpdatingPayment, setIsUpdatingPayment] = useState(false);
    const [paymentError, setPaymentError] = useState<string | null>(null);
    const tz = useBranchTimezone();

    const handleTogglePayment = async (newStatus: "pending" | "unpaid" | "paid") => {
        const targetId = fullToken?.id;
        if (!targetId || readOnly || isUpdatingPayment) return;
        setPaymentError(null);
        setIsUpdatingPayment(true);
        try {
            if (onUpdatePaymentStatus) {
                await onUpdatePaymentStatus(targetId, newStatus);
            } else {
                await api.updatePaymentStatus(targetId, newStatus);
            }
            setFullToken((prev) => (prev && prev.id === targetId ? { ...prev, payment_status: newStatus } : prev));
        } catch (err: unknown) {
            const detail = err instanceof ApiError ? err.detail : (err instanceof Error ? err.message : "Failed to update payment status");
            setPaymentError(detail);
            console.error("Failed to update payment status:", err);
        } finally {
            setIsUpdatingPayment(false);
        }
    };

    useEffect(() => {
        setFullToken(token);
        setPaymentError(null);
        setNowMs(Date.now());
    }, [token]);

    useEffect(() => {
        if (!fullToken) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape") onClose();
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [fullToken, onClose]);

    useEffect(() => {
        const s = fullToken?.status?.toLowerCase();
        if (s === "waiting" || s === "serving") {
            const timer = setInterval(() => {
                setNowMs(Date.now());
            }, 5000);
            return () => clearInterval(timer);
        }
    }, [fullToken?.status]);

    if (!fullToken) return null;
    const normalizedStatus = fullToken.status?.toLowerCase() || "";
    const statusInfo = STATUS_STYLES[normalizedStatus] ?? STATUS_STYLES[fullToken.status] ?? { badge: "bg-white/15 text-white border border-white/25", dot: "bg-white", label: fullToken.status };
    const entryType = fullToken.entry_type ?? "manual";
    const waitingTime = calcWaitingTime(
        fullToken.created_at,
        fullToken.served_at,
        fullToken.status,
        fullToken.skipped_at,
        fullToken.deleted_at,
        nowMs
    );
    const serviceTime = calcServiceTime(fullToken.served_at, fullToken.completed_at, nowMs);

    const waitMinutes = (() => {
        if (!fullToken.created_at) return 0;
        const startMs = new Date(fullToken.created_at).getTime();
        const endMs = fullToken.served_at
            ? new Date(fullToken.served_at).getTime()
            : (fullToken.skipped_at ? new Date(fullToken.skipped_at).getTime() : (fullToken.deleted_at ? new Date(fullToken.deleted_at).getTime() : nowMs));
        return Math.max(0, Math.floor((endMs - startMs) / 60000));
    })();

    const appointmentTime = fullToken.appointment_time || fullToken.custom_data?.appointment_time;
    const appointmentDate = fullToken.appointment_date || fullToken.custom_data?.appointment_date;
    const appointmentRef = fullToken.appointment_booking_ref || fullToken.custom_data?.booking_reference || fullToken.custom_data?.appointment_booking_ref;
    const displayPhone = formatDisplayPhone(fullToken.customer_phone);
    const resolvedPax = (() => {
        if (fullToken.pax_count && Number.isFinite(fullToken.pax_count) && fullToken.pax_count > 0) {
            return Math.floor(fullToken.pax_count);
        }
        const cd = fullToken.custom_data;
        if (cd && typeof cd === "object") {
            for (const val of [cd.pax, cd.pax_count, cd.no_of_pax, cd.number_of_pax, cd.group_size, cd.party_size, cd.guests]) {
                if (val !== undefined && val !== null) {
                    const parsed = parseInt(String(val), 10);
                    if (!isNaN(parsed) && parsed > 0) return parsed;
                }
            }
        }
        return 1;
    })();
    const showPaymentControls =
        (isDineMode && (normalizedStatus === "serving" || normalizedStatus === "done")) ||
        fullToken.payment_status === "unpaid" ||
        fullToken.payment_status === "paid";

    // Close on backdrop click
    const handleBackdrop = (e: React.MouseEvent<HTMLDivElement>) => {
        if (e.target === e.currentTarget) onClose();
    };

    return (
        <ModalPortal>
            <div
                className="fixed inset-0 z-[99999] flex items-center justify-center bg-slate-950/70 dark:bg-black/80 backdrop-blur-md p-4 transition-all animate-in fade-in duration-200"
                onClick={handleBackdrop}
                role="dialog"
                aria-modal="true"
                aria-label="Token details"
            >
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-transparent dark:border-white/10 shadow-2xl w-full max-w-md overflow-hidden animate-in fade-in slide-in-from-bottom-4 duration-200">
                {/* Header */}
                <div className="bg-gradient-to-br from-blue-600 to-indigo-600 dark:from-slate-800/80 dark:to-slate-900 border-b border-transparent dark:border-white/10 px-6 py-5 flex items-start justify-between relative overflow-hidden">
                    {/* Subtle glow background element for dark mode */}
                    <div className="hidden dark:block absolute -top-12 -left-12 w-32 h-32 bg-indigo-500/10 rounded-full blur-2xl pointer-events-none" />
                    <div className="relative z-10">
                        <p className="text-blue-200 dark:text-indigo-400 text-xs font-bold uppercase tracking-widest mb-1">Token</p>
                        <p className="text-4xl font-black text-white tabular-nums leading-none">
                            {fullToken.prefix || ""}{fullToken.token_number}
                        </p>
                        {fullToken.queue_name && (
                            <p className="text-blue-200 dark:text-slate-400 text-xs mt-2 font-medium">{fullToken.queue_name}</p>
                        )}
                    </div>
                    <div className="flex items-center gap-2 mt-1 relative z-10">
                        <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold tracking-wide ${statusInfo.badge}`}>
                            <span className={`size-1.5 rounded-full ${statusInfo.dot}`} />
                            {statusInfo.label}
                        </span>
                        <button
                            onClick={onClose}
                            className="ml-2 p-1.5 rounded-lg text-blue-200 dark:text-slate-400 hover:text-white dark:hover:text-white hover:bg-white/10 dark:hover:bg-slate-800/80 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
                            aria-label="Close"
                        >
                            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
                            </svg>
                        </button>
                    </div>
                </div>

                {/* Customer profile */}
                <div className="px-6 py-5 space-y-4">
                    {/* Customer info */}
                    <div className="flex items-center gap-4 pb-4 border-b border-gray-100 dark:border-white/10">
                        <div className="w-12 h-12 rounded-full bg-blue-50 dark:bg-blue-950/60 border-2 border-blue-100 dark:border-blue-900/40 flex items-center justify-center flex-shrink-0">
                            <svg className="w-6 h-6 text-blue-500 dark:text-blue-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                            </svg>
                        </div>
                        <div className="min-w-0">
                            <p className="text-base font-bold text-gray-900 dark:text-white truncate">{fullToken.customer_name || "—"}</p>
                            <p className="text-sm text-gray-500 dark:text-slate-400">{displayPhone || "No phone"}</p>
                        </div>
                        <span className={`ml-auto px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider flex-shrink-0 ${ENTRY_STYLES[entryType] || ENTRY_STYLES.manual}`}>
                            {entryType.toUpperCase()}
                        </span>
                    </div>

                    {/* Appointment Banner if appointment */}
                    {(entryType === "appointment" || appointmentTime) && (
                        <div className="bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-800/60 rounded-xl p-3.5 flex items-start gap-3">
                            <div className="w-9 h-9 rounded-lg bg-purple-100 dark:bg-purple-900/60 text-purple-600 dark:text-purple-300 flex items-center justify-center flex-shrink-0 mt-0.5">
                                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                                </svg>
                            </div>
                            <div className="min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="text-[10px] font-black uppercase tracking-wider text-purple-700 dark:text-purple-300">
                                        Scheduled Appointment
                                    </span>
                                    {appointmentRef && (
                                        <span className="text-[11px] font-mono font-semibold text-purple-600 dark:text-purple-400 bg-purple-100/80 dark:bg-purple-900/40 px-2 py-0.5 rounded">
                                            #{appointmentRef}
                                        </span>
                                    )}
                                </div>
                                <p className="text-base font-bold text-purple-950 dark:text-purple-100 mt-0.5">
                                    {appointmentTime || "Appointment"}
                                </p>
                                {appointmentDate && (
                                    <p className="text-xs text-purple-700/80 dark:text-purple-300/80 mt-0.5 font-medium">
                                        Date: {appointmentDate}
                                    </p>
                                )}
                            </div>
                        </div>
                    )}

                    {/* Payment Status Segmented Control (only for seated/completed Dine tokens or billed tokens) */}
                    {showPaymentControls && (
                        <div className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                            <div className="flex items-center gap-2">
                                <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                                    Payment Status:
                                </span>
                                <span
                                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-bold ${
                                        fullToken.payment_status === "paid"
                                            ? "bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800"
                                            : fullToken.payment_status === "unpaid"
                                            ? "bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-300 border border-amber-300 dark:border-amber-800 animate-pulse"
                                            : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700"
                                    }`}
                                >
                                    {fullToken.payment_status === "paid" ? "Paid ✓" : fullToken.payment_status === "unpaid" ? "Unpaid" : "Pending"}
                                </span>
                            </div>

                            {/* Quick Toggle Buttons */}
                            <div className="flex items-center gap-1 bg-white dark:bg-slate-900 p-1 rounded-lg border border-slate-200 dark:border-slate-800 shrink-0">
                                {(() => {
                                    const canEditPayment = !readOnly && Boolean(fullToken.id) && (normalizedStatus === "serving" || normalizedStatus === "done");
                                    const curPay = fullToken.payment_status || "pending";
                                    if (isDineMode) {
                                        return curPay === "pending" ? (
                                            <button
                                                type="button"
                                                onClick={() => handleTogglePayment("unpaid")}
                                                disabled={!canEditPayment || isUpdatingPayment}
                                                className="px-2.5 py-1 rounded text-[11px] font-bold bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                                            >
                                                Give Bill
                                            </button>
                                        ) : curPay === "unpaid" ? (
                                            <button
                                                type="button"
                                                onClick={() => handleTogglePayment("paid")}
                                                disabled={!canEditPayment || isUpdatingPayment}
                                                className="px-2.5 py-1 rounded text-[11px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                                            >
                                                Mark Paid
                                            </button>
                                        ) : (
                                            <button
                                                type="button"
                                                onClick={() => handleTogglePayment("unpaid")}
                                                disabled={!canEditPayment || isUpdatingPayment}
                                                className="px-2.5 py-1 rounded text-[11px] font-bold bg-amber-500 hover:bg-amber-600 text-white shadow-xs transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                                            >
                                                Undo Paid
                                            </button>
                                        );
                                    }
                                    return (
                                        <>
                                            <button
                                                type="button"
                                                onClick={() => handleTogglePayment("pending")}
                                                disabled={!canEditPayment || isUpdatingPayment}
                                                className={`px-2.5 py-1 rounded text-[11px] font-bold transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                                                    curPay === "pending"
                                                        ? "bg-slate-800 dark:bg-slate-200 text-white dark:text-slate-900 shadow-xs"
                                                        : "text-slate-500 hover:text-slate-900 dark:hover:text-white"
                                                }`}
                                            >
                                                Pending
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => handleTogglePayment("unpaid")}
                                                disabled={!canEditPayment || isUpdatingPayment}
                                                className={`px-2.5 py-1 rounded text-[11px] font-bold transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                                                    curPay === "unpaid"
                                                        ? "bg-amber-500 text-white shadow-xs"
                                                        : "text-slate-500 hover:text-amber-600"
                                                }`}
                                            >
                                                Unpaid
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => handleTogglePayment("paid")}
                                                disabled={!canEditPayment || isUpdatingPayment}
                                                className={`px-2.5 py-1 rounded text-[11px] font-bold transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                                                    curPay === "paid"
                                                        ? "bg-emerald-600 text-white shadow-xs"
                                                        : "text-slate-500 hover:text-emerald-600"
                                                }`}
                                            >
                                                Paid
                                            </button>
                                        </>
                                    );
                                })()}
                            </div>
                        </div>
                    )}
                    {paymentError && (
                        <p role="alert" className="-mt-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300">
                            {paymentError}
                        </p>
                    )}

                    {/* Detail grid */}
                    <div className="grid grid-cols-2 gap-3">
                        <DetailItem label="Phone Number" value={displayPhone || "Not Provided"} />
                        {appointmentTime && (
                            <DetailItem label="Appointment Slot" value={appointmentTime} highlight="purple" />
                        )}
                        {appointmentDate && (
                            <DetailItem label="Appointment Date" value={appointmentDate} highlight="purple" />
                        )}
                        {appointmentRef && (
                            <DetailItem label="Booking Reference" value={appointmentRef} highlight="purple" />
                        )}
                        {(isDineMode || resolvedPax > 1) && (
                            <DetailItem label="Number of Pax" value={String(resolvedPax)} highlight="emerald" />
                        )}
                        {(fullToken.assigned_line != null || (fullToken.shared_lines?.length ?? 0) > 0) && (() => {
                            const completed = new Set(fullToken.completed_lines ?? []);
                            const rawIds = [fullToken.assigned_line, ...(fullToken.shared_lines ?? [])].filter(
                                (id): id is number => id != null
                            );
                            const uniqueIds = Array.from(new Set(rawIds));
                            const activeIds = normalizedStatus === "serving"
                                ? uniqueIds.filter((id) => !completed.has(id))
                                : uniqueIds;
                            const displayIds = activeIds.length > 0 ? activeIds : uniqueIds;
                            const formatSingleTable = (lineId: number) => {
                                const tbl = Array.isArray(tables) ? tables.find(t => String(t.id) === String(lineId)) : undefined;
                                if (tbl && tbl.name != null) {
                                    const strName = String(tbl.name).trim();
                                    return /^\d+$/.test(strName) ? `Table ${strName}` : strName;
                                }
                                return fullToken.custom_data?.table_name ? String(fullToken.custom_data.table_name) : `Table ${lineId}`;
                            };
                            const valueStr = !isDineMode
                                ? String(fullToken.assigned_line ?? displayIds[0])
                                : displayIds.map(formatSingleTable).join(" + ");
                            return (
                                <DetailItem
                                    label={isDineMode ? (displayIds.length > 1 ? "Tables" : "Table") : "Lane Number"}
                                    value={valueStr}
                                    highlight="emerald"
                                />
                            );
                        })()}

                        <DetailItem label="Entry Type" value={entryType.charAt(0).toUpperCase() + entryType.slice(1)} />
                        {fullToken.status?.toLowerCase() !== "waiting" && fullToken.called_via_invite !== undefined && (
                            <DetailItem label="Call Method" value={fullToken.called_via_invite ? "Invited by No." : "Call Next"} highlight={fullToken.called_via_invite ? "amber" : undefined} />
                        )}

                        {fullToken.deleted_at && (
                            <DetailItem label="Removed" value={fmtTime(fullToken.deleted_at, tz)} highlight="amber" />
                        )}
                        {fullToken.status === "deleted" && fullToken.removed_by && (
                            <DetailItem 
                                label="Removed By" 
                                value={fullToken.removed_by === "customer" ? "Customer" : (fullToken.removed_by === "session_end" ? "System (Session End)" : "Staff")} 
                                highlight="amber" 
                            />
                        )}
                        {fullToken.served_by_staff_name && (
                            <DetailItem label="Served By" value={fullToken.served_by_staff_name} />
                        )}

                        <DetailItem
                            label="Waiting Time"
                            value={waitingTime}
                            highlight={waitingTime !== "—" ? (waitMinutes > 15 ? "amber" : "emerald") : undefined}
                        />
                        {fullToken.served_at && (
                            <DetailItem
                                label={fullToken.completed_at ? "Service Time" : "Current Service Time"}
                                value={serviceTime}
                                highlight="emerald"
                            />
                        )}
                    </div>

                    {/* Custom Details / Dynamic Form Fields */}
                    {(() => {
                        if (!fullToken.custom_data) return null;
                        const customEntries = Object.entries(fullToken.custom_data).filter(([key, value]) => {
                            if (
                                key === 'name' || key === 'full_name' || 
                                key === 'phone' || key === 'phone_number' || 
                                key === 'pax' || key === 'group_size' ||
                                key === 'appointment_time' || key === 'appointment_date' ||
                                key === 'booking_reference' || key === 'appointment_booking_ref'
                            ) return false;
                            return value !== null && value !== undefined && value !== "";
                        });
                        if (customEntries.length === 0) return null;

                        return (
                            <div className="pt-3 border-t border-gray-100 dark:border-white/10">
                                <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400 dark:text-slate-400 mb-2">Custom Details</p>
                                <div className="grid grid-cols-2 gap-2.5">
                                    {customEntries.map(([key, value]) => {
                                        const schemaMatch = Array.isArray(fullToken.field_schema)
                                            ? fullToken.field_schema.find((f: any) => f?.key === key)
                                            : null;
                                        const label = schemaMatch?.label || key.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
                                        const displayVal = typeof value === "boolean" ? (value ? "Yes" : "No") : String(value);

                                        return (
                                            <div key={key} className="bg-gray-50 dark:bg-slate-800/60 rounded-xl px-3 py-2.5">
                                                <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400 dark:text-slate-400 mb-0.5 truncate" title={label}>{label}</p>
                                                <p className="text-sm font-semibold text-gray-900 dark:text-white break-words">{displayVal}</p>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        );
                    })()}

                    {/* Full timestamps */}
                    {(fullToken.created_at || appointmentTime) && (
                        <div className="pt-3 border-t border-gray-50 dark:border-white/10">
                            <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400 dark:text-slate-400 mb-2">Timestamps</p>
                            <div className="space-y-1.5 text-xs text-gray-500 dark:text-slate-400">
                                {appointmentTime && (
                                    <div className="flex justify-between">
                                        <span className="text-purple-600 dark:text-purple-400 font-semibold">Appointment Slot</span>
                                        <span className="font-bold text-purple-700 dark:text-purple-300">{appointmentTime}{appointmentDate ? ` (${appointmentDate})` : ''}</span>
                                    </div>
                                )}
                                {fullToken.created_at && (
                                    <div className="flex justify-between">
                                        <span className="text-gray-400 dark:text-slate-400">Registered</span>
                                        <span className="font-medium text-gray-700 dark:text-slate-200">{fmtDateTime(fullToken.created_at, tz)}</span>
                                    </div>
                                )}
                                {fullToken.served_at && (
                                    <div className="flex justify-between">
                                        <span className="text-gray-400 dark:text-slate-400">Called</span>
                                        <span className="font-medium text-gray-700 dark:text-slate-200">{fmtDateTime(fullToken.served_at, tz)}</span>
                                    </div>
                                )}
                                {fullToken.skipped_at && (
                                    <div className="flex justify-between">
                                        <span className="text-gray-400 dark:text-slate-400">Last Skipped</span>
                                        <span className="font-medium text-gray-700 dark:text-slate-200">{fmtDateTime(fullToken.skipped_at, tz)}</span>
                                    </div>
                                )}
                                {fullToken.recalled_at && (
                                    <div className="flex justify-between">
                                        <span className="text-gray-400 dark:text-slate-400">Last Recalled</span>
                                        <span className="font-medium text-gray-700 dark:text-slate-200">{fmtDateTime(fullToken.recalled_at, tz)}</span>
                                    </div>
                                )}
                                {fullToken.completed_at && fullToken.status === "done" && (
                                    <div className="flex justify-between">
                                        <span className="text-gray-400 dark:text-slate-400">Completed</span>
                                        <span className="font-medium text-gray-700 dark:text-slate-200">{fmtDateTime(fullToken.completed_at, tz)}</span>
                                    </div>
                                )}
                                {fullToken.deleted_at && (
                                    <div className="flex justify-between">
                                        <span className="text-gray-400 dark:text-slate-400">Removed</span>
                                        <span className="font-medium text-gray-700 dark:text-slate-200">{fmtDateTime(fullToken.deleted_at, tz)}</span>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}
                </div>

                {/* Footer */}
                <div className="px-6 pb-5 flex gap-3">
                    {fullToken.status === "skipped" && onRecall && (
                        <button
                            type="button"
                            onClick={() => { onClose(); onRecall(); }}
                            className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white font-bold rounded-xl transition-colors text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 shadow-sm flex items-center justify-center gap-2"
                        >
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                            </svg>
                            Recall Token
                        </button>
                    )}
                    {fullToken.status === "waiting" && onRemove && (
                        <button
                            type="button"
                            onClick={() => { onClose(); onRemove(); }}
                            className="w-full py-2.5 bg-rose-600 hover:bg-rose-700 active:bg-rose-800 text-white font-bold rounded-xl transition-colors text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 shadow-sm flex items-center justify-center gap-2"
                        >
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                            </svg>
                            Remove Token
                        </button>
                    )}
                    {fullToken.status === "deleted" && onUndo && (
                        <button
                            type="button"
                            onClick={() => { onClose(); onUndo(); }}
                            className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white font-bold rounded-xl transition-colors text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 shadow-sm flex items-center justify-center gap-2"
                        >
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6" />
                            </svg>
                            Undo Remove
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={onClose}
                        className="w-full py-2.5 bg-gray-100 dark:bg-slate-800 hover:bg-gray-200 dark:hover:bg-slate-700 text-gray-700 dark:text-slate-200 font-bold rounded-xl transition-colors text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                    >
                        Close
                    </button>
                </div>
            </div>
        </div>
        </ModalPortal>
    );
}

function DetailItem({
    label,
    value,
    highlight,
}: {
    label: string;
    value: string;
    highlight?: "emerald" | "amber" | "purple";
}) {
    const valCls = highlight === "emerald"
        ? "text-emerald-700 dark:text-emerald-400 font-bold"
        : highlight === "amber"
            ? "text-amber-700 dark:text-amber-400 font-bold"
            : highlight === "purple"
                ? "text-purple-700 dark:text-purple-400 font-bold"
                : "text-gray-900 dark:text-white font-semibold";

    return (
        <div className="bg-gray-50 dark:bg-slate-800/60 rounded-xl px-3 py-2.5">
            <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400 dark:text-slate-400 mb-0.5">{label}</p>
            <p className={`text-sm ${valCls} truncate`} title={value}>{value}</p>
        </div>
    );
}
