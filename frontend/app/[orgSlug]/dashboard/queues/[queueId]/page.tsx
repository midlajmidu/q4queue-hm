"use client";

import { use, useState, useEffect, useCallback, useMemo, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { useDashBase } from "@/hooks/useDashBase";
import { useAuth } from "@/hooks/useAuth";
import type { QueueResponse, SessionResponse, PaginatedSessionResponse } from "@/types/api";
import {
    CalendarDays,
    ChevronLeft,
    ChevronRight,
    ChevronDown,
    Plus,
    Loader2,
    LayoutGrid,
    List,
    Pause,
    Play,
    Square,
    Pencil,
    Check,
    X,
    MoreHorizontal,
    ArrowRight,
    RotateCcw,
} from "lucide-react";
import { toast } from "sonner";
import { useBranchTimezone } from "@/context/BranchTimezoneContext";
import { localTodayStr } from "@/lib/tzformat";
import ConfirmModal from "@/components/ConfirmModal";
import { EntitlementLimitNotice } from "@/components/EntitlementLimitNotice";
import { ContactSalesModal } from "@/components/ContactSalesModal";

interface PageProps {
    params: Promise<{ queueId: string }>;
}

const WEEKDAYS_SHORT = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

function toIsoDate(year: number, monthIndex: number, day: number): string {
    return `${year}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function formatFullSessionDate(dateStr: string): string {
    try {
        const d = new Date(dateStr + "T12:00:00");
        return d.toLocaleDateString("en-US", {
            weekday: "long",
            month: "long",
            day: "numeric",
            year: "numeric",
        });
    } catch {
        return dateStr;
    }
}

function formatShortSessionDate(dateStr: string): string {
    try {
        const d = new Date(dateStr + "T12:00:00");
        return d.toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
            year: "numeric",
        });
    } catch {
        return dateStr;
    }
}

function formatWeekday(dateStr: string, style: "long" | "short" = "short"): string {
    try {
        const d = new Date(dateStr + "T12:00:00");
        return d.toLocaleDateString("en-US", { weekday: style });
    } catch {
        return "";
    }
}

function isSameDay(dateStr: string, tz: string): boolean {
    return dateStr === localTodayStr(tz);
}

interface DateFilterPopoverProps {
    value: string;
    onChange: (date: string) => void;
    todayStr: string;
}

function DateFilterPopover({ value, onChange, todayStr }: DateFilterPopoverProps) {
    const [open, setOpen] = useState(false);
    const containerRef = useRef<HTMLDivElement>(null);

    const initialBase = useMemo(() => {
        const source = value || todayStr;
        const parsed = new Date(source + "T12:00:00");
        if (Number.isNaN(parsed.getTime())) {
            const now = new Date();
            return { year: now.getFullYear(), month: now.getMonth() };
        }
        return { year: parsed.getFullYear(), month: parsed.getMonth() };
    }, [value, todayStr]);

    const [viewYear, setViewYear] = useState(initialBase.year);
    const [viewMonth, setViewMonth] = useState(initialBase.month);

    const toggleOpen = () => {
        if (!open) {
            setViewYear(initialBase.year);
            setViewMonth(initialBase.month);
        }
        setOpen(prev => !prev);
    };

    useEffect(() => {
        if (!open) return;
        const onPointerDown = (e: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
                setOpen(false);
            }
        };
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                setOpen(false);
                containerRef.current?.querySelector<HTMLButtonElement>("button[data-trigger='date']")?.focus();
            }
        };
        document.addEventListener("mousedown", onPointerDown);
        document.addEventListener("keydown", onKeyDown);
        return () => {
            document.removeEventListener("mousedown", onPointerDown);
            document.removeEventListener("keydown", onKeyDown);
        };
    }, [open]);

    const monthLabel = new Date(viewYear, viewMonth, 1).toLocaleDateString("en-US", {
        month: "long",
        year: "numeric",
    });

    const calendarCells = useMemo(() => {
        const firstDayOfWeek = new Date(viewYear, viewMonth, 1).getDay();
        const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
        const cells: (number | null)[] = [];
        for (let i = 0; i < firstDayOfWeek; i++) cells.push(null);
        for (let d = 1; d <= daysInMonth; d++) cells.push(d);
        while (cells.length % 7 !== 0) cells.push(null);
        return cells;
    }, [viewYear, viewMonth]);

    const goPrevMonth = () => {
        if (viewMonth === 0) {
            setViewYear(y => y - 1);
            setViewMonth(11);
        } else {
            setViewMonth(m => m - 1);
        }
    };

    const goNextMonth = () => {
        if (viewMonth === 11) {
            setViewYear(y => y + 1);
            setViewMonth(0);
        } else {
            setViewMonth(m => m + 1);
        }
    };

    return (
        <div ref={containerRef} className="relative flex items-center gap-1.5">
            <button
                type="button"
                data-trigger="date"
                aria-expanded={open}
                aria-haspopup="dialog"
                onClick={toggleOpen}
                className={`inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-[13px] font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/30 ${value
                    ? "border-indigo-200 bg-indigo-50/70 text-indigo-800 hover:border-indigo-300 dark:border-indigo-800/70 dark:bg-indigo-950/50 dark:text-indigo-200"
                    : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    }`}
            >
                <CalendarDays className={`h-3.5 w-3.5 shrink-0 ${value ? "text-indigo-600 dark:text-indigo-400" : "text-slate-400"}`} />
                <span className="tabular-nums">{value ? formatShortSessionDate(value) : "Filter date"}</span>
                <ChevronDown className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform ${open ? "rotate-180" : ""}`} />
            </button>

            {value && (
                <button
                    type="button"
                    onClick={() => {
                        onChange("");
                        setOpen(false);
                    }}
                    aria-label="Reset date filter"
                    title="Reset date filter"
                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/30 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                >
                    <X className="h-3.5 w-3.5" />
                </button>
            )}

            {open && (
                <div
                    role="dialog"
                    aria-label="Choose session date"
                    className="absolute right-0 top-full z-40 mt-2 w-[276px] rounded-lg border border-slate-200 bg-white p-3 shadow-lg dark:border-slate-700 dark:bg-slate-900"
                >
                    <div className="mb-2.5 flex items-center justify-between">
                        <button
                            type="button"
                            onClick={goPrevMonth}
                            aria-label="Previous month"
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 cursor-pointer dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                        >
                            <ChevronLeft className="h-4 w-4" />
                        </button>
                        <span className="text-[13px] font-semibold text-slate-900 dark:text-white">{monthLabel}</span>
                        <button
                            type="button"
                            onClick={goNextMonth}
                            aria-label="Next month"
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 cursor-pointer dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                        >
                            <ChevronRight className="h-4 w-4" />
                        </button>
                    </div>

                    <div className="mb-1 grid grid-cols-7 gap-0.5 text-center">
                        {WEEKDAYS_SHORT.map(day => (
                            <span key={day} className="py-1 text-[11px] font-medium text-slate-400 dark:text-slate-500">
                                {day}
                            </span>
                        ))}
                    </div>

                    <div className="grid grid-cols-7 gap-0.5">
                        {calendarCells.map((day, idx) => {
                            if (day === null) {
                                return <span key={`empty-${idx}`} className="h-8 w-full" />;
                            }
                            const iso = toIsoDate(viewYear, viewMonth, day);
                            const isSelected = value === iso;
                            const isTodayCell = iso === todayStr;

                            return (
                                <button
                                    key={iso}
                                    type="button"
                                    onClick={() => {
                                        onChange(iso);
                                        setOpen(false);
                                    }}
                                    aria-label={formatFullSessionDate(iso)}
                                    aria-pressed={isSelected}
                                    className={`h-8 w-full rounded-md text-xs font-medium tabular-nums transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 ${isSelected
                                        ? "bg-indigo-600 text-white hover:bg-indigo-700"
                                        : isTodayCell
                                            ? "border border-indigo-300 bg-indigo-50/50 text-indigo-700 hover:bg-indigo-100/70 dark:border-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300"
                                            : "text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                                        }`}
                                >
                                    {day}
                                </button>
                            );
                        })}
                    </div>

                    <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5 dark:border-slate-800">
                        <button
                            type="button"
                            onClick={() => {
                                onChange(todayStr);
                                setOpen(false);
                            }}
                            className="rounded-md px-2 py-1 text-xs font-medium text-indigo-600 transition-colors hover:bg-indigo-50 cursor-pointer dark:text-indigo-400 dark:hover:bg-indigo-950/60"
                        >
                            Today
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                onChange("");
                                setOpen(false);
                            }}
                            disabled={!value}
                            className="rounded-md px-2 py-1 text-xs font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                        >
                            Clear filter
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}

