"use client";

import React, { use, useState, useEffect, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Clock, Share2, PlusCircle, Star } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { useQueueSocket } from "@/hooks/useQueueSocket";
import {
    getSoundsEnabled,
    setSoundsEnabled,
    checkAndNotifyMilestone,
    freshMilestoneState,
    type MilestoneState,
} from "@/utils/queueNotifications";
import ConnectionBadge from "@/components/ConnectionBadge";
import ConfirmModal from "@/components/ConfirmModal";
import AIQueueOverviewCard from "@/components/AIQueueOverviewCard";
import type { JoinResponse, TokenStatus, TableConfig } from "@/types/api";

interface PageProps {
    params: Promise<{ trackingId: string }>;
}

const STORAGE_KEY = (queueId: string) => `queue_token_${queueId}`;

const COUNTRY_CODES = [
    { code: "+91", country: "India", flag: "🇮🇳" },
    { code: "+1", country: "USA/Canada", flag: "🇺🇸" },
    { code: "+44", country: "UK", flag: "🇬🇧" },
    { code: "+971", country: "UAE", flag: "🇦🇪" },
    { code: "+966", country: "Saudi Arabia", flag: "🇸🇦" },
    { code: "+61", country: "Australia", flag: "🇦🇺" },
    { code: "+49", country: "Germany", flag: "🇩🇪" },
    { code: "+33", country: "France", flag: "🇫🇷" },
    { code: "+81", country: "Japan", flag: "🇯🇵" },
    { code: "+86", country: "China", flag: "🇨🇳" },
    { code: "+65", country: "Singapore", flag: "🇸🇬" },
];

function saveTokenToStorage(queueId: string, tokenId: string) {
    try {
        localStorage.setItem(STORAGE_KEY(queueId), tokenId);
    } catch { /* SSR or storage unavailable */ }
}

function getTokenFromStorage(queueId: string): string | null {
    try {
        return localStorage.getItem(STORAGE_KEY(queueId));
    } catch { return null; }
}

function clearTokenFromStorage(queueId: string) {
    try {
        localStorage.removeItem(STORAGE_KEY(queueId));
    } catch { /* ignore */ }
}

const formatTime12 = (time24?: string | null) => {
    if (!time24) return "";
    const [h, m] = time24.split(":");
    let hours = parseInt(h, 10);
    const ampm = hours >= 12 ? "PM" : "AM";
    hours = hours % 12 || 12;
    return `${hours.toString().padStart(2, "0")}:${m} ${ampm}`;
};

