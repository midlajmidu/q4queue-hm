"use client";

import React, { useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api";
import type { QueueResponse } from "@/types/api";
import QueueQRCode from "@/components/QueueQRCode";
import ModalPortal from "@/components/ui/ModalPortal";
import { Tv, ExternalLink, Copy, Check, QrCode, X, ArrowRight, Loader2, ChevronDown, Layers, Building2 } from "lucide-react";
import { toast } from "sonner";

type PairingTarget =
    | {
          display_type: "general_overall";
          label: string;
          subtitle: string;
          urlPath: string;
      }
    | {
          display_type: "counter_overall";
          label: string;
          subtitle: string;
          urlPath: string;
      }
    | {
          display_type: "queue";
          queue_id: string;
          line_number?: number;
          label: string;
          subtitle: string;
          urlPath: string;
          qrQueue?: QueueResponse;
      };

export function BranchDisplaySettingsTab({
    orgSlug,
    branchType,
}: {
    orgSlug: string;
    branchType: "general" | "counter_system";
}) {
    const isCounter = branchType === "counter_system";
    const [queues, setQueues] = useState<QueueResponse[]>([]);
    const [loading, setLoading] = useState(true);
    const [copiedPath, setCopiedPath] = useState<string | null>(null);
    const [openSections, setOpenSections] = useState<{ queues: boolean; counters: boolean }>({
        queues: false,
        counters: false,
    });
    const [pairingTarget, setPairingTarget] = useState<PairingTarget | null>(null);
    const [pairingCode, setPairingCode] = useState("");
    const [isPairing, setIsPairing] = useState(false);
    const [qrQueue, setQrQueue] = useState<QueueResponse | null>(null);

    useEffect(() => {
        setLoading(true);
        api.listQueues()
            .then((list) => setQueues(list.filter((q) => !q.is_deleted)))
            .catch(() => setQueues([]))
            .finally(() => setLoading(false));
    }, []);

    const origin = typeof window !== "undefined" ? window.location.origin : "";

    const handleCopy = async (urlPath: string) => {
        const fullUrl = `${origin}${urlPath}`;
        try {
            await navigator.clipboard.writeText(fullUrl);
            setCopiedPath(urlPath);
            toast.success("Display link copied");
            setTimeout(() => setCopiedPath((prev) => (prev === urlPath ? null : prev)), 2000);
        } catch {
            toast.error("Failed to copy link");
        }
    };

    const handleConnectTV = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!pairingTarget) return;
        const cleanCode = pairingCode.trim().toUpperCase();
        if (cleanCode.length !== 6) {
            toast.error("Enter the 6-character code shown on /display.");
            return;
        }
        setIsPairing(true);
        try {
            await api.connectPairingCode({
                pair_code: cleanCode,
                display_type: pairingTarget.display_type,
                branch_slug: orgSlug,
                queue_id: pairingTarget.display_type === "queue" ? pairingTarget.queue_id : undefined,
                line_number: pairingTarget.display_type === "queue" ? pairingTarget.line_number : undefined,
            });
            toast.success(`TV connected to ${pairingTarget.label}`);
            setPairingTarget(null);
            setPairingCode("");
        } catch (err) {
            toast.error(err instanceof ApiError ? err.detail : "Failed to connect TV screen.");
        } finally {
            setIsPairing(false);
        }
    };

    const renderCard = (target: PairingTarget, icon: React.ReactNode) => {
        const fullUrl = `${origin}${target.urlPath}`;
        return (
            <div
                key={target.urlPath}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl border border-slate-200/80 dark:border-white/10 bg-white dark:bg-slate-900/60 hover:border-blue-300 dark:hover:border-blue-500/40 transition-colors"
            >
                <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-100 dark:border-blue-800/40 flex items-center justify-center text-blue-600 dark:text-blue-400 shrink-0">
                        {icon}
                    </div>
                    <div className="min-w-0">
                        <h4 className="text-sm font-bold text-slate-900 dark:text-white truncate">{target.label}</h4>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">{target.subtitle}</p>
                        <p className="text-[11px] font-mono text-slate-400 dark:text-slate-500 mt-1 truncate">
                            {fullUrl || target.urlPath}
                        </p>
                    </div>
                </div>
                <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    {target.display_type === "queue" && target.qrQueue && (
                        <button
                            type="button"
                            onClick={() => setQrQueue(target.qrQueue!)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-indigo-200 dark:border-indigo-800/50 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/40 transition-colors cursor-pointer"
                        >
                            <QrCode size={14} />
                            QR Code
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={() => handleCopy(target.urlPath)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                    >
                        {copiedPath === target.urlPath ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                        {copiedPath === target.urlPath ? "Copied" : "Copy Link"}
                    </button>
                    <a
                        href={target.urlPath}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-blue-200 dark:border-blue-800/50 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/40 transition-colors"
                    >
                        <ExternalLink size={14} />
                        Open
                    </a>
                    <button
                        type="button"
                        onClick={() => {
                            setPairingTarget(target);
                            setPairingCode("");
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white shadow-sm transition-colors cursor-pointer"
                    >
                        <Tv size={14} />
                        Connect TV
                    </button>
                </div>
            </div>
        );
    };

    const overallTarget: PairingTarget = isCounter
        ? {
              display_type: "counter_overall",
              label: "Overall Counter Display",
              subtitle: "Live hall TV showing all counters, tokens & voice announcements",
              urlPath: `/display/counter/${orgSlug}`,
          }
        : {
              display_type: "general_overall",
              label: "Overall Branch Display",
              subtitle: "Live TV board combining every active queue in this branch",
              urlPath: `/display/general/${orgSlug}`,
          };

    const counterRows: PairingTarget[] = [];
    if (isCounter) {
        queues.forEach((q) => {
            const totalLines = Math.max(1, q.service_lines || q.lane_config?.length || 1);
            const allowedLines =
                Array.isArray(q.assigned_counter_lines) && q.assigned_counter_lines.length > 0
                    ? q.assigned_counter_lines
                    : Array.from({ length: totalLines }, (_, idx) => idx + 1);
            allowedLines.forEach((ln) => {
                const lLabel = q.lane_config?.find((l) => l.line_number === ln)?.label?.trim() || `Counter ${ln}`;
                counterRows.push({
                    display_type: "queue",
                    queue_id: q.id,
                    line_number: ln,
                    label: `${q.name} · ${lLabel}`,
                    subtitle: `Dedicated mini-display for ${lLabel}`,
                    urlPath: `/display/${q.id}?line=${ln}`,
                });
            });
        });
    }

    if (loading) {
        return (
            <div className="flex items-center justify-center py-16 text-sm text-slate-500 gap-2">
                <Loader2 size={18} className="animate-spin text-blue-600" />
                Loading display screens…
            </div>
        );
    }

    return (
        <div className="space-y-6">
            {/* Intro */}
            <div className="rounded-2xl border border-blue-100 dark:border-blue-900/40 bg-blue-50/70 dark:bg-blue-950/30 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                    <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                        <Tv size={18} className="text-blue-600 dark:text-blue-400" />
                        {isCounter ? "Counter Display Screens & Smart TV Pairing" : "Display Screens, QR Codes & Smart TV Pairing"}
                    </h2>
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                        Open <span className="font-mono font-semibold text-blue-700 dark:text-blue-300">/display</span> on any Smart TV to get its 6-character code, then click <strong>Connect TV</strong> on the screen you want to broadcast.
                    </p>
                </div>
                <a
                    href="/display"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 hover:bg-blue-50 shrink-0"
                >
                    <ExternalLink size={14} />
                    Open /display Pairing Page
                </a>
            </div>

            {/* 1. Overall Display */}
            <section className="rounded-2xl border border-slate-200/80 dark:border-white/10 bg-white dark:bg-slate-900/40 p-5 space-y-3">
                <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">1. Overall Display</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {isCounter ? "Central hall screen showing all counters and next waiting tokens." : "Main lobby screen combining all active queues."}
                    </p>
                </div>
                {renderCard(overallTarget, <Tv size={18} />)}
            </section>

            {/* 2. Queue-wise Displays (Collapsible) */}
            <section className="rounded-2xl border border-slate-200/80 dark:border-white/10 bg-white dark:bg-slate-900/40 overflow-hidden">
                <button
                    type="button"
                    onClick={() => setOpenSections((prev) => ({ ...prev, queues: !prev.queues }))}
                    className="w-full px-5 py-4 flex items-center justify-between text-left hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                >
                    <div>
                        <h3 className="text-sm font-bold text-slate-900 dark:text-white">2. Queue-wise Displays</h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            Open individual queue TV displays, copy links, pair TVs, or print QR codes.
                        </p>
                    </div>
                    <ChevronDown size={18} className={`text-slate-400 transition-transform ${openSections.queues ? "rotate-180" : ""}`} />
                </button>
                {openSections.queues && (
                    <div className="px-5 pb-5 pt-2 space-y-3 border-t border-slate-100 dark:border-white/5">
                        {queues.length === 0 ? (
                            <p className="text-xs text-slate-500 py-4">No active queues created yet.</p>
                        ) : (
                            queues.map((q) =>
                                renderCard(
                                    {
                                        display_type: "queue",
                                        queue_id: q.id,
                                        label: `${q.name} (${q.prefix})`,
                                        subtitle: isCounter ? `${q.service_lines} counters · Centralized waiting list` : "Single queue live display & check-in QR",
                                        urlPath: `/display/${q.id}`,
                                        qrQueue: q,
                                    },
                                    <Layers size={18} />
                                )
                            )
                        )}
                    </div>
                )}
            </section>

            {/* 3. Counter-wise Displays (Counter System only, collapsible) */}
            {isCounter && (
                <section className="rounded-2xl border border-slate-200/80 dark:border-white/10 bg-white dark:bg-slate-900/40 overflow-hidden">
                    <button
                        type="button"
                        onClick={() => setOpenSections((prev) => ({ ...prev, counters: !prev.counters }))}
                        className="w-full px-5 py-4 flex items-center justify-between text-left hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                    >
                        <div>
                            <h3 className="text-sm font-bold text-slate-900 dark:text-white">3. Counter-wise Displays</h3>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                Small desk/window screens showing the active token for each individual counter.
                            </p>
                        </div>
                        <ChevronDown size={18} className={`text-slate-400 transition-transform ${openSections.counters ? "rotate-180" : ""}`} />
                    </button>
                    {openSections.counters && (
                        <div className="px-5 pb-5 pt-2 space-y-3 border-t border-slate-100 dark:border-white/5">
                            {counterRows.length === 0 ? (
                                <p className="text-xs text-slate-500 py-4">No counters available yet.</p>
                            ) : (
                                counterRows.map((row) => renderCard(row, <Building2 size={18} />))
                            )}
                        </div>
                    )}
                </section>
            )}

            {/* Connect TV Pairing Modal */}
            {pairingTarget && (
                <ModalPortal>
                    <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
                        <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-white/10 shadow-2xl p-6 space-y-4">
                            <div className="flex items-start justify-between gap-3">
                                <div>
                                    <h3 className="text-base font-bold text-slate-900 dark:text-white">Connect Smart TV</h3>
                                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{pairingTarget.label}</p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setPairingTarget(null)}
                                    className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                >
                                    <X size={16} />
                                </button>
                            </div>
                            <form onSubmit={handleConnectTV} className="space-y-4">
                                <div>
                                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                                        6-Character TV Code
                                    </label>
                                    <input
                                        type="text"
                                        autoFocus
                                        maxLength={6}
                                        value={pairingCode}
                                        onChange={(e) => setPairingCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ""))}
                                        placeholder="ABCDEF"
                                        className="w-full h-12 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-slate-800 px-4 text-center text-xl font-mono font-bold tracking-[0.35em] text-slate-900 dark:text-white focus:border-blue-500 focus:outline-none"
                                    />
                                </div>
                                <div className="flex items-center justify-end gap-2">
                                    <button
                                        type="button"
                                        onClick={() => setPairingTarget(null)}
                                        className="px-4 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 cursor-pointer"
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={isPairing || pairingCode.length !== 6}
                                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50 cursor-pointer"
                                    >
                                        {isPairing ? <Loader2 size={14} className="animate-spin" /> : <ArrowRight size={14} />}
                                        Connect Screen
                                    </button>
                                </div>
                            </form>
                        </div>
                    </div>
                </ModalPortal>
            )}

            {/* QR Code Modal */}
            {qrQueue && (
                <ModalPortal>
                    <div
                        className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
                        onClick={() => setQrQueue(null)}
                    >
                        <div
                            className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-white/10 shadow-2xl p-6 space-y-4"
                            onClick={(e) => e.stopPropagation()}
                        >
                            <div className="flex items-start justify-between gap-3">
                                <div>
                                    <h3 className="text-base font-bold text-slate-900 dark:text-white">{qrQueue.name} — Check-In QR</h3>
                                    <p className="text-xs text-slate-500 mt-0.5">Scan or download to place at the entrance desk.</p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setQrQueue(null)}
                                    className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                >
                                    <X size={16} />
                                </button>
                            </div>
                            <QueueQRCode queueId={qrQueue.id} queueName={qrQueue.name} />
                        </div>
                    </div>
                </ModalPortal>
            )}
        </div>
    );
}
