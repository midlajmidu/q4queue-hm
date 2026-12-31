"use client";

import React, { useMemo, useState } from "react";
import { api, ApiError } from "@/lib/api";
import type { CounterLaneConfig, ServingToken } from "@/types/api";
import { Pause, Play, Users, Check, PhoneCall, FastForward, Tv } from "lucide-react";
import { toast } from "sonner";

interface CounterDeskViewProps {
    queueId: string;
    prefix: string;
    assignedLines: number[];
    activeLine: number;
    onSelectLine: (line: number) => void;
    laneConfig?: CounterLaneConfig[] | null;
    allServingTokens: ServingToken[];
    totalIssued: number;
    waitingCount: number;
    doneCount: number;
    skippedCount: number;
    isSessionPaused?: boolean;
    isSessionActive?: boolean;
    isReadOnly?: boolean;
    onUpdate: () => void;
}

export default function CounterDeskView({
    queueId,
    prefix,
    assignedLines,
    activeLine,
    onSelectLine,
    laneConfig,
    allServingTokens,
    totalIssued,
    waitingCount,
    doneCount,
    skippedCount,
    isSessionPaused = false,
    isSessionActive = true,
    isReadOnly = false,
    onUpdate,
}: CounterDeskViewProps) {
    const [loadingAction, setLoadingAction] = useState<string | null>(null);

    const activeLaneMeta = useMemo(() => {
        const found = laneConfig?.find((l) => l.line_number === activeLine);
        return {
            line_number: activeLine,
            label: found?.label?.trim() || `Counter ${activeLine}`,
            is_paused: Boolean(found?.is_paused),
        };
    }, [laneConfig, activeLine]);

    const currentToken = useMemo(() => {
        return (
            allServingTokens.find((t) => {
                const completed = t.completed_lines ?? [];
                if (completed.includes(activeLine)) return false;
                return t.assigned_line === activeLine || (t.shared_lines ?? []).includes(activeLine);
            }) ?? null
        );
    }, [allServingTokens, activeLine]);

    const effectivelyPaused = isSessionPaused || activeLaneMeta.is_paused;
    const controlsDisabled = isReadOnly || !isSessionActive || loadingAction !== null;

    const handleCallNext = async (action: "done" | "skipped") => {
        setLoadingAction(action);
        try {
            const res = await api.callNext(queueId, action, activeLine);
            if ("message" in res) {
                toast.info(res.message);
            } else {
                toast.success(`${prefix}${res.serving} called to ${activeLaneMeta.label}`);
            }
            onUpdate();
        } catch (err) {
            toast.error(err instanceof ApiError ? err.detail : `Failed to call next for ${activeLaneMeta.label}`);
        } finally {
            setLoadingAction(null);
        }
    };

    const handleClearOnly = async () => {
        setLoadingAction("clear");
        try {
            await api.clearLine(queueId, activeLine);
            toast.success(`${activeLaneMeta.label} marked done`);
            onUpdate();
        } catch (err) {
            toast.error(err instanceof ApiError ? err.detail : "Failed to complete token");
        } finally {
            setLoadingAction(null);
        }
    };

    const handleToggleBreak = async () => {
        setLoadingAction("break");
        const nextPaused = !activeLaneMeta.is_paused;
        try {
            await api.toggleLanePaused(queueId, activeLine, nextPaused);
            toast.success(
                nextPaused
                    ? `${activeLaneMeta.label} is now on break. Other counters stay open.`
                    : `${activeLaneMeta.label} resumed.`
            );
            onUpdate();
        } catch (err) {
            toast.error(err instanceof ApiError ? err.detail : "Failed to update counter break status");
        } finally {
            setLoadingAction(null);
        }
    };

    if (assignedLines.length === 0) {
        return (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-dashed border-amber-300 dark:border-amber-700/60 p-10 text-center">
                <p className="text-base font-bold text-slate-900 dark:text-white mb-1">No Counter Assigned</p>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                    Ask your branch administrator to assign a counter to your account under Counter Staff management.
                </p>
            </div>
        );
    }

    return (
        <div className="flex flex-col gap-4">
            {/* Counter Header Strip */}
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 shadow-xs">
                <div className="flex items-center gap-2.5 flex-wrap">
                    <span className="inline-flex items-center px-3 py-1 rounded-lg bg-cyan-50 dark:bg-cyan-950/60 text-cyan-800 dark:text-cyan-200 border border-cyan-200/80 dark:border-cyan-800/50 text-xs font-bold">
                        {activeLaneMeta.label}
                    </span>
                    {assignedLines.length > 1 && (
                        <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg">
                            {assignedLines.map((ln) => {
                                const lbl = laneConfig?.find((l) => l.line_number === ln)?.label || `Counter ${ln}`;
                                const selected = ln === activeLine;
                                return (
                                    <button
                                        key={ln}
                                        type="button"
                                        onClick={() => onSelectLine(ln)}
                                        className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                                            selected
                                                ? "bg-white dark:bg-slate-700 text-cyan-700 dark:text-cyan-300 shadow-xs"
                                                : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-200"
                                        }`}
                                    >
                                        {lbl}
                                    </button>
                                );
                            })}
                        </div>
                    )}
                    {activeLaneMeta.is_paused && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/50">
                            <Pause className="w-3 h-3" /> Counter On Break
                        </span>
                    )}
                </div>

                <div className="flex items-center gap-2">
                    <a
                        href={`/display/${queueId}?line=${activeLine}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
                    >
                        <Tv className="w-3.5 h-3.5" /> Counter Display
                    </a>
                    {!isReadOnly && (
                        <button
                            type="button"
                            onClick={handleToggleBreak}
                            disabled={loadingAction !== null || !isSessionActive}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer disabled:opacity-50 ${
                                activeLaneMeta.is_paused
                                    ? "bg-emerald-600 hover:bg-emerald-700 text-white border-transparent"
                                    : "bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/50"
                            }`}
                        >
                            {activeLaneMeta.is_paused ? (
                                <>
                                    <Play className="w-3.5 h-3.5" /> Resume Counter
                                </>
                            ) : (
                                <>
                                    <Pause className="w-3.5 h-3.5" /> Take a Break
                                </>
                            )}
                        </button>
                    )}
                </div>
            </div>

            {/* Ticket-Style Normal Queue Hero */}
            <div className="pt-2 pb-1 px-2 sm:px-6 w-full flex justify-center">
                <div className="relative w-full max-w-2xl flex flex-col filter drop-shadow-[0_2px_12px_rgba(0,0,0,0.06)] dark:drop-shadow-[0_2px_12px_rgba(0,0,0,0.2)]">
                    <div className="bg-white dark:bg-slate-900 pt-10 pb-8 px-8 flex flex-col items-center justify-center rounded-t-[1.5rem] relative overflow-hidden">
                        <div className="inline-flex items-center gap-2 bg-slate-50 dark:bg-slate-800 border border-slate-200/60 dark:border-slate-700/60 shadow-sm rounded-full px-4 py-1.5 mb-6">
                            <span className="relative flex h-2 w-2">
                                {!effectivelyPaused && (
                                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-cyan-400 opacity-75" />
                                )}
                                <span
                                    className={`relative inline-flex rounded-full h-2 w-2 ${
                                        effectivelyPaused ? "bg-amber-500" : "bg-cyan-500"
                                    }`}
                                />
                            </span>
                            <span className="text-slate-600 dark:text-slate-300 text-[10px] font-bold tracking-widest uppercase">
                                {effectivelyPaused ? `${activeLaneMeta.label} · On Break` : `Now Serving · ${activeLaneMeta.label}`}
                            </span>
                        </div>

                        {!currentToken ? (
                            <div className="flex flex-col items-center justify-center py-2" style={{ minHeight: 110 }}>
                                <span className="text-slate-800 dark:text-slate-200 text-base font-semibold mb-1">
                                    Ready for the next customer
                                </span>
                                <span className="text-slate-500 dark:text-slate-400 text-sm">
                                    {waitingCount > 0
                                        ? `${waitingCount} waiting in the centralized queue`
                                        : "No customers currently waiting"}
                                </span>
                            </div>
                        ) : (
                            <>
                                <div
                                    className="serving-num text-[92px] leading-none font-extrabold tracking-tight bg-gradient-to-br from-slate-900 via-slate-800 to-slate-700 dark:from-white dark:via-slate-100 dark:to-slate-300 bg-clip-text text-transparent mb-2"
                                    aria-live="polite"
                                    aria-atomic="true"
                                >
                                    {`${prefix}${currentToken.token_number}`}
                                </div>
                                <div className="flex flex-col items-center mt-2">
                                    <div className="flex items-center gap-2 mb-1">
                                        <h3 className="text-slate-800 dark:text-slate-100 text-lg font-semibold m-0">
                                            {currentToken.customer_name || "Guest"}
                                        </h3>
                                        {currentToken.pax_count && currentToken.pax_count > 1 && (
                                            <span className="inline-flex items-center gap-1 font-medium text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded text-[10px] border border-slate-200 dark:border-slate-700">
                                                <Users size={10} />+{currentToken.pax_count - 1}
                                            </span>
                                        )}
                                    </div>
                                    {currentToken.customer_phone && (
                                        <span className="text-slate-500 dark:text-slate-400 text-sm">
                                            {currentToken.customer_phone}
                                        </span>
                                    )}
                                </div>
                            </>
                        )}
                    </div>

                    {/* Ticket perforation divider */}
                    <div
                        className="h-10 bg-white dark:bg-slate-900 relative flex items-center justify-center"
                        style={{
                            WebkitMaskImage:
                                "radial-gradient(circle at 0px 50%, transparent 16px, black 17px), radial-gradient(circle at 100% 50%, transparent 16px, black 17px)",
                            WebkitMaskSize: "51% 100%",
                            WebkitMaskPosition: "left, right",
                            WebkitMaskRepeat: "no-repeat",
                            maskImage:
                                "radial-gradient(circle at 0px 50%, transparent 16px, black 17px), radial-gradient(circle at 100% 50%, transparent 16px, black 17px)",
                            maskSize: "51% 100%",
                            maskPosition: "left, right",
                            maskRepeat: "no-repeat",
                        }}
                    >
                        <div className="w-[calc(100%-64px)] border-t-[1.5px] border-dashed border-slate-200 dark:border-slate-700" />
                    </div>

                    {/* Centralized Queue Metrics */}
                    <div className="bg-white dark:bg-slate-900 px-8 pb-6 pt-2 rounded-b-[1.5rem]">
                        <div className="grid grid-cols-4 divide-x divide-slate-100 dark:divide-slate-800">
                            <div className="flex flex-col items-center justify-center py-2">
                                <span className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums leading-none">{totalIssued}</span>
                                <span className="mt-1 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                    <span className="w-1.5 h-1.5 rounded-full bg-slate-300 dark:bg-slate-600" /> Issued
                                </span>
                            </div>
                            <div className="flex flex-col items-center justify-center py-2">
                                <span className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums leading-none">{waitingCount}</span>
                                <span className="mt-1 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                    <span className="w-1.5 h-1.5 rounded-full bg-blue-500" /> Waiting
                                </span>
                            </div>
                            <div className="flex flex-col items-center justify-center py-2">
                                <span className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums leading-none">{doneCount}</span>
                                <span className="mt-1 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" /> Served
                                </span>
                            </div>
                            <div className="flex flex-col items-center justify-center py-2">
                                <span className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums leading-none">{skippedCount}</span>
                                <span className="mt-1 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500" /> Skipped
                                </span>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* Action Buttons */}
            {!isReadOnly && (
                <div className={`grid gap-3 w-full max-w-2xl mx-auto ${!currentToken ? "grid-cols-1" : "grid-cols-3"}`}>
                    {!currentToken ? (
                        <button
                            type="button"
                            onClick={() => handleCallNext("done")}
                            disabled={controlsDisabled || effectivelyPaused}
                            title={effectivelyPaused ? "Resume this counter first" : undefined}
                            className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold shadow-lg shadow-indigo-500/20 w-full flex justify-center items-center h-[52px] rounded-2xl text-[15px] gap-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer transition-all"
                        >
                            {loadingAction === "done" ? (
                                <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                            ) : (
                                <PhoneCall className="w-4 h-4" />
                            )}
                            Call Next to {activeLaneMeta.label}
                        </button>
                    ) : (
                        <>
                            <button
                                type="button"
                                onClick={() => handleCallNext("skipped")}
                                disabled={controlsDisabled || effectivelyPaused}
                                className="w-full flex justify-center items-center h-12 rounded-2xl bg-amber-500 text-white text-[13.5px] font-semibold hover:bg-amber-600 transition-all gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                            >
                                <FastForward className="w-4 h-4" />
                                Skip &amp; Next
                            </button>
                            <button
                                type="button"
                                onClick={() => handleCallNext("done")}
                                disabled={controlsDisabled || effectivelyPaused}
                                className="w-full flex justify-center items-center h-12 rounded-2xl bg-emerald-600 text-white text-[13.5px] font-semibold hover:bg-emerald-700 transition-all gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                            >
                                <Check className="w-4 h-4" />
                                Done &amp; Next
                            </button>
                            <button
                                type="button"
                                onClick={handleClearOnly}
                                disabled={controlsDisabled}
                                className="w-full flex justify-center items-center h-12 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-200 text-[13.5px] font-semibold hover:bg-slate-50 dark:hover:bg-slate-700 transition-all gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                            >
                                <Check className="w-4 h-4 text-emerald-600" />
                                Complete Only
                            </button>
                        </>
                    )}
                </div>
            )}
        </div>
    );
}