export default function QueueSessionListPage({ params }: PageProps) {
    const { queueId } = use(params);
    const dashBase = useDashBase();
    const { user } = useAuth();
    const router = useRouter();
    const tz = useBranchTimezone();
    const isGlobalOrOrgAdmin = user?.role === "super_admin" || user?.role === "organization_admin";
    const todayStr = useMemo(() => localTodayStr(tz), [tz]);

    const [queue, setQueue] = useState<QueueResponse | null>(null);
    const [sessions, setSessions] = useState<SessionResponse[]>([]);
    const [total, setTotal] = useState(0);
    const [page, setPage] = useState(1);
    const LIMIT = 20;
    const [loading, setLoading] = useState(true);
    const [loadingMore, setLoadingMore] = useState(false);
    const [loadError, setLoadError] = useState<string | null>(null);

    const [selectedDate, setSelectedDate] = useState<string>("");
    const [viewMode, setViewMode] = useState<"cards" | "list">("cards");
    const [collapsedMonths, setCollapsedMonths] = useState<Record<string, boolean>>({});
    const [openMenuId, setOpenMenuId] = useState<string | null>(null);

    // Close overflow menus on outside click or Escape
    useEffect(() => {
        if (!openMenuId) return;
        const onPointerDown = (e: MouseEvent) => {
            const target = e.target as HTMLElement | null;
            if (!target?.closest(`[data-session-menu="${openMenuId}"]`)) {
                setOpenMenuId(null);
            }
        };
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                setOpenMenuId(null);
            }
        };
        document.addEventListener("mousedown", onPointerDown);
        document.addEventListener("keydown", onKeyDown);
        return () => {
            document.removeEventListener("mousedown", onPointerDown);
            document.removeEventListener("keydown", onKeyDown);
        };
    }, [openMenuId]);

    const toggleMonthCollapse = (monthKey: string) => {
        setCollapsedMonths(prev => ({
            ...prev,
            [monthKey]: !prev[monthKey],
        }));
    };

    // Strict separation: active (live or paused) vs closed/historical
    const { activeSessions, historySessions } = useMemo(() => {
        const active: SessionResponse[] = [];
        const history: SessionResponse[] = [];

        for (const session of sessions) {
            if (session.is_active !== false) {
                active.push(session);
            } else {
                history.push(session);
            }
        }

        return { activeSessions: active, historySessions: history };
    }, [sessions]);

    // Group ONLY historical sessions by Month & Year (preserving existing order)
    const groupedHistory = useMemo(() => {
        const map = new Map<string, {
            monthKey: string;
            monthLabel: string;
            totalIssued: number;
            totalServed: number;
            items: SessionResponse[];
        }>();

        historySessions.forEach(session => {
            const d = new Date(session.session_date + "T12:00:00");
            const monthKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
            const monthLabel = d.toLocaleDateString("en-US", { month: "long", year: "numeric" });

            if (!map.has(monthKey)) {
                map.set(monthKey, {
                    monthKey,
                    monthLabel,
                    totalIssued: 0,
                    totalServed: 0,
                    items: [],
                });
            }
            const group = map.get(monthKey)!;
            group.items.push(session);
            group.totalIssued += session.total_issued || 0;
            group.totalServed += session.total_served || 0;
        });

        return Array.from(map.values());
    }, [historySessions]);

    // Create session modal state
    const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
    const [newSessionDate, setNewSessionDate] = useState(() => localTodayStr(tz));
    const [newSessionTitle, setNewSessionTitle] = useState("");
    const [creatingSession, setCreatingSession] = useState(false);
    const [createError, setCreateError] = useState<string | null>(null);
    const [showContactSales, setShowContactSales] = useState(false);

    useEffect(() => {
        if (!isCreateModalOpen) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape" && !creatingSession) {
                setIsCreateModalOpen(false);
            }
        };
        document.addEventListener("keydown", onKeyDown);
        return () => document.removeEventListener("keydown", onKeyDown);
    }, [isCreateModalOpen, creatingSession]);

    // Inline edit session title state
    const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
    const [editingTitle, setEditingTitle] = useState("");
    const [updatingTitle, setUpdatingTitle] = useState(false);

    // End session confirmation modal & action loading states
    const [sessionToEnd, setSessionToEnd] = useState<SessionResponse | null>(null);
    const [sessionActionLoading, setSessionActionLoading] = useState<Record<string, string>>({});

    const handleToggleSessionActive = async (session: SessionResponse) => {
        const currentlyActive = session.is_active !== false;
        if (currentlyActive && !sessionToEnd) {
            setOpenMenuId(null);
            setSessionToEnd(session);
            return;
        }

        const nextActive = !currentlyActive;
        setOpenMenuId(null);
        setSessionActionLoading(prev => ({ ...prev, [session.id]: "active" }));
        try {
            await api.toggleSessionActive(session.id, nextActive);
            setSessions(prev => prev.map(s => (s.id === session.id ? { ...s, is_active: nextActive } : s)));
            if (nextActive) {
                toast.success("Session activated. Ready for customer tokens.");
            } else {
                toast.warning("Session ended. Token registrations are now closed.");
            }
            setSessionToEnd(null);
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : "Failed to update session status";
            toast.error(msg);
        } finally {
            setSessionActionLoading(prev => {
                const copy = { ...prev };
                delete copy[session.id];
                return copy;
            });
        }
    };

    const handleToggleSessionPaused = async (session: SessionResponse) => {
        const currentlyPaused = session.is_paused === true;
        const nextPaused = !currentlyPaused;
        setOpenMenuId(null);
        setSessionActionLoading(prev => ({ ...prev, [session.id]: "paused" }));
        try {
            await api.toggleSessionPaused(session.id, nextPaused);
            setSessions(prev => prev.map(s => (s.id === session.id ? { ...s, is_paused: nextPaused } : s)));
            if (nextPaused) {
                toast.warning("Session paused. Token registrations are temporarily halted.");
            } else {
                toast.success("Session resumed. Ready for customer tokens.");
            }
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : "Failed to pause/resume session";
            toast.error(msg);
        } finally {
            setSessionActionLoading(prev => {
                const copy = { ...prev };
                delete copy[session.id];
                return copy;
            });
        }
    };

    const loadSessions = useCallback(async (pageNum: number, append = false, dateToUse?: string) => {
        if (append) setLoadingMore(true);
        try {
            if (!append) setLoadError(null);
            const offset = (pageNum - 1) * LIMIT;
            const cleanDate = dateToUse && dateToUse.trim() ? dateToUse.trim() : undefined;
            const res: PaginatedSessionResponse = await api.listQueueSessions(queueId, LIMIT, offset, cleanDate);
            setSessions(prev => (append ? [...prev, ...res.items] : res.items));
            setTotal(res.total);
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : "Failed to load sessions";
            console.error("Failed to load sessions:", err);
            if (!append) setLoadError(msg);
            toast.error(msg);
        } finally {
            setLoadingMore(false);
        }
    }, [queueId]);

    useEffect(() => {
        api.getQueue(queueId).then(q => {
            setQueue(q);
            if (typeof window !== "undefined") {
                try {
                    sessionStorage.setItem(`queue_cache_${queueId}`, JSON.stringify(q));
                } catch { }
            }
        }).catch(() => { });
    }, [queueId]);

    useEffect(() => {
        setLoading(true);
        setPage(1);
        loadSessions(1, false, selectedDate).finally(() => setLoading(false));
    }, [queueId, selectedDate, loadSessions]);

    const openCreateModal = () => {
        setCreateError(null);
        setNewSessionDate(localTodayStr(tz));
        setNewSessionTitle("");
        setIsCreateModalOpen(true);
    };

    const handleCreateSession = async (e: React.FormEvent) => {
        e.preventDefault();
        setCreateError(null);

        if (!newSessionDate) {
            setCreateError("Please select a date for the session.");
            return;
        }

        setCreatingSession(true);
        try {
            const newSession = await api.createQueueSession(queueId, {
                session_date: newSessionDate,
                title: newSessionTitle.trim() || undefined,
            });
            toast.success("Session ready");
            setIsCreateModalOpen(false);
            setNewSessionTitle("");
            loadSessions(1, false, selectedDate);
            router.push(`${dashBase}/queues/${queueId}/sessions/${newSession.id}`);
        } catch (err: unknown) {
            const detail =
                typeof err === "object" && err !== null && "detail" in err
                    ? String((err as { detail: unknown }).detail)
                    : err instanceof Error
                        ? err.message
                        : "Failed to create session";
            setCreateError(detail);
        } finally {
            setCreatingSession(false);
        }
    };

    const handleStartEdit = (session: SessionResponse) => {
        setOpenMenuId(null);
        setEditingSessionId(session.id);
        setEditingTitle(session.title && session.title !== session.session_date ? session.title : "");
    };

    const handleCancelEdit = () => {
        setEditingSessionId(null);
        setEditingTitle("");
    };

    const handleSaveEdit = async (session: SessionResponse) => {
        const trimmed = editingTitle.trim();
        if (!trimmed) {
            toast.error("Session name cannot be empty");
            return;
        }
        if (trimmed.length > 200) {
            toast.error("Session name cannot exceed 200 characters");
            return;
        }
        setUpdatingTitle(true);
        try {
            const updated = await api.updateSession(session.id, { title: trimmed });
            setSessions(prev => prev.map(s => (s.id === session.id ? { ...s, title: updated.title } : s)));
            toast.success("Session name updated");
            setEditingSessionId(null);
        } catch (err: unknown) {
            const detail =
                typeof err === "object" && err !== null && "detail" in err
                    ? String((err as { detail: unknown }).detail)
                    : err instanceof Error
                        ? err.message
                        : "Failed to update session name";
            toast.error(detail);
        } finally {
            setUpdatingTitle(false);
        }
    };

    const handleLoadMore = async () => {
        const nextPage = page + 1;
        setPage(nextPage);
        await loadSessions(nextPage, true, selectedDate);
    };

    const hasMore = sessions.length < total;
    const isMultiActive = activeSessions.length > 1;

    const renderOverflowMenu = (session: SessionResponse, onFeaturedSurface = false) => {
        if (isGlobalOrOrgAdmin) return null;
        const isActive = session.is_active !== false;
        const isOpen = openMenuId === session.id;
        const isBusy = sessionActionLoading[session.id] !== undefined;

        return (
            <div className="relative" data-session-menu={session.id}>
                <button
                    type="button"
                    aria-label="More session actions"
                    aria-expanded={isOpen}
                    aria-haspopup="menu"
                    disabled={isBusy}
                    onClick={() => setOpenMenuId(prev => (prev === session.id ? null : session.id))}
                    className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors cursor-pointer disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/30 ${isOpen
                        ? "border-slate-300 bg-white text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-white"
                        : onFeaturedSurface
                            ? "border-transparent text-slate-400 hover:border-slate-200/80 hover:bg-white/85 hover:text-slate-700 dark:hover:border-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                            : "border-transparent text-slate-400 hover:border-slate-200 hover:bg-slate-100 hover:text-slate-700 dark:hover:border-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                        }`}
                >
                    <MoreHorizontal className="h-4 w-4" />
                </button>

                {isOpen && (
                    <div
                        role="menu"
                        aria-label="Session actions"
                        className="absolute right-0 top-full z-30 mt-1.5 w-44 rounded-lg border border-slate-200 bg-white p-1 shadow-lg dark:border-slate-700 dark:bg-slate-900"
                    >
                        <button
                            type="button"
                            role="menuitem"
                            onClick={() => handleStartEdit(session)}
                            className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-[13px] font-medium text-slate-700 transition-colors hover:bg-slate-100 cursor-pointer dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                            <Pencil className="h-3.5 w-3.5 text-slate-400" />
                            <span>Rename</span>
                        </button>

                        <div className="my-1 border-t border-slate-100 dark:border-slate-800" />

                        {isActive ? (
                            <button
                                type="button"
                                role="menuitem"
                                onClick={() => handleToggleSessionActive(session)}
                                className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-[13px] font-medium text-rose-600 transition-colors hover:bg-rose-50 cursor-pointer dark:text-rose-400 dark:hover:bg-rose-950/50"
                            >
                                <Square className="h-3.5 w-3.5 fill-current" />
                                <span>End session</span>
                            </button>
                        ) : (
                            <button
                                type="button"
                                role="menuitem"
                                onClick={() => handleToggleSessionActive(session)}
                                className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-[13px] font-medium text-emerald-700 transition-colors hover:bg-emerald-50 cursor-pointer dark:text-emerald-400 dark:hover:bg-emerald-950/50"
                            >
                                <RotateCcw className="h-3.5 w-3.5" />
                                <span>Reopen session</span>
                            </button>
                        )}
                    </div>
                )}
            </div>
        );
    };

    const renderInlineEditor = (session: SessionResponse, featured = false) => (
        <div className="flex flex-wrap items-center gap-2">
            <input
                type="text"
                value={editingTitle}
                onChange={e => setEditingTitle(e.target.value)}
                onKeyDown={e => {
                    if (e.key === "Enter") handleSaveEdit(session);
                    if (e.key === "Escape") handleCancelEdit();
                }}
                autoFocus
                maxLength={200}
                placeholder="Session name"
                className={
                    featured
                        ? "h-9 w-56 min-w-0 max-w-full rounded-lg border border-indigo-500 bg-white px-3 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:bg-slate-950 dark:text-white"
                        : "h-8 w-44 rounded-md border border-indigo-500 bg-white px-2.5 text-[13px] font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:bg-slate-950 dark:text-white"
                }
            />
            <button
                type="button"
                onClick={() => handleSaveEdit(session)}
                disabled={updatingTitle}
                className={
                    featured
                        ? "inline-flex h-9 items-center gap-1 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
                        : "inline-flex h-8 w-8 items-center justify-center rounded-md bg-indigo-600 text-white transition-colors hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
                }
                aria-label="Save session name"
            >
                {updatingTitle ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : featured ? "Save" : <Check className="h-3.5 w-3.5" />}
            </button>
            <button
                type="button"
                onClick={handleCancelEdit}
                disabled={updatingTitle}
                className={
                    featured
                        ? "inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 disabled:opacity-50 cursor-pointer dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                        : "inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 disabled:opacity-50 cursor-pointer dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                }
                aria-label="Cancel rename"
            >
                <X className="h-3.5 w-3.5" />
            </button>
        </div>
    );

    const renderFeaturedActiveSession = (session: SessionResponse) => {
        const isPaused = session.is_paused === true;
        const isBusy = sessionActionLoading[session.id] !== undefined;
        const hasCustomTitle = Boolean(session.title && session.title !== session.session_date);
        const sessionHref = `${dashBase}/queues/${queueId}/sessions/${session.id}`;
        const todayFlag = isSameDay(session.session_date, tz);
        const waveUid = session.id.replace(/[^a-zA-Z0-9_-]/g, "");

        return (
            <article
                key={session.id}
                className="relative flex flex-col justify-between rounded-[12px] border border-slate-200/90 bg-white p-5 sm:px-6 sm:py-5 text-slate-950 shadow-[0_1px_2px_rgba(15,23,42,0.03),0_8px_24px_-10px_rgba(81,59,250,0.07)] dark:border-slate-800 dark:bg-slate-900 dark:text-white dark:shadow-none"
            >
                {/* Minimal low-opacity atmospheric mesh & folded-light silk gradient (static) */}
                <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 select-none overflow-hidden rounded-[12px]"
                >
                    {/* Subtle top-right specular hairline accent */}
                    <div className="absolute inset-x-0 top-0 h-px bg-[linear-gradient(90deg,transparent_0%,transparent_38%,rgba(99,102,241,0.18)_72%,rgba(59,130,246,0.2)_92%,transparent_100%)] dark:opacity-70" />

                    {/* Ultra-light CSS ambient mesh wash (~4-7% opacity, anchored right, pure white left) */}
                    <div className="absolute inset-0 bg-[radial-gradient(ellipse_56%_95%_at_96%_100%,rgba(81,59,250,0.075),transparent_70%),radial-gradient(ellipse_48%_85%_at_86%_0%,rgba(59,130,246,0.055),transparent_68%),linear-gradient(112deg,rgba(255,255,255,0)_0%,rgba(255,255,255,0)_50%,rgba(238,242,255,0.55)_82%,rgba(224,231,255,0.45)_100%)] dark:bg-[radial-gradient(ellipse_56%_95%_at_96%_100%,rgba(99,102,241,0.14),transparent_70%),radial-gradient(ellipse_48%_85%_at_86%_0%,rgba(56,189,248,0.08),transparent_68%)]" />

                    {/* Minimalist folded-silk contour curves on the right third */}
                    <svg
                        viewBox="0 0 1200 240"
                        preserveAspectRatio="xMaxYMid slice"
                        className="relative h-full w-full dark:opacity-90"
                    >
                        <defs>
                            <linearGradient id={`q4q-fold-a-${waveUid}`} x1="48%" y1="10%" x2="100%" y2="95%">
                                <stop offset="0%" stopColor="#6366F1" stopOpacity="0" />
                                <stop offset="55%" stopColor="#6366F1" stopOpacity="0.028" />
                                <stop offset="100%" stopColor="#513BFA" stopOpacity="0.06" />
                            </linearGradient>
                            <linearGradient id={`q4q-fold-b-${waveUid}`} x1="60%" y1="30%" x2="100%" y2="100%">
                                <stop offset="0%" stopColor="#3B82F6" stopOpacity="0" />
                                <stop offset="50%" stopColor="#3B82F6" stopOpacity="0.025" />
                                <stop offset="100%" stopColor="#6366F1" stopOpacity="0.055" />
                            </linearGradient>
                            <linearGradient id={`q4q-edge-a-${waveUid}`} x1="46%" y1="85%" x2="100%" y2="12%">
                                <stop offset="0%" stopColor="#6366F1" stopOpacity="0" />
                                <stop offset="55%" stopColor="#6366F1" stopOpacity="0.055" />
                                <stop offset="100%" stopColor="#3B82F6" stopOpacity="0.11" />
                            </linearGradient>
                            <linearGradient id={`q4q-edge-b-${waveUid}`} x1="58%" y1="95%" x2="100%" y2="45%">
                                <stop offset="0%" stopColor="#513BFA" stopOpacity="0" />
                                <stop offset="100%" stopColor="#513BFA" stopOpacity="0.08" />
                            </linearGradient>
                        </defs>

                        <path
                            d="M 540 240 C 695 228, 805 132, 965 104 C 1068 86, 1144 42, 1200 4 L 1200 240 Z"
                            fill={`url(#q4q-fold-a-${waveUid})`}
                        />
                        <path
                            d="M 690 240 C 820 226, 916 174, 1052 156 C 1126 146, 1168 122, 1200 98 L 1200 240 Z"
                            fill={`url(#q4q-fold-b-${waveUid})`}
                        />

                        <path
                            d="M 540 240 C 695 228, 805 132, 965 104 C 1068 86, 1144 42, 1200 4"
                            fill="none"
                            stroke={`url(#q4q-edge-a-${waveUid})`}
                            strokeWidth="1"
                        />
                        <path
                            d="M 690 240 C 820 226, 916 174, 1052 156 C 1126 146, 1168 122, 1200 98"
                            fill="none"
                            stroke={`url(#q4q-edge-b-${waveUid})`}
                            strokeWidth="1"
                        />
                    </svg>
                </div>

                {/* Top: Minimal Status Pill & Secondary Overflow Menu */}
                <div className="relative z-10 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                        <span
                            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${isPaused
                                ? "border-amber-500/25 bg-amber-500/[0.07] text-amber-700 dark:border-amber-400/25 dark:bg-amber-400/10 dark:text-amber-300"
                                : "border-emerald-500/20 bg-emerald-500/[0.06] text-emerald-700 dark:border-emerald-400/20 dark:bg-emerald-400/10 dark:text-emerald-400"
                                }`}
                        >
                            <span
                                aria-hidden="true"
                                className={`h-1.5 w-1.5 rounded-full ${isPaused ? "bg-amber-500 dark:bg-amber-400" : "bg-emerald-500 dark:bg-emerald-400"
                                    }`}
                            />
                            {isPaused ? "Paused" : "Live"}
                        </span>
                        {todayFlag && (
                            <span className="text-xs font-medium text-slate-400 dark:text-slate-500">
                                · Today
                            </span>
                        )}
                    </div>

                    {renderOverflowMenu(session, true)}
                </div>

                {/* Middle: Asymmetrical Date & Prominent Tabular Metrics */}
                <div
                    className={`relative z-10 my-5 flex flex-col gap-5 ${isMultiActive ? "sm:flex-row sm:items-end sm:justify-between" : "md:flex-row md:items-end md:justify-between"
                        }`}
                >
                    <div className="min-w-0 flex-1 space-y-1">
                        {editingSessionId === session.id ? (
                            renderInlineEditor(session, true)
                        ) : (
                            <>
                                <h3
                                    className={`font-semibold tracking-[-0.02em] text-slate-950 leading-tight dark:text-white ${isMultiActive ? "text-[22px]" : "text-[24px] sm:text-[27px]"
                                        }`}
                                >
                                    {formatFullSessionDate(session.session_date)}
                                </h3>
                                {hasCustomTitle && (
                                    <p className="truncate text-sm text-slate-500 dark:text-slate-400">
                                        {session.title}
                                    </p>
                                )}
                            </>
                        )}
                    </div>

                    <div className="flex shrink-0 items-end gap-6 sm:gap-8">
                        <div className="flex flex-col gap-1">
                            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Issued</span>
                            <span className="text-[28px] sm:text-[30px] font-semibold leading-none tracking-tight tabular-nums text-slate-950 dark:text-white">
                                {session.total_issued}
                            </span>
                        </div>

                        <div aria-hidden="true" className="h-9 w-px bg-slate-200/85 dark:bg-slate-800" />

                        <div className="flex flex-col gap-1">
                            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Served</span>
                            <span className="text-[28px] sm:text-[30px] font-semibold leading-none tracking-tight tabular-nums text-slate-950 dark:text-white">
                                {session.total_served}
                            </span>
                        </div>
                    </div>
                </div>

                {/* Bottom: Contextual Pause/Resume & Primary Brand Continue CTA */}
                <div className="relative z-10 flex flex-col-reverse gap-2.5 border-t border-slate-200/70 pt-3.5 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
                    <div>
                        {!isGlobalOrOrgAdmin && (
                            <button
                                type="button"
                                onClick={() => handleToggleSessionPaused(session)}
                                disabled={isBusy}
                                className={`inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg border px-4 text-[13px] font-medium transition-colors cursor-pointer disabled:opacity-40 sm:w-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/30 ${isPaused
                                    ? "border-amber-200 bg-amber-50/80 text-amber-800 hover:bg-amber-100/70 dark:border-amber-800/60 dark:bg-amber-950/60 dark:text-amber-300 dark:hover:bg-amber-900/50"
                                    : "border-slate-200/90 bg-white/85 text-slate-700 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-950 dark:border-slate-700 dark:bg-slate-900/80 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-white"
                                    }`}
                            >
                                {sessionActionLoading[session.id] === "paused" ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : isPaused ? (
                                    <Play className="h-3.5 w-3.5" />
                                ) : (
                                    <Pause className="h-3.5 w-3.5" />
                                )}
                                <span>{isPaused ? "Resume session" : "Pause session"}</span>
                            </button>
                        )}
                    </div>

                    <Link
                        href={sessionHref}
                        className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 text-[13px] font-semibold text-white transition-colors hover:bg-indigo-700 sm:w-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40"
                    >
                        <span>Continue session</span>
                        <ArrowRight className="h-4 w-4" />
                    </Link>
                </div>
            </article>
        );
    };

    const renderHistoryCard = (session: SessionResponse) => {
        const hasCustomTitle = Boolean(session.title && session.title !== session.session_date);
        const sessionHref = `${dashBase}/queues/${queueId}/sessions/${session.id}`;
        const weekday = formatWeekday(session.session_date, "short");

        return (
            <article
                key={session.id}
                className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-5 transition-colors hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700"
            >
                <div>
                    {/* Top row: Date & overflow menu */}
                    <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                            {editingSessionId === session.id ? (
                                renderInlineEditor(session)
                            ) : (
                                <>
                                    <h4 className="truncate text-[15px] font-semibold leading-snug text-slate-900 tabular-nums dark:text-white">
                                        {formatShortSessionDate(session.session_date)}
                                    </h4>
                                    <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                                        <span className="inline-flex items-center gap-1.5">
                                            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-slate-400 dark:bg-slate-500" />
                                            <span>Closed</span>
                                        </span>
                                        {weekday && (
                                            <>
                                                <span aria-hidden="true">·</span>
                                                <span>{weekday}</span>
                                            </>
                                        )}
                                        {hasCustomTitle && (
                                            <>
                                                <span aria-hidden="true">·</span>
                                                <span className="truncate">{session.title}</span>
                                            </>
                                        )}
                                    </p>
                                </>
                            )}
                        </div>

                        {renderOverflowMenu(session)}
                    </div>

                    {/* Metrics */}
                    <div className="mt-5 grid grid-cols-2 gap-4">
                        <div>
                            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Issued</p>
                            <p className="mt-0.5 text-[22px] font-semibold leading-none tabular-nums text-slate-900 dark:text-white">
                                {session.total_issued}
                            </p>
                        </div>
                        <div>
                            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Served</p>
                            <p className="mt-0.5 text-[22px] font-semibold leading-none tabular-nums text-slate-900 dark:text-white">
                                {session.total_served}
                            </p>
                        </div>
                    </div>
                </div>

                {/* Footer action */}
                <div className="mt-5 border-t border-slate-100 pt-3 dark:border-slate-800">
                    <Link
                        href={sessionHref}
                        className="group inline-flex w-full items-center justify-between text-[13px] font-medium text-slate-700 transition-colors hover:text-indigo-600 focus-visible:outline-none focus-visible:underline dark:text-slate-300 dark:hover:text-indigo-400"
                    >
                        <span>View session</span>
                        <ArrowRight className="h-3.5 w-3.5 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-indigo-600 dark:group-hover:text-indigo-400" />
                    </Link>
                </div>
            </article>
        );
    };

    const renderHistoryListTable = (items: SessionResponse[]) => (
        <div className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="hidden grid-cols-[minmax(0,2.2fr)_110px_88px_88px_150px] items-center gap-4 border-b border-slate-200 px-4 py-2.5 text-[11px] font-medium uppercase tracking-wider text-slate-500 sm:grid dark:border-slate-800 dark:text-slate-400">
                <span>Session date</span>
                <span>Status</span>
                <span className="text-right">Issued</span>
                <span className="text-right">Served</span>
                <span className="text-right">Actions</span>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {items.map(session => {
                    const hasCustomTitle = Boolean(session.title && session.title !== session.session_date);
                    const weekday = formatWeekday(session.session_date, "short");
                    const sessionHref = `${dashBase}/queues/${queueId}/sessions/${session.id}`;

                    return (
                        <div
                            key={session.id}
                            className="grid grid-cols-1 items-center gap-2.5 px-4 py-3 text-[13px] transition-colors hover:bg-slate-50/70 sm:grid-cols-[minmax(0,2.2fr)_110px_88px_88px_150px] sm:gap-4 dark:hover:bg-slate-800/40"
                        >
                            {/* Date & optional title */}
                            <div className="min-w-0">
                                {editingSessionId === session.id ? (
                                    renderInlineEditor(session)
                                ) : (
                                    <div className="flex min-w-0 items-baseline gap-2">
                                        <span className="shrink-0 font-medium text-slate-900 tabular-nums dark:text-white">
                                            {formatShortSessionDate(session.session_date)}
                                        </span>
                                        {weekday && (
                                            <span className="shrink-0 text-xs text-slate-400 dark:text-slate-500">
                                                {weekday}
                                            </span>
                                        )}
                                        {hasCustomTitle && (
                                            <span className="truncate text-xs text-slate-500 dark:text-slate-400">
                                                · {session.title}
                                            </span>
                                        )}
                                    </div>
                                )}
                            </div>

                            {/* Status */}
                            <div className="flex items-center justify-between sm:justify-start">
                                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                                    <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-slate-400 dark:bg-slate-500" />
                                    <span>Closed</span>
                                </span>

                                <div className="flex items-center gap-3 text-xs text-slate-500 sm:hidden dark:text-slate-400">
                                    <span className="tabular-nums">
                                        <strong className="font-semibold text-slate-900 dark:text-white">{session.total_issued}</strong> issued
                                    </span>
                                    <span className="tabular-nums">
                                        <strong className="font-semibold text-slate-900 dark:text-white">{session.total_served}</strong> served
                                    </span>
                                </div>
                            </div>

                            {/* Issued */}
                            <span className="hidden text-right font-medium tabular-nums text-slate-900 sm:block dark:text-slate-100">
                                {session.total_issued}
                            </span>

                            {/* Served */}
                            <span className="hidden text-right font-medium tabular-nums text-slate-900 sm:block dark:text-slate-100">
                                {session.total_served}
                            </span>

                            {/* Actions */}
                            <div className="flex items-center justify-end gap-1">
                                <Link
                                    href={sessionHref}
                                    className="inline-flex h-8 items-center gap-1 rounded-md px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-indigo-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/30 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-indigo-400"
                                >
                                    <span>View session</span>
                                    <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                                </Link>
                                {renderOverflowMenu(session)}
                            </div>
                        </div>
                    );
                })}
            </div>
        </div>
    );

    const summaryText = (() => {
        if (loading) return "Loading sessions…";
        if (selectedDate) {
            return `${sessions.length} ${sessions.length === 1 ? "session" : "sessions"} on ${formatShortSessionDate(selectedDate)}`;
        }
        if (total === 0) return "0 sessions";
        return `${total} ${total === 1 ? "session" : "sessions"} · ${activeSessions.length} active`;
    })();

    return (
        <div className="mx-auto w-full max-w-[1160px] space-y-8 py-1 sm:py-2">
            {/* ── 1. MINIMAL PAGE HEADER ── */}
            <header className="flex flex-col gap-3">
                {/* Mobile-only back link (desktop/tablet already render TopBar breadcrumb) */}
                <div className="sm:hidden">
                    <Link
                        href={`${dashBase}/queues`}
                        className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                    >
                        <ChevronLeft className="h-3.5 w-3.5" />
                        <span>Queues</span>
                    </Link>
                </div>

                <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                    <div className="min-w-0">
                        <h1 className="truncate text-[28px] sm:text-[30px] font-semibold leading-tight tracking-[-0.025em] text-slate-950 dark:text-white">
                            {queue?.name || "Sessions"}
                        </h1>
                        <p className="mt-1.5 text-[13px] tabular-nums text-slate-500 dark:text-slate-400">
                            {summaryText}
                        </p>
                    </div>

                    {!isGlobalOrOrgAdmin && (
                        <button
                            type="button"
                            onClick={openCreateModal}
                            className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 text-[13px] font-semibold text-white transition-colors hover:bg-indigo-700 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40"
                        >
                            <Plus className="h-4 w-4 stroke-[2.25]" />
                            <span>New session</span>
                        </button>
                    )}
                </div>
            </header>

            {/* ── MAIN BODY ── */}
            {loading ? (
                <div className="space-y-8" aria-busy="true" aria-label="Loading sessions">
                    <div className="h-[208px] w-full animate-pulse rounded-[12px] border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />
                    <div className="space-y-4">
                        <div className="flex items-center justify-between">
                            <div className="h-5 w-36 animate-pulse rounded bg-slate-200/80 dark:bg-slate-800" />
                            <div className="h-9 w-48 animate-pulse rounded-lg bg-slate-200/80 dark:bg-slate-800" />
                        </div>
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                            <div className="h-[180px] animate-pulse rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />
                            <div className="h-[180px] animate-pulse rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />
                            <div className="h-[180px] animate-pulse rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />
                        </div>
                    </div>
                </div>
            ) : loadError ? (
                <div
                    role="alert"
                    className="rounded-lg border border-rose-200 bg-rose-50/70 p-5 dark:border-rose-900/60 dark:bg-rose-950/30"
                >
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">Could not load sessions</p>
                    <p className="mt-1 text-[13px] text-slate-600 dark:text-slate-400">{loadError}</p>
                    <button
                        type="button"
                        onClick={() => {
                            setLoading(true);
                            void loadSessions(1, false, selectedDate).finally(() => setLoading(false));
                        }}
                        className="mt-3 inline-flex h-9 items-center rounded-lg border border-slate-300 bg-white px-3.5 text-[13px] font-medium text-slate-700 transition-colors hover:bg-slate-50 cursor-pointer dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                        Try again
                    </button>
                </div>
            ) : (
                <>
                    {/* ── 2. ACTIVE SESSION COMMAND CENTER ── */}
                    <section aria-labelledby="command-center-heading" className="space-y-3">
                        <h2 id="command-center-heading" className="sr-only">
                            Active sessions
                        </h2>

                        {activeSessions.length === 0 ? (
                            <div className="flex flex-col gap-3 rounded-[12px] border border-dashed border-slate-300 bg-white px-5 py-5 sm:flex-row sm:items-center sm:justify-between dark:border-slate-700 dark:bg-slate-900">
                                <div>
                                    <p className="text-sm font-semibold text-slate-900 dark:text-white">
                                        {selectedDate ? "No active session on this date" : "No active session"}
                                    </p>
                                    <p className="mt-0.5 text-[13px] text-slate-500 dark:text-slate-400">
                                        {selectedDate
                                            ? "Try another date or clear the filter to view live sessions."
                                            : "Start a session to begin issuing tokens and serving customers."}
                                    </p>
                                </div>

                                <div className="flex shrink-0 items-center gap-2">
                                    {selectedDate ? (
                                        <button
                                            type="button"
                                            onClick={() => setSelectedDate("")}
                                            className="inline-flex h-9 items-center rounded-lg border border-slate-200 bg-white px-3.5 text-[13px] font-medium text-slate-700 transition-colors hover:bg-slate-50 cursor-pointer dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                                        >
                                            Clear date filter
                                        </button>
                                    ) : !isGlobalOrOrgAdmin ? (
                                        <button
                                            type="button"
                                            onClick={openCreateModal}
                                            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-[13px] font-semibold text-white transition-colors hover:bg-indigo-700 cursor-pointer"
                                        >
                                            <Plus className="h-3.5 w-3.5" />
                                            <span>Start a session</span>
                                        </button>
                                    ) : null}
                                </div>
                            </div>
                        ) : isMultiActive ? (
                            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                                {activeSessions.map(renderFeaturedActiveSession)}
                            </div>
                        ) : (
                            renderFeaturedActiveSession(activeSessions[0])
                        )}
                    </section>

                    {/* ── 3. SESSION HISTORY ── */}
                    <section aria-labelledby="session-history-heading" className="space-y-5">
                        {/* Section Header + Toolbar (Date Filter & Cards/List Switcher) */}
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                            <div className="flex items-baseline gap-2.5">
                                <h2
                                    id="session-history-heading"
                                    className="text-[17px] font-semibold tracking-tight text-slate-900 dark:text-white"
                                >
                                    Session history
                                </h2>
                                <span className="text-[13px] tabular-nums text-slate-400 dark:text-slate-500">
                                    {historySessions.length}
                                </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-2.5">
                                <DateFilterPopover value={selectedDate} onChange={setSelectedDate} todayStr={todayStr} />

                                <div
                                    role="group"
                                    aria-label="History view mode"
                                    className="inline-flex h-9 items-center rounded-lg border border-slate-200 bg-slate-100/80 p-0.5 dark:border-slate-700 dark:bg-slate-800/80"
                                >
                                    <button
                                        type="button"
                                        aria-pressed={viewMode === "cards"}
                                        onClick={() => setViewMode("cards")}
                                        className={`inline-flex h-full items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors cursor-pointer ${viewMode === "cards"
                                            ? "bg-white text-slate-900 dark:bg-slate-950 dark:text-white"
                                            : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                                            }`}
                                    >
                                        <LayoutGrid className="h-3.5 w-3.5" />
                                        <span>Cards</span>
                                    </button>
                                    <button
                                        type="button"
                                        aria-pressed={viewMode === "list"}
                                        onClick={() => setViewMode("list")}
                                        className={`inline-flex h-full items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors cursor-pointer ${viewMode === "list"
                                            ? "bg-white text-slate-900 dark:bg-slate-950 dark:text-white"
                                            : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                                            }`}
                                    >
                                        <List className="h-3.5 w-3.5" />
                                        <span>List</span>
                                    </button>
                                </div>
                            </div>
                        </div>

                        {selectedDate && (
                            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-indigo-100 bg-indigo-50/50 px-3.5 py-2 text-xs text-slate-600 dark:border-indigo-900/50 dark:bg-indigo-950/30 dark:text-slate-300">
                                <span>
                                    Filtered to <strong className="font-semibold text-slate-900 dark:text-white">{formatShortSessionDate(selectedDate)}</strong> — applies to active sessions and history.
                                </span>
                                <button
                                    type="button"
                                    onClick={() => setSelectedDate("")}
                                    className="font-medium text-indigo-600 hover:underline cursor-pointer dark:text-indigo-400"
                                >
                                    Clear filter
                                </button>
                            </div>
                        )}

                        {historySessions.length === 0 ? (
                            <div className="rounded-lg border border-slate-200 bg-white px-5 py-10 text-center dark:border-slate-800 dark:bg-slate-900">
                                <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                                    {selectedDate ? "No closed sessions on this date" : "No previous sessions yet"}
                                </p>
                                <p className="mt-1 text-[13px] text-slate-500 dark:text-slate-400">
                                    {selectedDate
                                        ? "Try another date or clear the filter to browse older sessions."
                                        : "Completed sessions will appear here grouped by month."}
                                </p>
                            </div>
                        ) : (
                            <div className="space-y-6">
                                {groupedHistory.map(group => {
                                    const isCollapsed = collapsedMonths[group.monthKey] === true;

                                    return (
                                        <div key={group.monthKey} className="space-y-4">
                                            {/* Minimal typography month header + fine horizontal divider */}
                                            <button
                                                type="button"
                                                onClick={() => toggleMonthCollapse(group.monthKey)}
                                                aria-expanded={!isCollapsed}
                                                className="group flex w-full items-center gap-3 py-1 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/30 rounded"
                                            >
                                                <span className="inline-flex shrink-0 items-center gap-1.5 text-[13px] font-semibold text-slate-700 transition-colors group-hover:text-slate-950 dark:text-slate-300 dark:group-hover:text-white">
                                                    <ChevronDown
                                                        className={`h-3.5 w-3.5 text-slate-400 transition-transform duration-150 ${isCollapsed ? "-rotate-90" : ""
                                                            }`}
                                                    />
                                                    <span>{group.monthLabel}</span>
                                                </span>

                                                <span aria-hidden="true" className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />

                                                <span className="shrink-0 text-xs tabular-nums text-slate-500 dark:text-slate-400">
                                                    {group.totalIssued} issued · {group.totalServed} served
                                                </span>
                                            </button>

                                            {!isCollapsed &&
                                                (viewMode === "cards" ? (
                                                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                                                        {group.items.map(renderHistoryCard)}
                                                    </div>
                                                ) : (
                                                    renderHistoryListTable(group.items)
                                                ))}
                                        </div>
                                    );
                                })}
                            </div>
                        )}

                        {hasMore && (
                            <div className="flex justify-center pt-2">
                                <button
                                    type="button"
                                    onClick={handleLoadMore}
                                    disabled={loadingMore}
                                    className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-[13px] font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 disabled:opacity-50 cursor-pointer dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                                >
                                    {loadingMore && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                                    <span>Load older sessions</span>
                                </button>
                            </div>
                        )}
                    </section>
                </>
            )}

            {/* ── Create Session Modal ── */}
            {isCreateModalOpen && (
                <div className="fixed inset-0 z-[100] flex items-end justify-center p-0 sm:items-center sm:p-4">
                    <div
                        className="absolute inset-0 bg-slate-950/40"
                        onClick={() => !creatingSession && setIsCreateModalOpen(false)}
                    />
                    <div
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="create-session-title"
                        className="relative w-full rounded-t-[12px] border-t border-slate-200 bg-white p-6 shadow-xl sm:max-w-md sm:rounded-[12px] sm:border dark:border-slate-700 dark:bg-slate-900"
                    >
                        <div className="mb-5 flex items-start justify-between gap-3">
                            <div>
                                <h3
                                    id="create-session-title"
                                    className="text-base font-semibold text-slate-950 dark:text-white"
                                >
                                    New session
                                </h3>
                                <p className="mt-0.5 text-[13px] text-slate-500 dark:text-slate-400">
                                    Create or open a session for this queue
                                </p>
                            </div>
                            <button
                                type="button"
                                aria-label="Close modal"
                                onClick={() => setIsCreateModalOpen(false)}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 cursor-pointer dark:hover:bg-slate-800 dark:hover:text-slate-200"
                            >
                                <X className="h-4 w-4" />
                            </button>
                        </div>

                        <form onSubmit={handleCreateSession} noValidate className="flex flex-col gap-4">
                            <div>
                                <label
                                    htmlFor="new-session-date"
                                    className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                                >
                                    Date <span className="text-rose-500">*</span>
                                </label>
                                <input
                                    id="new-session-date"
                                    type="date"
                                    value={newSessionDate}
                                    onChange={e => {
                                        setNewSessionDate(e.target.value);
                                        setCreateError(null);
                                    }}
                                    className={`h-10 w-full rounded-lg border bg-white px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 dark:bg-slate-950 dark:text-white ${createError
                                        ? "border-rose-500 focus:border-rose-500 focus:ring-rose-500/20"
                                        : "border-slate-300 focus:border-indigo-500 focus:ring-indigo-500/20 dark:border-slate-700"
                                        }`}
                                />
                            </div>

                            <div>
                                <label
                                    htmlFor="new-session-title"
                                    className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                                >
                                    Title <span className="font-normal text-slate-400">(optional)</span>
                                </label>
                                <input
                                    id="new-session-title"
                                    type="text"
                                    value={newSessionTitle}
                                    placeholder="e.g. Morning shift, Dinner service"
                                    onChange={e => setNewSessionTitle(e.target.value)}
                                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                                />
                            </div>

                            {createError && (
                                <EntitlementLimitNotice
                                    message={createError}
                                    onContactSales={() => setShowContactSales(true)}
                                />
                            )}

                            <div className="flex items-center justify-end gap-2 pt-2">
                                <button
                                    type="button"
                                    onClick={() => setIsCreateModalOpen(false)}
                                    className="inline-flex h-9 items-center rounded-lg border border-slate-200 bg-white px-3.5 text-[13px] font-medium text-slate-700 transition-colors hover:bg-slate-50 cursor-pointer dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={creatingSession}
                                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-[13px] font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
                                >
                                    {creatingSession && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                                    <span>{creatingSession ? "Creating…" : "Create session"}</span>
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {showContactSales && (
                <ContactSalesModal
                    mode="authenticated"
                    onClose={() => setShowContactSales(false)}
                />
            )}

            {/* ── End Session Confirmation Modal ── */}
            <ConfirmModal
                isOpen={!!sessionToEnd}
                title="End queue session?"
                message={`Are you sure you want to end the session "${sessionToEnd?.title || sessionToEnd?.session_date}"? New customers won't be able to join until you reopen it.`}
                confirmLabel="End session"
                confirmVariant="warning"
                onConfirm={() => sessionToEnd && handleToggleSessionActive(sessionToEnd)}
                onCancel={() => setSessionToEnd(null)}
                isLoading={sessionToEnd ? sessionActionLoading[sessionToEnd.id] === "active" : false}
            />
        </div>
    );
}
