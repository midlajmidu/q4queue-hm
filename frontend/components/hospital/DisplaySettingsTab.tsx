"use client";

import React, { useEffect, useMemo, useState } from "react";
import { api, ApiError } from "@/lib/api";
import type { QueueResponse } from "@/types/api";
import { useBranch } from "@/context/BranchContext";
import { Tv, ExternalLink, Copy, Check, Building2, Layers, Stethoscope, X, ArrowRight, Loader2, ChevronDown } from "lucide-react";
import { toast } from "sonner";

type PairingTarget =
    | {
          display_type: "hospital_overall";
          label: string;
          subtitle: string;
          urlPath: string;
      }
    | {
          display_type: "hospital_department";
          department_id: string;
          label: string;
          subtitle: string;
          urlPath: string;
      }
    | {
          display_type: "hospital_floor";
          floor_id: string;
          label: string;
          subtitle: string;
          urlPath: string;
      }
    | {
          display_type: "queue";
          queue_id: string;
          label: string;
          subtitle: string;
          urlPath: string;
      };

export function DisplaySettingsTab({
    orgSlug,
    isDoctor = false,
}: {
    orgSlug: string;
    isDoctor?: boolean;
}) {
    const { departments, floors } = useBranch();
    const [queues, setQueues] = useState<QueueResponse[]>([]);
    const [loading, setLoading] = useState(true);
    const [copiedPath, setCopiedPath] = useState<string | null>(null);
    const [openSections, setOpenSections] = useState<{
        departments: boolean;
        floors: boolean;
        doctors: boolean;
    }>({
        departments: false,
        floors: false,
        doctors: false,
    });

    const toggleSection = (key: "departments" | "floors" | "doctors") => {
        setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
    };

    // Smart TV pairing modal
    const [pairingTarget, setPairingTarget] = useState<PairingTarget | null>(null);
    const [pairingCode, setPairingCode] = useState("");
    const [isPairing, setIsPairing] = useState(false);

    useEffect(() => {
        setLoading(true);
        api.listQueues()
            .then((list) => setQueues(list.filter((q) => !q.is_deleted)))
            .catch(() => setQueues([]))
            .finally(() => setLoading(false));
    }, []);

    // Doctors only see departments & floors containing at least one of their assigned queues.
    const visibleDepartments = useMemo(() => {
        if (!isDoctor) return departments;
        const allowedDeptIds = new Set(queues.map((q) => q.department_id).filter(Boolean) as string[]);
        return departments.filter((d) => allowedDeptIds.has(d.id));
    }, [departments, queues, isDoctor]);

    const visibleFloors = useMemo(() => {
        if (!isDoctor) return floors;
        const allowedFloorIds = new Set(queues.map((q) => q.floor_id).filter(Boolean) as string[]);
        return floors.filter((f) => allowedFloorIds.has(f.id));
    }, [floors, queues, isDoctor]);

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

    const handleOpenPairing = (target: PairingTarget) => {
        setPairingTarget(target);
        setPairingCode("");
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
                department_id:
                    pairingTarget.display_type === "hospital_department"
                        ? pairingTarget.department_id
                        : undefined,
                floor_id:
                    pairingTarget.display_type === "hospital_floor"
                        ? pairingTarget.floor_id
                        : undefined,
                queue_id:
                    pairingTarget.display_type === "queue" ? pairingTarget.queue_id : undefined,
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
                        onClick={() => handleOpenPairing(target)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white shadow-sm transition-colors cursor-pointer"
                    >
                        <Tv size={14} />
                        Connect TV
                    </button>
                </div>
            </div>
        );
    };

    const overallTarget: PairingTarget = {
        display_type: "hospital_overall",
        label: "Overall Hospital Display",
        subtitle: "Live board showing all departments, floors, rooms & active tokens",
        urlPath: `/display/hospital/${orgSlug}`,
    };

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
                        Hospital Display Screens &amp; Smart TV Pairing
                    </h2>
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                        Open <span className="font-mono font-semibold text-blue-700 dark:text-blue-300">/display</span> on any Smart TV to get its 6-character code, then click <strong>Connect TV</strong> on the screen you want to broadcast.
                        {isDoctor ? " Showing Overall, your assigned department/floor, and your doctor screen(s)." : ""}
                    </p>
                </div>
                <a
                    href="/display"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800/50 text-xs font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-50 transition-colors shrink-0"
                >
                    <ExternalLink size={14} />
                    Open /display Pairing Page
                </a>
            </div>

            {/* 1. Overall Display */}
            <section className="rounded-2xl border border-slate-200/80 dark:border-white/10 bg-white dark:bg-slate-900 p-5 space-y-3 shadow-sm">
                <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">1. Overall Display</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Main reception lobby TV board combining every department and floor.
                    </p>
                </div>
                {renderCard(overallTarget, <Tv size={18} />)}
            </section>

            {/* 2. Department-wise Display */}
            <section className="rounded-2xl border border-slate-200/80 dark:border-white/10 bg-white dark:bg-slate-900 shadow-sm overflow-hidden">
                <button
                    type="button"
                    onClick={() => toggleSection("departments")}
                    aria-expanded={openSections.departments}
                    aria-controls="display-section-departments"
                    className="w-full p-5 flex items-center justify-between gap-4 text-left hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                >
                    <div className="min-w-0">
                        <h3 className="text-sm font-bold text-slate-900 dark:text-white">2. Department-wise Displays</h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            {isDoctor
                                ? "Live display screens for your assigned department(s) only."
                                : "Dedicated TV boards filtered by individual medical department."}
                        </p>
                    </div>
                    <ChevronDown
                        size={18}
                        className={`shrink-0 text-slate-400 transition-transform duration-200 ${openSections.departments ? "rotate-180 text-blue-600 dark:text-blue-400" : ""}`}
                    />
                </button>
                {openSections.departments && (
                    <div
                        id="display-section-departments"
                        className="px-5 pb-5 pt-3 border-t border-slate-100 dark:border-white/10"
                    >
                        {visibleDepartments.length === 0 ? (
                            <p className="text-xs text-slate-500 py-4 text-center border border-dashed border-slate-200 dark:border-white/10 rounded-xl">
                                {isDoctor ? "No department is linked to your assigned queue yet." : "No departments configured yet. Add departments under Settings → Hospital Setup."}
                            </p>
                        ) : (
                            <div className="space-y-2.5">
                                {visibleDepartments.map((dept) => {
                                    const count = queues.filter((q) => q.department_id === dept.id).length;
                                    return renderCard(
                                        {
                                            display_type: "hospital_department",
                                            department_id: dept.id,
                                            label: `${dept.name} Display`,
                                            subtitle: `${count} doctor queue${count === 1 ? "" : "s"} in ${dept.name}`,
                                            urlPath: `/display/hospital/${orgSlug}?dept=${encodeURIComponent(dept.id)}`,
                                        },
                                        <Building2 size={18} />
                                    );
                                })}
                            </div>
                        )}
                    </div>
                )}
            </section>

            {/* 3. Floor-wise Display (if floors exist) */}
            {visibleFloors.length > 0 && (
                <section className="rounded-2xl border border-slate-200/80 dark:border-white/10 bg-white dark:bg-slate-900 shadow-sm overflow-hidden">
                    <button
                        type="button"
                        onClick={() => toggleSection("floors")}
                        aria-expanded={openSections.floors}
                        aria-controls="display-section-floors"
                        className="w-full p-5 flex items-center justify-between gap-4 text-left hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                    >
                        <div className="min-w-0">
                            <h3 className="text-sm font-bold text-slate-900 dark:text-white">3. Floor-wise Displays</h3>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                {isDoctor
                                    ? "Live display screens for your assigned floor(s) only."
                                    : "Dedicated waiting-area TV boards filtered by floor."}
                            </p>
                        </div>
                        <ChevronDown
                            size={18}
                            className={`shrink-0 text-slate-400 transition-transform duration-200 ${openSections.floors ? "rotate-180 text-blue-600 dark:text-blue-400" : ""}`}
                        />
                    </button>
                    {openSections.floors && (
                        <div
                            id="display-section-floors"
                            className="px-5 pb-5 pt-3 border-t border-slate-100 dark:border-white/10 space-y-2.5"
                        >
                            {visibleFloors.map((fl) => {
                                const count = queues.filter((q) => q.floor_id === fl.id).length;
                                return renderCard(
                                    {
                                        display_type: "hospital_floor",
                                        floor_id: fl.id,
                                        label: `${fl.name} Display`,
                                        subtitle: `${count} doctor queue${count === 1 ? "" : "s"} on ${fl.name}`,
                                        urlPath: `/display/hospital/${orgSlug}?floor=${encodeURIComponent(fl.id)}`,
                                    },
                                    <Layers size={18} />
                                );
                            })}
                        </div>
                    )}
                </section>
            )}

            {/* 4. Doctor-specific Display */}
            <section className="rounded-2xl border border-slate-200/80 dark:border-white/10 bg-white dark:bg-slate-900 shadow-sm overflow-hidden">
                <button
                    type="button"
                    onClick={() => toggleSection("doctors")}
                    aria-expanded={openSections.doctors}
                    aria-controls="display-section-doctors"
                    className="w-full p-5 flex items-center justify-between gap-4 text-left hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                >
                    <div className="min-w-0">
                        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                            {visibleFloors.length > 0 ? "4." : "3."} Doctor-specific Displays
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            {isDoctor
                                ? "Outside-room TV display for your assigned doctor queue(s)."
                                : "Individual consultation-room TV screens showing current patient token & queue."}
                        </p>
                    </div>
                    <ChevronDown
                        size={18}
                        className={`shrink-0 text-slate-400 transition-transform duration-200 ${openSections.doctors ? "rotate-180 text-blue-600 dark:text-blue-400" : ""}`}
                    />
                </button>
                {openSections.doctors && (
                    <div
                        id="display-section-doctors"
                        className="px-5 pb-5 pt-3 border-t border-slate-100 dark:border-white/10"
                    >
                        {queues.length === 0 ? (
                            <p className="text-xs text-slate-500 py-4 text-center border border-dashed border-slate-200 dark:border-white/10 rounded-xl">
                                {isDoctor ? "No doctor queue is currently assigned to your account." : "No doctor queues created yet."}
                            </p>
                        ) : (
                            <div className="space-y-2.5">
                                {queues.map((q) => {
                                    const deptName = departments.find((d) => d.id === q.department_id)?.name;
                                    const floorName = floors.find((f) => f.id === q.floor_id)?.name;
                                    const meta = [
                                        q.room_number ? `Room ${q.room_number}` : null,
                                        deptName || null,
                                        floorName || null,
                                    ]
                                        .filter(Boolean)
                                        .join(" · ");
                                    return renderCard(
                                        {
                                            display_type: "queue",
                                            queue_id: q.id,
                                            label: q.doctor_name ? `${q.doctor_name} (${q.name})` : q.name,
                                            subtitle: meta || "Individual consultation display",
                                            urlPath: `/display/${q.id}`,
                                        },
                                        <Stethoscope size={18} />
                                    );
                                })}
                            </div>
                        )}
                    </div>
                )}
            </section>

            {/* Connect Smart TV Modal */}
            {pairingTarget && (
                <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4" role="dialog" aria-modal="true">
                    <div
                        className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm"
                        onClick={() => !isPairing && setPairingTarget(null)}
                    />
                    <div className="relative w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-white/10 shadow-2xl overflow-hidden">
                        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 dark:border-white/10 bg-slate-50/70 dark:bg-slate-800/40">
                            <div className="flex items-center gap-3">
                                <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center">
                                    <Tv size={18} />
                                </div>
                                <div>
                                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">TV Pairing Terminal</h3>
                                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-[260px]">{pairingTarget.label}</p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => !isPairing && setPairingTarget(null)}
                                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                aria-label="Close"
                            >
                                <X size={16} />
                            </button>
                        </div>

                        <form onSubmit={handleConnectTV} className="p-6 space-y-5">
                            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                                Open <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">/display</span> on your Smart TV browser, then enter the 6-character code shown on screen.
                            </p>

                            <div>
                                <div className="flex items-center justify-between mb-2">
                                    <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                        Pairing Code
                                    </label>
                                    <span className="text-[11px] font-semibold text-blue-600 bg-blue-50 px-2 py-0.5 rounded-full">
                                        6 Letters
                                    </span>
                                </div>
                                <input
                                    type="text"
                                    autoFocus
                                    maxLength={6}
                                    value={pairingCode}
                                    onChange={(e) => setPairingCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ""))}
                                    placeholder="ABCDEF"
                                    className="w-full h-14 px-4 rounded-xl border border-slate-300 dark:border-white/15 bg-slate-50 dark:bg-slate-800 text-center font-mono text-2xl font-bold tracking-[0.35em] text-slate-900 dark:text-white placeholder:text-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                                />
                            </div>

                            <div className="flex items-center gap-2.5">
                                <button
                                    type="button"
                                    disabled={isPairing}
                                    onClick={() => setPairingTarget(null)}
                                    className="flex-1 h-11 rounded-xl border border-slate-200 dark:border-white/10 text-sm font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={isPairing || pairingCode.length !== 6}
                                    className="flex-[1.6] h-11 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-sm cursor-pointer"
                                >
                                    {isPairing ? <Loader2 size={16} className="animate-spin" /> : null}
                                    Link TV Screen
                                    {!isPairing && <ArrowRight size={15} />}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}