export default function TrackingPage({ params }: PageProps) {
    const { trackingId } = use(params);
    const router = useRouter();
    const [queueId, setQueueId] = useState<string | null>(null);
    const [isLoading, setIsLoading] = useState(true);

    const { state: live, status: wsStatus, refresh } = useQueueSocket(queueId || '');

    const [joinData, setJoinData] = useState<JoinResponse | null>(null);
    const [isJoining, setIsJoining] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [soundEnabled, setSoundEnabled] = useState(false);


    const audioRef = useRef<HTMLAudioElement | null>(null);

    // Tracks which milestone alerts have already fired to prevent repeats
    const triggeredRef = useRef<MilestoneState>(freshMilestoneState());
    // Whether user has interacted (unlocks autoplay)
    const interactedRef = useRef(false);

    // Init Audio + read stored preferences on mount
    useEffect(() => {
        if (typeof window !== "undefined") {
            const enabled = getSoundsEnabled();
            setSoundEnabled(enabled);

            const audio = new Audio("/sounds/warm-marimba.wav");
            audio.preload = "auto";
            audio.volume = 1.0;
            audioRef.current = audio;
        }
    }, []);

    const handleEnableSound = useCallback(() => {
        if (audioRef.current) {
            audioRef.current.play().then(() => {
                if (audioRef.current) {
                    audioRef.current.pause();
                    audioRef.current.currentTime = 0;
                }
            }).catch(() => { /* ignore */ });
        }
        setSoundsEnabled(true);
        setSoundEnabled(true);
        interactedRef.current = true; // unlock autoplay milestone alerts
    }, []);

    const handleToggleSound = useCallback(() => {
        const next = !soundEnabled;
        setSoundsEnabled(next);
        setSoundEnabled(next);
        if (next) interactedRef.current = true;
    }, [soundEnabled]);


    const [tokenStatus, setTokenStatus] = useState<TokenStatus | null>(null);
    const [isPastSession, setIsPastSession] = useState(false);
    const [sessionDate, setSessionDate] = useState<string | null>(null);
    const [isCopied, setIsCopied] = useState(false);
    const [branchType, setBranchType] = useState<"standard" | "dine" | "hospital">("standard");
    const [hospitalMeta, setHospitalMeta] = useState<{
        room_number?: string | null;
        doctor_name?: string | null;
        department_name?: string | null;
        floor_name?: string | null;
    }>({});
    const [enableFeedback, setEnableFeedback] = useState(false);
    const [feedbackSubmitted, setFeedbackSubmitted] = useState(false);
    const [savedRating, setSavedRating] = useState<number | null>(null);
    const [draftRating, setDraftRating] = useState<number>(0);
    const [draftTags, setDraftTags] = useState<string[]>([]);
    const [draftComment, setDraftComment] = useState("");
    const [submittingFeedback, setSubmittingFeedback] = useState(false);
    const [feedbackError, setFeedbackError] = useState<string | null>(null);
    const [tableConfig, setTableConfig] = useState<TableConfig[]>([]);
    const [queueType, setQueueType] = useState<string>("normal");
    const [maxCapacity, setMaxCapacity] = useState<number | null>(null);
    const [zoneDurationMins, setZoneDurationMins] = useState<number | null>(null);
    const [aiOverviewEnabled, setAiOverviewEnabled] = useState(false);

    // ── Fetch Tracking Info on Mount ────────────────────────
    useEffect(() => {
        let mounted = true;
        const fetchTracking = async () => {
            try {
                const info = await api.getTrackingInfo(trackingId);
                if (mounted) {
                    setQueueId(info.queue_id);
                    setIsPastSession(info.is_past_session === true);
                    setSessionDate(info.session_date || null);
                    if (info.branch_type) setBranchType(info.branch_type as "standard" | "dine" | "hospital");
                    setHospitalMeta({
                        room_number: info.room_number,
                        doctor_name: info.doctor_name,
                        department_name: info.department_name,
                        floor_name: info.floor_name,
                    });
                    setEnableFeedback(Boolean(info.enable_feedback_rating));
                    setFeedbackSubmitted(Boolean(info.feedback_submitted));
                    setSavedRating(info.feedback_rating ?? null);
                    if (info.table_config) setTableConfig(info.table_config);
                    if (info.queue_type) setQueueType(info.queue_type);
                    if (info.max_capacity) setMaxCapacity(info.max_capacity);
                    if (info.zone_duration_mins) setZoneDurationMins(info.zone_duration_mins);
                    setAiOverviewEnabled(info.ai_overview_enabled === true);
                    setJoinData({
                        id: info.token_id,
                        token_number: info.token_number,
                        position: info.position,
                        current_serving: 0, // will be updated by websocket
                        queue_prefix: info.token_prefix,
                        session_id: info.session_id || "",
                        tracking_id: info.tracking_id,
                        removed_by: info.removed_by,
                        pax_count: info.pax_count,
                        ai_overview_enabled: info.ai_overview_enabled
                    });
                    setTokenStatus(info.status as TokenStatus);
                    setIsLoading(false);
                }
            } catch (err: unknown) {
                if (mounted) {
                    if (err instanceof Error && 'status' in err && (err as any).status === 404) {
                        setError("This queue session has ended. Your token is no longer valid.");
                    } else {
                        setError("Tracking link is invalid or expired.");
                    }
                    setIsLoading(false);
                }
            }
        };
        fetchTracking();
        return () => { mounted = false; };
    }, [trackingId]);


    // Fetch exact status on live update or when joinData changes
    useEffect(() => {
        let mounted = true;
        const processStatus = () => {
            if (!joinData?.token_number) return;

            let newStatus: TokenStatus | null = null;

            if (live) {
                // Session isolation check: if WebSocket is reporting a different session,
                // do not let its token numbers overwrite this token's status
                const isDiffSession = Boolean(
                    live.session_id && joinData.session_id && live.session_id !== joinData.session_id
                );
                if (isDiffSession) {
                    return;
                }

                // 1. Is it currently serving in this session?
                if (live.all_serving_tokens?.some((t: any) => t.token_number === joinData.token_number && (!t.session_id || !joinData.session_id || t.session_id === joinData.session_id))) {
                    newStatus = "serving";
                }
                // 2. Is it waiting in this session? (Check waiting BEFORE recent_tokens so active tokens are never overridden by past skipped tokens)
                else if (live.waiting_tokens?.some((t: any) => t.token_number === joinData.token_number && (!t.session_id || !joinData.session_id || t.session_id === joinData.session_id))) {
                    newStatus = "waiting";
                }
                // 3. Is it in recent tokens? (this covers done, skipped, deleted)
                else if (live.recent_tokens) {
                    const recent = live.recent_tokens.find(
                        (t: any) => t.token_number === joinData.token_number && (!t.session_id || !joinData.session_id || t.session_id === joinData.session_id)
                    );
                    if (recent) newStatus = recent.status;
                }
            }

            if (newStatus && mounted) {
                setTokenStatus(newStatus);

                // Auto-clear storage if token reaches end state
                if (newStatus === "done" || newStatus === "skipped" || newStatus === "deleted") {

                }

                if (typeof window !== "undefined") {
                    const storageKey = `fc_audio_stage_${queueId}`;
                    const lastStage = sessionStorage.getItem(storageKey);

                    if (newStatus !== lastStage) {
                        sessionStorage.setItem(storageKey, newStatus);
                        if (newStatus === "serving" && lastStage !== "serving" && soundEnabled && audioRef.current) {
                            audioRef.current.currentTime = 0;
                            audioRef.current.play().catch(() => { /* block */ });
                        }
                    }
                }
            }
        };

        processStatus();
        return () => { mounted = false; };
    }, [queueId, joinData?.token_number, joinData?.session_id, live, soundEnabled]);

    const [isCancelling, setIsCancelling] = useState(false);
    const [showCancelConfirm, setShowCancelConfirm] = useState(false);
    const [isSharing, setIsSharing] = useState(false);

    const handleConfirmCancel = useCallback(async () => {
        if (!joinData || isCancelling) return;
        setIsCancelling(true);
        try {
            await api.leaveQueue(trackingId);

            // Keep joinData to show the ticket card in "deleted" state
            setTokenStatus("deleted");
            setError(null);
            setShowCancelConfirm(false);
        } catch (err: unknown) {
            setError(err instanceof ApiError ? err.detail : "Failed to cancel token");
            setShowCancelConfirm(false);
        } finally {
            setIsCancelling(false);
        }
    }, [joinData, queueId, isCancelling, trackingId]);

    const handleCancelRequest = () => setShowCancelConfirm(true);

    const handleTakeNewToken = useCallback(() => {
        if (queueId) {
            clearTokenFromStorage(queueId);
            router.push(`/join/${queueId}?new=true`);
        }
    }, [queueId, router]);

    const handleShare = async () => {
        if (isSharing) return;
        const url = window.location.href;
        const tokenLabel = myNumber ? `${prefix || ''}${myNumber}` : 'ticket';
        const queueTitle = live?.queue_name || 'the queue';
        const shareMessage = `Track my live queue position for Token ${tokenLabel} at ${queueTitle}:\n${url}`;

        // Auto-copy to clipboard as background assurance
        try {
            await navigator.clipboard.writeText(url);
        } catch {
            // Ignore background copy fail
        }

        if (typeof navigator !== 'undefined' && navigator.share) {
            setIsSharing(true);
            try {
                await navigator.share({
                    title: `Queue Ticket ${tokenLabel} - ${queueTitle}`,
                    text: shareMessage,
                    url: url,
                });
                setIsCopied(true);
                setTimeout(() => setIsCopied(false), 2500);
            } catch (err) {
                if ((err as Error).name !== 'AbortError') {
                    console.error("Native share error, copied to clipboard", err);
                    setIsCopied(true);
                    setTimeout(() => setIsCopied(false), 2500);
                }
            } finally {
                setIsSharing(false);
            }
        } else {
            setIsCopied(true);
            setTimeout(() => setIsCopied(false), 2500);
        }
    };

    // Derived: compute live position
    const myNumber = joinData?.token_number ?? null;
    const isDifferentSession = Boolean(
        live?.session_id && joinData?.session_id && live.session_id !== joinData.session_id
    );
    const effectiveBranchType = live?.branch_type || branchType;
    const effectiveTableConfig = (live?.table_config && live.table_config.length > 0) ? live.table_config : tableConfig;
    const isDineMode = effectiveBranchType === "dine" || Boolean(effectiveTableConfig && effectiveTableConfig.length > 0);
    const isZoneMode = live?.queue_type === "zone" || queueType === "zone" || ((live?.max_capacity || maxCapacity || 0) > 0 && (live?.service_lines || 0) === 0);
    const effectiveMaxCapacity = live?.max_capacity || maxCapacity || 15;
    const effectiveZoneDuration = live?.zone_duration_mins ?? zoneDurationMins;

    const rawServingTokens = (!isDifferentSession && live?.all_serving_tokens) ? (live.all_serving_tokens as any[]) : [];
    const activeServingTokens = React.useMemo(() => {
        return rawServingTokens.map(t => {
            const rawLines = [t.assigned_line, ...(t.shared_lines || [])];
            const completed = t.completed_lines || [];
            const activeLines = rawLines.filter((l: any): l is number => l !== null && l !== undefined && !completed.includes(l));
            let label: string | null = null;
            if (activeLines.length > 0) {
                if (isDineMode) {
                    label = activeLines.map((l: number) => effectiveTableConfig?.find(tbl => tbl.id === l)?.name || `Table ${l}`).join(" & ");
                } else if (activeLines.length === 1) {
                    label = `Lane ${activeLines[0]}`;
                } else {
                    label = `Lanes ${activeLines.join(" & ")}`;
                }
            }
            return {
                ...t,
                active_lines: activeLines,
                lanes_label: label,
            };
        });
    }, [rawServingTokens, isDineMode, effectiveTableConfig]);

    const currentPaxInside = React.useMemo(() => {
        return activeServingTokens.reduce((sum, t) => sum + (Number((t as any).pax_count) || 1), 0);
    }, [activeServingTokens]);

    const serving = (!isDifferentSession && live?.current_serving) ? live.current_serving : 0;

    const actualStatus = tokenStatus || "waiting";
    const isMyTurn = actualStatus === "serving";
    const isDone = actualStatus === "done";
    const isSkipped = actualStatus === "skipped";
    const isDeleted = actualStatus === "deleted";

    const isClosedSessionToken = isPastSession || joinData?.removed_by === "session_end";
    const alreadyServed = isDone || isSkipped || isDeleted || (myNumber !== null && serving > 0 && myNumber < serving && actualStatus !== "waiting");
    let peopleAhead = 0;
    if (myNumber !== null && actualStatus === "waiting") {
        let rawAhead = 0;
        if (!isDifferentSession && live?.waiting_tokens && live.waiting_tokens.length > 0) {
            const idx = live.waiting_tokens.findIndex((t) => t.token_number === myNumber);
            if (idx !== -1) {
                rawAhead = idx;
            } else {
                rawAhead = joinData?.position ?? 0;
            }
        } else if (!isDifferentSession && live?.waiting_tokens && live.waiting_tokens.length === 0) {
            rawAhead = 0;
        } else {
            rawAhead = joinData?.position ?? 0;
        }
        peopleAhead = Math.max(0, rawAhead);
    }

    const isNext = peopleAhead === 0 && actualStatus === "waiting" && myNumber !== null;

    // ── Remaining-count milestone: sound via utility ────
    useEffect(() => {
        if (!joinData?.token_number || !live?.current_serving || !joinData?.session_id) return;
        if (!interactedRef.current) return; // needs prior user interaction

        // Session isolation check: Do not fire alerts for old sessions
        if (live?.session_id && live.session_id !== joinData.session_id) return;

        // Sound utility (handles its own enabled check)
        checkAndNotifyMilestone(joinData.token_number, live.current_serving, triggeredRef.current);

    }, [joinData?.token_number, joinData?.session_id, live?.current_serving, live?.session_id, soundEnabled]);

    const queueClosed = live?.is_active === false;
    const queuePaused = live?.is_paused === true;
    const queueName = live?.queue_name || "Queue";
    const prefix = live?.prefix || joinData?.queue_prefix || "";

    const scrollContainerRef = useRef<HTMLDivElement>(null);
    const [isInteracting, setIsInteracting] = useState(false);
    const interactTimeoutRef = useRef<NodeJS.Timeout | null>(null);

    const handleInteraction = useCallback(() => {
        setIsInteracting(true);
        if (interactTimeoutRef.current) clearTimeout(interactTimeoutRef.current);
        interactTimeoutRef.current = setTimeout(() => {
            setIsInteracting(false);
        }, 1500);
    }, []);

    const isDragging = useRef(false);
    const startX = useRef(0);
    const initialScrollLeft = useRef(0);

    const handleMouseDown = (e: React.MouseEvent) => {
        isDragging.current = true;
        if (scrollContainerRef.current) {
            startX.current = e.pageX - scrollContainerRef.current.offsetLeft;
            initialScrollLeft.current = scrollContainerRef.current.scrollLeft;
        }
        handleInteraction();
    };

    const handleMouseMove = (e: React.MouseEvent) => {
        if (!isDragging.current || !scrollContainerRef.current) return;
        e.preventDefault();
        const x = e.pageX - scrollContainerRef.current.offsetLeft;
        const walk = (x - startX.current) * 2;
        scrollContainerRef.current.scrollLeft = initialScrollLeft.current - walk;
        handleInteraction();
    };

    const handleMouseUpOrLeave = () => {
        isDragging.current = false;
    };

    useEffect(() => {
        const el = scrollContainerRef.current;
        if (!el || isInteracting || activeServingTokens.length <= 3) return;

        let animationFrameId: number;
        const speed = 0.5; // pixels per frame
        let currentScroll = el.scrollLeft;

        const scroll = () => {
            currentScroll += speed;
            if (currentScroll >= el.scrollWidth / 2) {
                currentScroll -= (el.scrollWidth / 2);
            }
            if (el) {
                el.scrollLeft = currentScroll;
            }
            animationFrameId = requestAnimationFrame(scroll);
        };
        animationFrameId = requestAnimationFrame(scroll);

        return () => cancelAnimationFrame(animationFrameId);
    }, [isInteracting, activeServingTokens.length]);

    let positionMessage = "";
    if (myNumber !== null) {
        if (isMyTurn) positionMessage = "It’s your turn! Please proceed.";
        else if (isDeleted) positionMessage = joinData?.removed_by === "session_end" ? "Queue session ended." : "Your token was removed.";
        else if (isSkipped) positionMessage = isClosedSessionToken ? "Queue session ended." : "Your token was skipped.";
        else if (alreadyServed) positionMessage = "Your token has been served.";
        else if (isNext) positionMessage = "You are next!";
        else if (peopleAhead === 1) positionMessage = "1 person ahead of you";
        else positionMessage = `${peopleAhead} people ahead of you`;
    }

    // Derive the assigned service lines for this customer (multi-lane queues / tables)
    const myActiveLines = React.useMemo(() => {
        if (!myNumber || !isMyTurn) return [];
        const mine = (rawServingTokens as any[]).find(t => t.token_number === myNumber);
        if (!mine) return [];
        const rawLines = [mine.assigned_line, ...(mine.shared_lines || [])];
        const completed = mine.completed_lines || [];
        return rawLines.filter((l): l is number => l !== null && l !== undefined && !completed.includes(l));
    }, [myNumber, isMyTurn, rawServingTokens]);

    const myAssignedLine = myActiveLines.length > 0 ? myActiveLines[0] : null;

    // Formatted line text: "Lane 1 & 2" or "Lanes 1, 2, 3" or "Table 1 & Table 2"
    const myLanesLabel = React.useMemo(() => {
        if (myActiveLines.length === 0) return null;
        if (isDineMode) {
            const names = myActiveLines.map(line => {
                const tbl = effectiveTableConfig?.find(t => t.id === line);
                return tbl?.name || `Table ${line}`;
            });
            return names.join(" & ");
        }
        if (myActiveLines.length === 1) {
            return `Lane ${myActiveLines[0]}`;
        }
        return `Lanes ${myActiveLines.join(" & ")}`;
    }, [myActiveLines, isDineMode, effectiveTableConfig]);

    // Derive assigned table name in dine mode
    const myAssignedTableName = React.useMemo(() => {
        if (!isDineMode || myLanesLabel === null) return null;
        return myLanesLabel;
    }, [isDineMode, myLanesLabel]);

    const brandColor = live?.org_brand_color || '#2563eb';
    const logoUrl = live?.org_logo_url;
    const fullLogoUrl = logoUrl ? (logoUrl.startsWith('http') ? logoUrl : process.env.NEXT_PUBLIC_API_URL ? `${process.env.NEXT_PUBLIC_API_URL.replace(/\/api\/v1\/?$/, '')}${logoUrl}` : logoUrl) : null;

    return (
        <main className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-50 flex flex-col items-center justify-center p-4">
            <div className="bg-white max-w-md w-full rounded-2xl shadow-xl overflow-hidden">
                {/* Header */}
                <div
                    className="px-4 sm:px-6 py-5 sm:py-6 text-center text-white relative overflow-hidden transition-colors duration-500"
                    style={{
                        backgroundColor: brandColor
                    }}
                >
                    {/* Decorative subtle lighting effect */}
                    <div className="absolute inset-0 opacity-30" style={{ backgroundImage: 'radial-gradient(circle at top right, rgba(255,255,255,0.4), transparent 60%)' }}></div>

                    <div className="relative z-10">
                        <div className="absolute top-0 right-0">
                            <ConnectionBadge status={queueClosed ? "disconnected" : wsStatus} />
                        </div>

                        {/* Sound toggle — small speaker icon top-left */}
                        <button
                            onClick={soundEnabled ? handleToggleSound : handleEnableSound}
                            aria-label={soundEnabled ? "Mute sound alerts" : "Enable sound alerts"}
                            title={soundEnabled ? "Sound ON — tap to mute" : "Sound OFF — tap to enable"}
                            className="absolute top-0 left-0 w-8 h-8 rounded-full flex items-center justify-center transition-all bg-black/10 hover:bg-black/20 backdrop-blur-sm border border-white/20 shadow-sm"
                        >
                            {soundEnabled ? (
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                                    <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
                                    <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                                </svg>
                            ) : (
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.6)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                                    <line x1="23" y1="9" x2="17" y2="15" />
                                    <line x1="17" y1="9" x2="23" y2="15" />
                                </svg>
                            )}
                        </button>

                        <h1 className="text-lg sm:text-xl font-bold tracking-tight mb-0.5 text-white/95 px-10 leading-tight" style={{ textShadow: '0 2px 10px rgba(0,0,0,0.3)' }}>{queueName}</h1>
                        <p className="text-white/70 text-[10px] font-semibold uppercase tracking-[0.2em] mb-3">
                            {queueClosed ? "Currently Closed" : isZoneMode ? `Zone Occupancy • ${currentPaxInside}/${effectiveMaxCapacity} Inside` : isDineMode ? "Table Waitlist / Now Seating" : "Now Serving"}
                        </p>

                        <div className="relative mx-auto w-full mt-2">
                            {activeServingTokens.length === 0 ? (
                                <div className="inline-flex items-center justify-center px-4 py-1.5 bg-white/10 backdrop-blur-md rounded-xl border border-white/20 shadow-sm text-white/50 text-xl font-bold">
                                    —
                                </div>
                            ) : activeServingTokens.length === 1 ? (
                                <div className="inline-flex flex-col items-center justify-center px-4 py-2 bg-white/15 backdrop-blur-md rounded-xl border border-white/25 shadow-sm transition-all" aria-live="polite" aria-atomic="true">
                                    <span className="text-2xl sm:text-3xl font-black tabular-nums tracking-tight text-white leading-none">
                                        {prefix}{activeServingTokens[0].token_number}
                                    </span>
                                    {activeServingTokens[0].lanes_label && (
                                        <span className="text-[10px] font-bold text-white/90 mt-1 uppercase tracking-wider bg-white/20 border border-white/15 px-2 py-0.5 rounded-full whitespace-nowrap">
                                            {activeServingTokens[0].lanes_label}
                                        </span>
                                    )}
                                    {isZoneMode && activeServingTokens[0].pax_count && activeServingTokens[0].pax_count > 1 && (
                                        <span className="text-[10px] font-bold text-white/90 mt-1 uppercase tracking-wider bg-white/20 border border-white/15 px-2 py-0.5 rounded-full whitespace-nowrap">
                                            {activeServingTokens[0].pax_count} players
                                        </span>
                                    )}
                                </div>
                            ) : (
                                <div className="w-full relative py-0.5" aria-live="polite" aria-atomic="true">
                                    <style>{`
                                        .hide-scroll::-webkit-scrollbar { display: none; }
                                    `}</style>
                                    {activeServingTokens.length > 3 && (
                                        <>
                                            <div className="pointer-events-none absolute left-0 inset-y-0 w-4 z-10 rounded-l-xl" style={{ background: 'linear-gradient(to right, rgba(0,0,0,0.2), transparent)' }}></div>
                                            <div className="pointer-events-none absolute right-0 inset-y-0 w-4 z-10 rounded-r-xl" style={{ background: 'linear-gradient(to left, rgba(0,0,0,0.2), transparent)' }}></div>
                                        </>
                                    )}
                                    <div
                                        ref={activeServingTokens.length > 3 ? scrollContainerRef : undefined}
                                        className={`flex items-center gap-2 overflow-x-auto whitespace-nowrap hide-scroll py-1 px-1 ${
                                            activeServingTokens.length <= 3 ? "justify-center" : "justify-start cursor-grab active:cursor-grabbing select-none"
                                        }`}
                                        style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
                                        onTouchStart={handleInteraction}
                                        onTouchMove={handleInteraction}
                                        onWheel={handleInteraction}
                                        onMouseDown={activeServingTokens.length > 3 ? handleMouseDown : undefined}
                                        onMouseMove={activeServingTokens.length > 3 ? handleMouseMove : undefined}
                                        onMouseUp={activeServingTokens.length > 3 ? handleMouseUpOrLeave : undefined}
                                        onMouseLeave={activeServingTokens.length > 3 ? handleMouseUpOrLeave : undefined}
                                    >
                                        {(activeServingTokens.length > 3 ? [...activeServingTokens, ...activeServingTokens] : activeServingTokens).map((t: any, i: number) => (
                                            <div
                                                key={`${t.id || t.token_number}-${i}`}
                                                className="bg-white/15 hover:bg-white/20 backdrop-blur-md rounded-xl px-2.5 py-1.5 flex flex-col items-center shrink-0 border border-white/25 shadow-sm transition-all min-w-[70px]"
                                            >
                                                <span className="text-base sm:text-lg font-black tabular-nums tracking-tight leading-none text-white whitespace-nowrap">
                                                    {prefix}{t.token_number}
                                                </span>
                                                {t.lanes_label && (
                                                    <span className="text-[8.5px] font-bold text-white/90 mt-1 uppercase tracking-wider bg-white/20 border border-white/15 px-1.5 py-0.5 rounded-full whitespace-nowrap leading-none">
                                                        {t.lanes_label}
                                                    </span>
                                                )}
                                                {isZoneMode && t.pax_count && t.pax_count > 1 && (
                                                    <span className="text-[8.5px] font-bold text-white/90 mt-1 uppercase tracking-wider bg-white/20 border border-white/15 px-1.5 py-0.5 rounded-full whitespace-nowrap leading-none">
                                                        {t.pax_count}p
                                                    </span>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>
                </div>

                {/* Body */}
                <div className="p-6 space-y-5">
                    {/* Service Hours Badge */}
                    {live?.open_time && live?.close_time && (
                        <div className="flex justify-center -mt-2 mb-2 relative z-10">
                            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white/90 backdrop-blur-sm shadow-sm border border-slate-200/60 rounded-full text-xs font-semibold text-slate-600 tracking-wide">
                                <Clock className="w-3.5 h-3.5 text-blue-500" />
                                <span>{formatTime12(live.open_time)} - {formatTime12(live.close_time)}</span>
                            </div>
                        </div>
                    )}

                    {live?.is_paused && (
                        <div role="alert" className="bg-amber-50 text-amber-800 text-sm font-bold p-4 rounded-xl border border-amber-200 shadow-sm animate-pulse flex items-center gap-3">
                            <span className="text-xl">⏸️</span>
                            <div>
                                <p className="mb-0.5 uppercase tracking-wide text-xs text-amber-600">Paused</p>
                                <p>The queue is currently on a break. Service will resume shortly.</p>
                            </div>
                        </div>
                    )}

                    {error && (
                        <div role="alert" className="bg-red-50 text-red-700 text-sm font-medium p-3 rounded-lg border border-red-100">
                            {error}
                        </div>
                    )}

                    {joinData && (
                        /* ── Ticket Card ── */
                        <div className="space-y-4">


                            {/* Announcement */}
                            {live?.announcement && (
                                <div className="bg-indigo-50 border border-indigo-100 rounded-xl p-4 shadow-sm animate-in fade-in slide-in-from-bottom-2 duration-500">
                                    <div className="flex items-center gap-2 mb-2 text-indigo-800">
                                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M11 5.882V19.24a1.76 1.76 0 01-3.417.592l-2.147-6.15M18 13a3 3 0 100-6M5.436 13.683A4.001 4.001 0 017 6h1.832c4.1 0 7.625-1.234 9.168-3v14c-1.543-1.766-5.067-3-9.168-3H7a3.988 3.988 0 01-1.564-.317z"></path></svg>
                                        <span className="text-xs font-bold uppercase tracking-widest text-indigo-900">Announcement</span>
                                    </div>
                                    <p className="text-sm text-indigo-900 whitespace-pre-wrap">{live.announcement}</p>
                                </div>
                            )}



                            {isNext && !isMyTurn && (
                                <div className="mx-auto w-full max-w-sm mt-4 mb-8 flex flex-col items-center text-center">
                                    {/* Pill Shaped Badge */}
                                    <div className="relative inline-flex items-center gap-2 px-5 py-2.5 bg-emerald-50 border border-emerald-100/80 rounded-full shadow-[0_4px_20px_rgb(16,185,129,0.15)] mb-4">
                                        <div className="absolute inset-0 bg-emerald-400/20 rounded-full animate-pulse"></div>

                                        <style>{`
                                            @keyframes smooth-slide-arrow {
                                                0%, 100% { transform: translateY(-1.5px); }
                                                50% { transform: translateY(2.5px); }
                                            }
                                            .animate-smooth-slide {
                                                animation: smooth-slide-arrow 1.8s ease-in-out infinite;
                                            }
                                        `}</style>

                                        <div className="relative flex items-center justify-center w-6 h-6 rounded-full bg-emerald-500 text-white shadow-sm shrink-0">
                                            <svg className="w-3.5 h-3.5 animate-smooth-slide" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M19 14l-7 7m0 0l-7-7m7 7V3" />
                                            </svg>
                                        </div>

                                        <span className="relative text-[14px] font-black text-emerald-700 tracking-[0.15em] uppercase">You Are Next</span>
                                    </div>

                                    <p className="text-[13px] font-medium text-slate-500 leading-relaxed px-6">
                                        {isZoneMode
                                            ? "Please proceed to the Arena entrance right now so you are ready to enter!"
                                            : "Please come to the counter area right now so you are ready when called."}
                                    </p>
                                </div>
                            )}
                            {isClosedSessionToken && !isDone && !isDeleted && actualStatus !== "waiting" && actualStatus !== "serving" && (
                                <div className="mx-auto w-full max-w-sm mt-4 mb-6 text-center">
                                    <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-slate-100 mb-3 shadow-sm border border-slate-200">
                                        <Clock className="w-6 h-6 text-slate-500" />
                                    </div>
                                    <h4 className="text-[15px] font-bold text-slate-800 tracking-tight mb-1">Queue Session Closed</h4>
                                    <p className="text-[13px] font-medium text-slate-500 leading-relaxed px-4">
                                        This queue session has closed for the day. Please register for a new session when the queue reopens.
                                    </p>
                                </div>
                            )}

                            {isSkipped && !isClosedSessionToken && !isDone && !isMyTurn && !isDeleted && (
                                <div className="mx-auto w-full max-w-sm mt-4 mb-6 text-center">
                                    <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-amber-50 mb-3 shadow-sm border border-amber-100/50">
                                        <svg className="w-6 h-6 text-amber-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                                        </svg>
                                    </div>
                                    <h4 className="text-[15px] font-bold text-slate-800 tracking-tight mb-1">Turn Skipped</h4>
                                    <p className="text-[13px] font-medium text-slate-500 leading-relaxed px-4">
                                        Your turn was skipped at the counter. Please see our staff if you are present to be recalled.
                                    </p>
                                </div>
                            )}

                            {isDeleted && !isDone && !isMyTurn && (
                                <div className="mx-auto w-full max-w-sm mt-4 mb-6 text-center">
                                    <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-rose-50 mb-3 shadow-sm border border-rose-100/50">
                                        <svg className="w-6 h-6 text-rose-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12"></path>
                                        </svg>
                                    </div>
                                    <h4 className="text-[15px] font-bold text-slate-800 tracking-tight mb-1">Ticket Cancelled</h4>
                                    <p className="text-[13px] font-medium text-slate-500 leading-relaxed px-4">
                                        {error ? error :
                                            joinData?.removed_by === "session_end" ? "This queue session has ended. Your token is no longer valid." :
                                                joinData?.removed_by === "staff" ? "Your token has been removed by the staff." :
                                                    "You have successfully cancelled your token."}
                                    </p>
                                </div>
                            )}

                            {/* AI Queue Overview Card */}
                            {aiOverviewEnabled && actualStatus === "waiting" && !isClosedSessionToken && (
                                <AIQueueOverviewCard
                                    trackingId={trackingId}
                                    peopleAhead={peopleAhead}
                                    isWaiting={actualStatus === "waiting" && !isClosedSessionToken}
                                    brandColor={brandColor}
                                />
                            )}

                            {/* Premium Ticket Card */}
                            <div className={`bg-white border rounded-3xl text-center shadow-[0_8px_30px_rgb(0,0,0,0.06)] relative transition-all duration-300 ${
                                alreadyServed 
                                    ? "border-slate-200/60 bg-slate-50/30" 
                                    : isSkipped
                                    ? "border-amber-100/80 bg-amber-50/10"
                                    : "border-slate-200/80"
                            }`} aria-label="Your ticket information">
                                <div className="p-6 pb-5 relative">
                                    {/* Ticket decorative notch - left */}
                                    <div className="absolute top-1/2 -left-3 w-6 h-6 bg-white rounded-full border-r border-r-slate-200/80 shadow-inner -translate-y-1/2 z-20"></div>
                                    {/* Ticket decorative notch - right */}
                                    <div className="absolute top-1/2 -right-3 w-6 h-6 bg-white rounded-full border-l border-l-slate-200/80 shadow-inner -translate-y-1/2 z-20"></div>

                                    {alreadyServed ? (
                                        <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-emerald-50 border border-emerald-200/70 rounded-full mb-3 shadow-xs">
                                            <svg className="w-3.5 h-3.5 text-emerald-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M5 13l4 4L19 7" />
                                            </svg>
                                            <span className="text-[11px] font-bold text-emerald-700 uppercase tracking-wider">Completed • Served</span>
                                        </div>
                                    ) : isMyTurn ? (
                                        <div className={`inline-flex items-center gap-2 px-3.5 py-1.5 ${isZoneMode ? "bg-indigo-50/90 border-indigo-200/60" : "bg-emerald-50/90 border-emerald-200/60"} border rounded-full mb-3 shadow-xs animate-in fade-in zoom-in-95 duration-200`}>
                                            <span className="relative flex h-2 w-2">
                                                <span className={`animate-ping absolute inline-flex h-full w-full rounded-full ${isZoneMode ? "bg-indigo-400" : "bg-emerald-400"} opacity-75`}></span>
                                                <span className={`relative inline-flex rounded-full h-2 w-2 ${isZoneMode ? "bg-indigo-500" : "bg-emerald-500"}`}></span>
                                            </span>
                                            <span className={`text-[11px] font-extrabold ${isZoneMode ? "text-indigo-700" : "text-emerald-700"} uppercase tracking-wider`}>
                                                {isZoneMode
                                                    ? "You're Inside Zone • Active"
                                                    : isDineMode
                                                    ? (myLanesLabel ? `Your Table is Ready! • ${myLanesLabel}` : "Your Table is Ready!")
                                                    : (myLanesLabel ? `It’s Your Turn • ${myLanesLabel}` : "It’s Your Turn • Ready")}
                                            </span>
                                        </div>
                                    ) : isSkipped ? (
                                        <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-amber-50 border border-amber-200/70 rounded-full mb-3 shadow-xs">
                                            <svg className="w-3.5 h-3.5 text-amber-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                                            </svg>
                                            <span className="text-[11px] font-bold text-amber-700 uppercase tracking-wider">Turn Skipped</span>
                                        </div>
                                    ) : (
                                        <div className="flex items-center justify-center gap-2 mb-3">
                                            <svg className="w-4 h-4 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M15 5v2m0 4v2m0 4v2M5 5a2 2 0 00-2 2v3a2 2 0 110 4v3a2 2 0 002 2h14a2 2 0 002-2v-3a2 2 0 110-4V7a2 2 0 00-2-2H5z" /></svg>
                                            <span className="text-xs font-bold text-slate-400 uppercase tracking-widest">
                                                {isZoneMode ? "Zone Access Ticket" : isDineMode ? "Table Waitlist Ticket" : "Your Ticket"}
                                            </span>
                                            {isDineMode && (joinData?.pax_count || 1) > 0 && (
                                                <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[10.5px] font-extrabold tracking-wide border border-slate-200/60">
                                                    Party of {joinData?.pax_count || 1}
                                                </span>
                                            )}
                                        </div>
                                    )}

                                    <div className={`text-[5rem] sm:text-[5.5rem] leading-none font-black tabular-nums tracking-tighter mb-2 ${isMyTurn ? (isZoneMode ? "text-indigo-600" : "text-emerald-600") : alreadyServed ? "text-slate-300" : isSkipped ? "text-amber-500/80" : ""}`} style={(!isMyTurn && !alreadyServed && !isSkipped) ? { color: brandColor } : {}}>
                                        {prefix}{myNumber}
                                    </div>

                                    <p aria-live="polite" className={`text-xs sm:text-sm font-semibold tracking-wide ${isMyTurn ? (isZoneMode ? "text-indigo-700" : "text-emerald-700") : alreadyServed ? "text-slate-500" : isSkipped ? "text-amber-700" : (!isNext ? "text-slate-500" : "")}`} style={(!isMyTurn && !alreadyServed && !isSkipped && isNext) ? { color: brandColor } : {}}>
                                        {alreadyServed 
                                            ? (isZoneMode ? "Your session in the zone is complete. Thank you!" : isDineMode ? "Thank you for dining with us! Your visit is complete." : "Thank you for visiting! Your consultation is complete.")
                                            : isSkipped
                                            ? (isClosedSessionToken
                                                ? "Your token was skipped because the queue session closed."
                                                : "Your turn was skipped at the counter. Please see staff to be recalled.")
                                            : isMyTurn 
                                            ? (isZoneMode
                                                ? (effectiveZoneDuration
                                                    ? `You are inside the zone! Session duration: ${effectiveZoneDuration} mins.`
                                                    : "You are inside the zone! Your session is active.")
                                                : isDineMode 
                                                ? (myAssignedTableName 
                                                    ? `Your table (${myAssignedTableName}) is ready! Please proceed to your table or the Host Stand.` 
                                                    : "Your table is ready! Please proceed to the Host Stand.") 
                                                : (myLanesLabel ? `Please proceed to ${myLanesLabel} now` : "Please proceed to the counter now")) 
                                            : isDineMode
                                            ? (alreadyServed ? "Hope you enjoyed your meal!" : isMyTurn ? "Your table is ready!" : `Table Waitlist • Party of ${joinData?.pax_count || 1}`)
                                            : isZoneMode
                                            ? (isNext ? "You are next to enter the zone!" : `${positionMessage} • ${currentPaxInside}/${effectiveMaxCapacity} players inside`)
                                            : positionMessage}
                                    </p>
                                </div>

                                {/* Dashed divider line for ticket aesthetic */}
                                <div className="mx-6 border-t-2 border-dashed border-slate-100"></div>

                                <div className="p-4 pt-5">
                                    <div className="flex bg-slate-50/50 rounded-2xl border border-slate-100 divide-x divide-slate-100 overflow-hidden text-sm">
                                        {!isDineMode && (
                                            <div className="flex-1 py-3.5 flex flex-col items-center justify-center">
                                                <p className="text-slate-400 font-semibold text-[10px] uppercase tracking-wider mb-1.5">
                                                    Ahead
                                                </p>
                                                <p className="text-xl sm:text-2xl font-black text-slate-800 tabular-nums leading-none">
                                                    {alreadyServed ? "—" : isMyTurn ? "0" : peopleAhead}
                                                </p>
                                            </div>
                                        )}
                                        {isDineMode && (
                                            <div className="flex-1 py-3.5 flex flex-col items-center justify-center">
                                                <p className="text-slate-400 font-semibold text-[10px] uppercase tracking-wider mb-1.5">
                                                    Party Size
                                                </p>
                                                <p className="text-xl sm:text-2xl font-black text-slate-800 tabular-nums leading-none">
                                                    {joinData?.pax_count ?? 1} Pax
                                                </p>
                                            </div>
                                        )}
                                        <div className="flex-1 py-3.5 flex flex-col items-center justify-center">
                                            <p className="text-slate-400 font-semibold text-[10px] uppercase tracking-wider mb-1.5">Status</p>
                                            <p className={`text-[17px] sm:text-[19px] font-extrabold tracking-tight leading-none ${isMyTurn ? (isZoneMode ? "text-indigo-600" : "text-slate-900") : isSkipped ? "text-amber-500" : alreadyServed ? "text-slate-400" : (!isNext ? "text-slate-800" : "")}`} style={isNext ? { color: brandColor } : {}}>
                                                {isMyTurn ? (isZoneMode ? "Inside" : isDineMode ? "Ready" : "Serving") : isSkipped ? "Skipped" : alreadyServed ? "Served" : isNext ? "Next" : "Waiting"}
                                            </p>
                                        </div>
                                        {(!isMyTurn && !alreadyServed) ? (
                                            <div className="flex-1 py-3.5 flex flex-col items-center justify-center">
                                                <p className="text-slate-400 font-semibold text-[10px] uppercase tracking-wider mb-1.5">
                                                    {isZoneMode ? "Inside" : isDineMode ? "Now Seated" : "Serving"}
                                                </p>
                                                <p className="text-xl sm:text-2xl font-black text-slate-800 tabular-nums leading-none">
                                                    {isZoneMode
                                                        ? `${currentPaxInside}/${effectiveMaxCapacity}`
                                                        : (!isDifferentSession && activeServingTokens.length > 0)
                                                        ? `${prefix}${activeServingTokens[0].token_number}`
                                                        : "—"}
                                                </p>
                                            </div>
                                        ) : (isMyTurn && isZoneMode) ? (
                                            <div className="flex-1 py-3.5 flex flex-col items-center justify-center">
                                                <p className="text-slate-400 font-semibold text-[10px] uppercase tracking-wider mb-1.5">Occupancy</p>
                                                <p className="text-[17px] sm:text-[19px] font-extrabold text-indigo-600 tracking-tight leading-none">
                                                    {currentPaxInside}/{effectiveMaxCapacity}
                                                </p>
                                            </div>
                                        ) : (isMyTurn && (myLanesLabel != null || isDineMode)) ? (
                                            <div className="flex-1 py-3.5 flex flex-col items-center justify-center">
                                                <p className="text-slate-400 font-semibold text-[10px] uppercase tracking-wider mb-1.5">Assigned</p>
                                                <p className="text-[17px] sm:text-[19px] font-extrabold text-emerald-600 tracking-tight leading-none">
                                                    {isDineMode ? (myAssignedTableName || "Host Stand") : myLanesLabel}
                                                </p>
                                            </div>
                                        ) : null}
                                    </div>
                                </div>

                                {branchType === "hospital" && (hospitalMeta.doctor_name || hospitalMeta.room_number || hospitalMeta.department_name || hospitalMeta.floor_name) && (
                                    <div className="px-4 pb-4 text-center">
                                        <div className="inline-flex flex-wrap items-center justify-center gap-x-2 gap-y-1 px-3.5 py-2 rounded-xl bg-indigo-50/80 border border-indigo-100 text-xs font-semibold text-indigo-800">
                                            {hospitalMeta.doctor_name && <span>{hospitalMeta.doctor_name}</span>}
                                            {hospitalMeta.department_name && <span>· {hospitalMeta.department_name}</span>}
                                            {hospitalMeta.floor_name && <span>· {hospitalMeta.floor_name}</span>}
                                            {hospitalMeta.room_number && <span>· Room {hospitalMeta.room_number}</span>}
                                        </div>
                                    </div>
                                )}

                            </div>

                            {branchType === "hospital" && alreadyServed && enableFeedback && (
                                <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-5 mb-4 space-y-3.5">
                                    {feedbackSubmitted ? (
                                        <div className="text-center py-2 space-y-1.5">
                                            <div className="inline-flex items-center gap-1 text-amber-500 justify-center">
                                                {[1, 2, 3, 4, 5].map((n) => (
                                                    <Star
                                                        key={n}
                                                        size={22}
                                                        className={n <= (savedRating || 0) ? "fill-amber-400 text-amber-400" : "text-slate-300"}
                                                    />
                                                ))}
                                            </div>
                                            <p className="text-sm font-bold text-slate-900">Thank you for your feedback!</p>
                                            <p className="text-xs text-slate-500">Your {savedRating}-star rating has been recorded.</p>
                                        </div>
                                    ) : (
                                        <>
                                            <div className="text-center">
                                                <h3 className="text-sm font-extrabold text-slate-900">How was your visit?</h3>
                                                <p className="text-xs text-slate-500 mt-0.5">Optional 1-tap rating helps us improve care.</p>
                                            </div>
                                            <div className="flex items-center justify-center gap-2">
                                                {[1, 2, 3, 4, 5].map((n) => (
                                                    <button
                                                        key={n}
                                                        type="button"
                                                        onClick={() => { setDraftRating(n); setFeedbackError(null); }}
                                                        aria-label={`Rate ${n} stars`}
                                                        className="p-1.5 rounded-full hover:bg-amber-50 transition-transform active:scale-95 cursor-pointer"
                                                    >
                                                        <Star
                                                            size={30}
                                                            className={n <= draftRating ? "fill-amber-400 text-amber-400" : "text-slate-300 hover:text-amber-300"}
                                                        />
                                                    </button>
                                                ))}
                                            </div>
                                            <div className="flex flex-wrap justify-center gap-1.5">
                                                {["Quick", "Friendly", "Clear Guidance", "Long Wait", "Clean Facility"].map((tag) => {
                                                    const active = draftTags.includes(tag);
                                                    return (
                                                        <button
                                                            key={tag}
                                                            type="button"
                                                            onClick={() =>
                                                                setDraftTags((prev) =>
                                                                    prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag].slice(0, 5)
                                                                )
                                                            }
                                                            className={`px-3 py-1 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                                                                active
                                                                    ? "bg-indigo-600 text-white border-indigo-600"
                                                                    : "bg-slate-50 text-slate-600 border-slate-200 hover:border-indigo-300"
                                                            }`}
                                                        >
                                                            {tag}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                            <textarea
                                                rows={2}
                                                maxLength={500}
                                                value={draftComment}
                                                onChange={(e) => setDraftComment(e.target.value)}
                                                placeholder="Optional comment…"
                                                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 focus:bg-white focus:border-indigo-500 focus:outline-none resize-none"
                                            />
                                            {feedbackError && (
                                                <p className="text-xs font-semibold text-rose-600 text-center">{feedbackError}</p>
                                            )}
                                            <button
                                                type="button"
                                                disabled={draftRating < 1 || submittingFeedback}
                                                onClick={async () => {
                                                    setSubmittingFeedback(true);
                                                    setFeedbackError(null);
                                                    try {
                                                        const res = await api.submitTokenFeedback(trackingId, {
                                                            rating: draftRating,
                                                            tags: draftTags,
                                                            comment: draftComment.trim() || undefined,
                                                        });
                                                        setFeedbackSubmitted(true);
                                                        setSavedRating(res.rating);
                                                    } catch (err) {
                                                        setFeedbackError(err instanceof ApiError ? err.detail : "Could not save rating.");
                                                    } finally {
                                                        setSubmittingFeedback(false);
                                                    }
                                                }}
                                                className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-bold cursor-pointer"
                                            >
                                                {submittingFeedback ? "Submitting…" : "Submit Feedback"}
                                            </button>
                                        </>
                                    )}
                                </div>
                            )}

                            <div className="flex justify-center my-4">
                                <div className="inline-flex items-center gap-2 px-3 py-1.5 bg-slate-50/80 border border-slate-200/50 rounded-full shadow-[0_1px_2px_rgb(0,0,0,0.02)]">
                                    {wsStatus === "reconnecting" ? (
                                        <>
                                            <span className="w-3 h-3 border-2 border-amber-300 border-t-amber-600 rounded-full animate-spin" aria-hidden="true" />
                                            <span className="text-[10px] font-bold text-amber-600 uppercase tracking-widest">Reconnecting...</span>
                                        </>
                                    ) : (
                                        <>
                                            <span className="relative flex h-2 w-2">
                                                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                                                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                                            </span>
                                            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Live Updates Active</span>
                                        </>
                                    )}
                                </div>
                            </div>

                            {/* Actions */}
                            {!alreadyServed && !isDeleted && !isSkipped ? (
                                <div className="pt-5 border-t border-slate-200/80 space-y-3">
                                    {/* Share Action Button */}
                                    <button
                                        onClick={handleShare}
                                        disabled={isSharing}
                                        className={`group relative w-full flex items-center justify-center gap-2.5 py-3.5 text-white font-bold uppercase tracking-wider text-[12px] rounded-xl shadow-md active:opacity-80 transition-all duration-200 disabled:opacity-50 ${
                                            isCopied ? "bg-emerald-600 shadow-emerald-600/20" : ""
                                        }`}
                                        style={!isCopied ? { backgroundColor: `color-mix(in srgb, ${brandColor}, black 20%)` } : {}}
                                    >
                                        {isCopied ? (
                                            <>
                                                <svg className="w-4 h-4 animate-in zoom-in-75 duration-200" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M5 13l4 4L19 7" /></svg>
                                                <span>Tracking Link Copied!</span>
                                            </>
                                        ) : (
                                            <>
                                                <Share2 className="w-4 h-4" />
                                                <span>Share Tracking Link</span>
                                            </>
                                        )}
                                    </button>


                                    {/* Leave Queue Action Button */}
                                    {!isMyTurn && (
                                        <button
                                            onClick={handleCancelRequest}
                                            disabled={isCancelling}
                                            className="w-full flex items-center justify-center gap-2 py-2.5 bg-transparent text-rose-400 active:opacity-60 font-bold uppercase tracking-wider text-[11px] rounded-xl transition-all duration-200 disabled:opacity-50"
                                        >
                                            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M6 18L18 6M6 6l12 12"></path></svg>
                                            <span>{isDineMode ? "Leave Waitlist" : "Cancel Ticket"}</span>
                                        </button>
                                    )}
                                </div>
                            ) : (
                                <div className="pt-5 border-t border-slate-200/80 space-y-3">
                                    <button
                                        onClick={handleTakeNewToken}
                                        className="w-full flex items-center justify-center gap-2.5 py-3.5 text-white font-bold uppercase tracking-wider text-[12px] rounded-xl shadow-md active:opacity-80 transition-all duration-200"
                                        style={{ backgroundColor: brandColor }}
                                    >
                                        <PlusCircle className="w-4 h-4" />
                                        <span>{isDineMode ? "Join Table Waitlist Again" : "Take New Token / Join Again"}</span>
                                    </button>
                                </div>
                            )}
                        </div>

                    )}
                </div>
            </div>

            {/* Footer Branding */}
            <div className="mt-10 mb-6 flex items-center justify-center">
                <div className="flex items-center gap-1.5 opacity-60 hover:opacity-100 transition-opacity cursor-default">
                    <span className="text-[11px] font-medium text-slate-500">Powered by</span>
                    <span className="font-bold text-slate-800 text-[11px] tracking-wide">Q4QUEUE</span>
                </div>
            </div>

            <ConfirmModal
                isOpen={showCancelConfirm}
                title={isDineMode ? "Leave Table Waitlist?" : "Leave Queue?"}
                message={isDineMode 
                    ? "Are you sure you want to leave the waitlist? Your table reservation will be cancelled."
                    : "Are you sure you want to leave the queue? Your ticket will be cancelled and you will lose your position."}
                confirmLabel={isDineMode ? "Yes, Leave Waitlist" : "Yes, Leave Queue"}
                confirmVariant="danger"
                onConfirm={handleConfirmCancel}
                onCancel={() => setShowCancelConfirm(false)}
                isLoading={isCancelling}
            />
        </main>
    );
}
