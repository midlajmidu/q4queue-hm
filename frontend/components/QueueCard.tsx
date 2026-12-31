"use client";

import React, { useState, useEffect, useRef, memo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/hooks/useAuth";
import { isRestrictedStaff } from "@/lib/roles";
import { api, ApiError } from "@/lib/api";
import { useDashBase } from "@/hooks/useDashBase";
import type { BranchType, QueueResponse } from "@/types/api";
import { useBranchTimezone } from "@/context/BranchTimezoneContext";
import { useBranch } from "@/context/BranchContext";
import { fmtTime, nowInTz } from "@/lib/tzformat";
import { formatMinutes } from "@/lib/time-utils";
import ConfirmModal from "@/components/ConfirmModal";
import EditQueueModal from "@/components/EditQueueModal";
import QueueQRCode from "@/components/QueueQRCode";
import ModalPortal from "@/components/ui/ModalPortal";
import { motion, AnimatePresence } from "framer-motion";
import { 
    Trash2, 
    Pencil, 
    QrCode, 
    MoreVertical, 
    ArrowRight, 
    X,
    ExternalLink,
    Clock
} from "lucide-react";

interface Props {
    queue: QueueResponse;
    onToggled: () => void;
    branchType?: BranchType;
}

const QueueCard = memo(function QueueCard({ queue, onToggled, branchType: propBranchType }: Props) {
    const { user } = useAuth();
    const router = useRouter();
    const dashBase = useDashBase();
    const tz = useBranchTimezone();
    const { branchType: ctxBranchType, settings, isHospital: ctxIsHospital, departments, floors } = useBranch();
    const isStaff = isRestrictedStaff(user?.role);
    const isGlobalOrOrgAdmin = user?.role === "super_admin" || user?.role === "organization_admin";

    const handleCardClick = () => {
        // If user highlighted text, don't trigger card navigation
        const selection = window.getSelection();
        if (selection && selection.toString().length > 0) return;

        router.push(`${dashBase}/queues/${queue.id}`);
    };

    // ── Branch Domain Module Detection ──
    // The branch's industry template governs all queues in this branch
    const effectiveBranchType = propBranchType || ctxBranchType;
    const isBranchDine = Boolean(
        effectiveBranchType === "dine" ||
        settings?.branch_type === "dine" ||
        queue.industry_template === "dining" ||
        queue.industry_template === "hotel" ||
        (Array.isArray(queue.table_config) && queue.table_config.length > 0)
    );

    const isHospitalQueue = Boolean(
        !isBranchDine && (ctxIsHospital || effectiveBranchType === "hospital" || settings?.branch_type === "hospital")
    );
    const deptLabel = isHospitalQueue && queue.department_id
        ? departments.find(d => d.id === queue.department_id)?.name
        : undefined;
    const floorLabel = isHospitalQueue && queue.floor_id
        ? floors.find(f => f.id === queue.floor_id)?.name
        : undefined;

    const isBranchClinic = Boolean(
        !isBranchDine && (
            isHospitalQueue ||
            queue.industry_template === "clinic" ||
            queue.industry_template === "hospital"
        )
    );

    // Component State
    const [isActive, setIsActive] = useState(queue.is_active);
    const [deleting, setDeleting] = useState(false);
    const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
    const [showEdit, setShowEdit] = useState(false);
    const [showQrModal, setShowQrModal] = useState(false);
    const [originDelta, setOriginDelta] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
    const [showMenu, setShowMenu] = useState(false);
    const [err, setErr] = useState<string | null>(null);
    const menuRef = useRef<HTMLDivElement>(null);

    // Calculate click coordinates relative to viewport center so modal expands outward from button
    const handleOpenQrModal = (e: React.MouseEvent<HTMLElement>) => {
        e.stopPropagation();
        if (typeof window !== "undefined") {
            const rect = e.currentTarget.getBoundingClientRect();
            const btnCenterX = rect.left + rect.width / 2;
            const btnCenterY = rect.top + rect.height / 2;
            const screenCenterX = window.innerWidth / 2;
            const screenCenterY = window.innerHeight / 2;
            setOriginDelta({
                x: Math.round(btnCenterX - screenCenterX),
                y: Math.round(btnCenterY - screenCenterY),
            });
        }
        setShowQrModal(true);
    };

    // Close QR modal on Escape key
    useEffect(() => {
        if (!showQrModal) return;
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                setShowQrModal(false);
            }
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [showQrModal]);

    // Sync local active state
    useEffect(() => {
        setIsActive(queue.is_active);
    }, [queue.is_active]);

    // Close menu on click outside
    useEffect(() => {
        function handleClickOutside(e: MouseEvent) {
            if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
                setShowMenu(false);
            }
        }
        if (showMenu) {
            document.addEventListener("mousedown", handleClickOutside);
            return () => document.removeEventListener("mousedown", handleClickOutside);
        }
    }, [showMenu]);

    // Minute ticker for live active time
    const [, setTick] = useState(0);
    useEffect(() => {
        if (!isActive) return;
        const interval = setInterval(() => setTick(t => t + 1), 60_000);
        return () => clearInterval(interval);
    }, [isActive]);

    const handleDelete = async () => {
        setDeleting(true);
        setErr(null);
        try {
            await api.deleteQueue(queue.id);
            onToggled();
        } catch (e: unknown) {
            if (e instanceof ApiError) setErr(e.detail);
            else setErr("Failed to delete queue");
            setShowDeleteConfirm(false);
        } finally {
            setDeleting(false);
        }
    };

    // Clean, single-line telemetry
    const formatTime = (iso: string) => fmtTime(iso, tz);

    const renderTelemetry = () => {
        if (!isActive) {
            return (
                <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300 text-xs">
                    <Clock className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Closed · {formatTime(queue.created_at)}</span>
                </div>
            );
        }

        if (queue.open_time && queue.close_time) {
            return (
                <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300 text-xs">
                    <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="truncate">{queue.open_time} – {queue.close_time}</span>
                </div>
            );
        }

        const diffMs = nowInTz(tz).getTime() - new Date(queue.created_at).getTime();
        const mins = Math.max(0, Math.floor(diffMs / 60_000));
        const days = Math.floor(mins / (60 * 24));
        const hrs = Math.floor((mins % (60 * 24)) / 60);

        if (days >= 1) {
            return (
                <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300 text-xs">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                    <span className="truncate">Online</span>
                </div>
            );
        }
        if (hrs > 0) {
            return (
                <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300 text-xs">
                    <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="truncate">{hrs}h active session</span>
                </div>
            );
        }
        return (
            <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300 text-xs">
                <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span className="truncate">{formatMinutes(mins, { zeroLabel: "0m" })} active session</span>
            </div>
        );
    };

    // Subtitle based on branch domain
    const getSubtitle = () => {
        if (isBranchDine) {
            const tableCount = queue.table_config?.length || 0;
            return tableCount > 0 ? `Dine-in · ${tableCount} Tables` : "Dine-in · Service Area";
        }
        if (isHospitalQueue) {
            const parts: string[] = [];
            if (queue.room_number) parts.push(`Room ${queue.room_number}`);
            if (floorLabel) parts.push(floorLabel);
            if (deptLabel) parts.push(deptLabel);
            return parts.length > 0 ? parts.join(" · ") : "OPD Consultation";
        }
        if (isBranchClinic) {
            return "Consultation Room";
        }
        if (effectiveBranchType === "counter_system" || settings?.branch_type === "counter_system") {
            const count = queue.service_lines || queue.lane_config?.length || 1;
            return `Counters · ${count} ${count === 1 ? "Counter" : "Counters"}`;
        }
        if (queue.queue_type === "service_lines" || queue.service_lines > 1) {
            return `Service Lanes · ${queue.service_lines || 1} Lanes`;
        }
        if (queue.queue_type === "zone" || (queue.max_capacity ?? 0) > 0) {
            return `Zone Arena · Max ${queue.max_capacity || 0}`;
        }
        return "Customer Service";
    };

    return (
        <>
        <div
            onClick={handleCardClick}
            className={`relative flex min-w-0 cursor-pointer flex-col rounded-2xl border border-slate-200 bg-white shadow-xs transition-[border-color,box-shadow] duration-200 hover:border-indigo-300 hover:shadow-md focus-within:border-indigo-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-indigo-700 dark:focus-within:border-indigo-700 ${showMenu ? "z-20" : ""}`}
        >
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl">
                <div className="absolute -right-4 -bottom-4 flex size-36 -rotate-12 items-center justify-center rounded-full border-2 border-current pb-5 text-indigo-700 opacity-10 dark:text-indigo-300 dark:opacity-15">
                    <span className="absolute inset-2 rounded-full border border-dashed border-current" />
                    <span className="max-w-20 truncate font-mono text-3xl leading-none font-bold">#{queue.prefix}</span>
                </div>
            </div>

            <div className={`relative flex flex-1 flex-col rounded-t-2xl bg-linear-to-b px-4 pt-3.5 pb-4 to-transparent ${
                isActive && !queue.is_paused
                    ? "from-indigo-50 dark:from-indigo-950/75"
                    : "from-slate-100/80 dark:from-slate-800/80"
            }`}>
                <div className="relative flex min-h-8 items-center justify-between gap-2">
                    <div className="inline-flex min-w-0 items-center rounded-md border border-indigo-200/80 bg-white text-xs dark:border-indigo-800 dark:bg-slate-900">
                        <span className="shrink-0 border-r border-dashed border-indigo-200 px-2 py-1 text-slate-600 dark:border-indigo-800 dark:text-slate-300">
                            Token prefix
                        </span>
                        <span title={queue.prefix} className="truncate px-2 py-1 font-mono font-semibold text-indigo-700 dark:text-indigo-300">
                            {queue.prefix}
                        </span>
                    </div>

                    {!isGlobalOrOrgAdmin && !(isHospitalQueue && isStaff) && (
                        <div className="relative" ref={menuRef}>
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    setShowMenu(prev => !prev);
                                }}
                                className="flex size-8 cursor-pointer items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                                title="Queue Options"
                                aria-label="Queue Options"
                                aria-expanded={showMenu}
                            >
                                <MoreVertical className="w-4 h-4" />
                            </button>

                            {showMenu && (
                                <div
                                    onClick={(e) => e.stopPropagation()}
                                    className="absolute right-0 top-full z-30 mt-1 w-44 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-lg py-1"
                                >
                                    <button
                                        type="button"
                                        onClick={(e) => { e.stopPropagation(); setShowMenu(false); setShowEdit(true); }}
                                        className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors text-left cursor-pointer"
                                    >
                                        <Pencil className="w-3.5 h-3.5 text-slate-400" />
                                        <span>Edit Settings</span>
                                    </button>

                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            handleOpenQrModal(e);
                                            setShowMenu(false);
                                        }}
                                        className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors text-left cursor-pointer"
                                    >
                                        <QrCode className="w-3.5 h-3.5 text-slate-400" />
                                        <span>Check-in QR Code</span>
                                    </button>

                                    {!isStaff && (
                                        <>
                                            <div className="my-1 border-t border-slate-100 dark:border-slate-700" />
                                            <button
                                                type="button"
                                                onClick={(e) => { e.stopPropagation(); setShowMenu(false); setShowDeleteConfirm(true); }}
                                                className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors text-left cursor-pointer"
                                            >
                                                <Trash2 className="w-3.5 h-3.5" />
                                                <span>Delete Queue</span>
                                            </button>
                                        </>
                                    )}
                                </div>
                            )}
                        </div>
                    )}
                </div>

                <div className="relative mt-3 min-w-0 flex items-center gap-3">
                    {isHospitalQueue && (
                        <div className="w-10 h-10 rounded-full overflow-hidden bg-indigo-100 dark:bg-indigo-900/50 border border-indigo-200/70 dark:border-indigo-800/50 flex items-center justify-center shrink-0">
                            {queue.doctor_photo_url ? (
                                <img src={queue.doctor_photo_url} alt={queue.doctor_name || queue.name} className="w-full h-full object-cover" />
                            ) : (
                                <span className="text-xs font-bold text-indigo-700 dark:text-indigo-300">
                                    {(queue.doctor_name || queue.name).slice(0, 2).toUpperCase()}
                                </span>
                            )}
                        </div>
                    )}
                    <div className="min-w-0 flex-1">
                        <h3 className="truncate text-base leading-tight font-semibold tracking-tight text-slate-950 capitalize dark:text-white" title={queue.name}>
                            {queue.name}
                        </h3>
                        <p className="mt-1 truncate text-xs text-slate-600 dark:text-slate-400">
                            {getSubtitle()}
                        </p>
                    </div>
                </div>
                {isHospitalQueue && (
                    <div className="relative mt-2.5 flex flex-wrap items-center gap-1.5">
                        {queue.session_token_cap ? (
                            <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold tabular-nums ${
                                (queue.cap_used ?? 0) >= queue.session_token_cap
                                    ? "bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/40 dark:text-rose-300"
                                    : "bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-950/40 dark:text-blue-300"
                            }`}>
                                {(queue.cap_used ?? 0)} / {queue.session_token_cap} OPD cap
                            </span>
                        ) : null}
                        {(queue.booked_appointments_today ?? 0) > 0 && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 tabular-nums">
                                {queue.booked_appointments_today} booked
                            </span>
                        )}
                        {queue.avg_rating != null && (queue.feedback_count ?? 0) > 0 && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 tabular-nums">
                                {queue.avg_rating.toFixed(1)} ★ ({queue.feedback_count})
                            </span>
                        )}
                    </div>
                )}

                <div className="relative mt-4 flex flex-wrap items-end justify-between gap-x-3 gap-y-2">
                    <p className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                        <span className="break-all text-3xl leading-none font-semibold tracking-tight text-slate-950 tabular-nums dark:text-white">
                            {queue.total_served}
                        </span>
                        <span className="text-xs font-medium text-slate-600 dark:text-slate-400">served</span>
                    </p>
                    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 pb-0.5">
                        {queue.is_paused && (
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-inset ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-800">
                                <span className="size-1.5 rounded-full bg-amber-500" aria-hidden="true" />
                                Paused
                            </span>
                        )}
                        {(!queue.is_paused || !isActive || (queue.open_time && queue.close_time)) && renderTelemetry()}
                    </div>
                </div>

                {err && <p role="alert" className="relative mt-2 text-xs text-rose-600 dark:text-rose-400">{err}</p>}
            </div>

            <div className="relative flex items-center justify-between gap-2 border-t border-dashed border-slate-300/90 px-4 py-2.5 dark:border-slate-700">
                <span aria-hidden="true" className="pointer-events-none absolute -top-px left-0 h-4 w-2 -translate-y-1/2 rounded-r-full border border-l-0 border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950" />
                <span aria-hidden="true" className="pointer-events-none absolute -top-px right-0 h-4 w-2 -translate-y-1/2 rounded-l-full border border-r-0 border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950" />
                <button
                    type="button"
                    onClick={handleOpenQrModal}
                    className="flex min-h-9 cursor-pointer items-center gap-2 rounded-lg px-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 dark:text-slate-300 dark:hover:bg-slate-800"
                    title="Customer Check-in QR Code"
                    aria-label="Customer Check-in QR Code"
                >
                    <QrCode aria-hidden="true" className="size-4 shrink-0" />
                    <span>Check-in QR</span>
                </button>

                <Link
                    href={`${dashBase}/queues/${queue.id}`}
                    onClick={(e) => e.stopPropagation()}
                    className={`flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 ${
                        isActive
                            ? "bg-indigo-600 text-white hover:bg-indigo-700"
                            : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                    }`}
                >
                    <span>{isGlobalOrOrgAdmin ? "View" : "Manage"}</span>
                    <ArrowRight aria-hidden="true" className="size-3.5" />
                </Link>
            </div>
        </div>

            {/* ── Modals (rendered outside clickable card to prevent click-through navigation) ── */}
            <ConfirmModal
                isOpen={showDeleteConfirm}
                title="Delete Queue"
                message={`Are you sure you want to permanently delete the queue "${queue.name}"? All associated tokens and data will be lost forever.`}
                confirmLabel="Delete"
                confirmVariant="danger"
                onConfirm={handleDelete}
                onCancel={() => setShowDeleteConfirm(false)}
                isLoading={deleting}
            />

            <EditQueueModal
                isOpen={showEdit}
                onClose={() => setShowEdit(false)}
                queue={queue}
                onUpdated={onToggled}
            />

            {/* ── Quick QR Popup Modal (Animated Origin Scale Outward from Button) ── */}
            <AnimatePresence>
                {showQrModal && (
                    <ModalPortal>
                        <motion.div 
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            transition={{ duration: 0.18 }}
                            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
                            onClick={(e) => {
                                e.stopPropagation();
                                setShowQrModal(false);
                            }}
                        >
                            <motion.div 
                                initial={{
                                    scale: 0.05,
                                    x: originDelta.x,
                                    y: originDelta.y,
                                    opacity: 0,
                                }}
                                animate={{
                                    scale: 1,
                                    x: 0,
                                    y: 0,
                                    opacity: 1,
                                }}
                                exit={{
                                    scale: 0.05,
                                    x: originDelta.x,
                                    y: originDelta.y,
                                    opacity: 0,
                                }}
                                transition={{
                                    type: "spring",
                                    stiffness: 380,
                                    damping: 28,
                                    mass: 0.8,
                                }}
                                className="bg-white dark:bg-slate-900 rounded-2xl p-6 max-w-sm w-full shadow-2xl border border-slate-200 dark:border-slate-800 relative"
                                onClick={(e) => e.stopPropagation()}
                            >
                                <button
                                    type="button"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        setShowQrModal(false);
                                    }}
                                    className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                                >
                                    <X className="w-4 h-4" />
                                </button>

                                <div className="text-center mb-3">
                                    <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-400 border border-indigo-200/60 dark:border-indigo-800/40">
                                        Token #{queue.prefix}
                                    </span>
                                    <h3 className="text-base font-semibold text-slate-900 dark:text-white mt-1.5 truncate">
                                        {queue.name}
                                    </h3>
                                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                        Scan to take a token & join the live queue
                                    </p>
                                </div>

                                <div className="flex items-center justify-center py-2">
                                    <QueueQRCode 
                                        queueId={queue.id} 
                                        queueName={queue.name} 
                                        isSessionActive={Boolean(isActive && !queue.is_paused && queue.token_session_id)}
                                        isCollapsible={false} 
                                    />
                                </div>

                                <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
                                    <Link
                                        href={`/qr/${queue.id}`}
                                        target="_blank"
                                        onClick={(e) => e.stopPropagation()}
                                        className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 dark:text-indigo-400 flex items-center gap-1"
                                    >
                                        <span>Full Screen</span>
                                        <ExternalLink className="w-3 h-3" />
                                    </Link>

                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setShowQrModal(false);
                                        }}
                                        className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                                    >
                                        Done
                                    </button>
                                </div>
                            </motion.div>
                        </motion.div>
                    </ModalPortal>
                )}
            </AnimatePresence>
        </>
    );
});

export default QueueCard;
