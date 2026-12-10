"use client";

import React, { useEffect, useState } from "react";
import { use } from "react";
import { useQueueSocket } from "@/hooks/useQueueSocket";
import { QRCodeCanvas } from "qrcode.react";
import { Loader2, Lock } from "lucide-react";
import Image from "next/image";
import { getQueueQrConfig } from "@/lib/api";

export default function QrShowcaseDisplayPage({ params }: { params: Promise<{ queueId: string }> }) {
    const rawQueueId = use(params).queueId;
    const queueId = rawQueueId.length >= 36 ? rawQueueId.slice(-36) : rawQueueId;

    const { state: queueData, status } = useQueueSocket(queueId);

    const appUrl = process.env.NEXT_PUBLIC_APP_URL || (typeof window !== "undefined" ? window.location.origin : "");
    const normalizedAppUrl = appUrl.endsWith("/") ? appUrl.slice(0, -1) : appUrl;
    const defaultJoinUrl = `${normalizedAppUrl}/join/${queueId}?new=true`;

    const [joinUrl, setJoinUrl] = useState(defaultJoinUrl);
    const [timeLeft, setTimeLeft] = useState(15);
    const [isSessionActive, setIsSessionActive] = useState<boolean | null>(null);
    const [isTokenLimitReached, setIsTokenLimitReached] = useState(false);
    const [tokensUsed, setTokensUsed] = useState(0);
    const [tokensLimit, setTokensLimit] = useState<number | null>(null);

    useEffect(() => {
        if (!queueId) return;

        setJoinUrl(defaultJoinUrl);

        let isCancelled = false;
        let refreshTimer: ReturnType<typeof setTimeout> | null = null;
        let countdownTimer: ReturnType<typeof setInterval> | null = null;

        const initAndStartTotp = async () => {
            try {
                const res = await getQueueQrConfig(queueId);

                if (isCancelled) return;
                setIsSessionActive(true);

                if (res.token_limit_reached) {
                    setIsTokenLimitReached(true);
                    setTokensUsed(res.tokens_used ?? 0);
                    setTokensLimit(res.tokens_limit ?? null);
                    if (countdownTimer) clearInterval(countdownTimer);
                    refreshTimer = setTimeout(initAndStartTotp, 4000);
                    return;
                }

                setIsTokenLimitReached(false);
                setTokensUsed(res.tokens_used ?? 0);
                setTokensLimit(res.tokens_limit ?? null);

                const { totp, valid_for } = res;

                const apiBaseUrl = process.env.NEXT_PUBLIC_API_URL || process.env.NEXT_PUBLIC_API_BASE_URL || "/api/v1";
                const normalizedApiUrl = apiBaseUrl.endsWith("/") ? apiBaseUrl.slice(0, -1) : apiBaseUrl;

                let fullApiUrl = normalizedApiUrl;
                if (!normalizedApiUrl.startsWith("http")) {
                    fullApiUrl = normalizedAppUrl + normalizedApiUrl;
                }

                setJoinUrl(`${fullApiUrl}/queues/${queueId}/scan?totp=${encodeURIComponent(totp)}&new=true`);
                setTimeLeft(valid_for);
                if (countdownTimer) clearInterval(countdownTimer);
                countdownTimer = setInterval(() => setTimeLeft((value) => Math.max(0, value - 1)), 1000);
                refreshTimer = setTimeout(initAndStartTotp, Math.max(1000, valid_for * 1000));
            } catch (error) {
                console.error("Failed to initialize dynamic QR code:", error);
                if (!isCancelled) {
                    setIsSessionActive(false);
                    refreshTimer = setTimeout(initAndStartTotp, 4000);
                }
            }
        };

        initAndStartTotp();

        return () => {
            isCancelled = true;
            if (refreshTimer) clearTimeout(refreshTimer);
            if (countdownTimer) clearInterval(countdownTimer);
        };
    }, [queueId, defaultJoinUrl, queueData?.is_paused, queueData?.is_active]);




    // ── Loading state ──
    if ((status === "connecting" || status === "disconnected") && !queueData) {
        return (
            <div className="qr-showcase-page qr-showcase-loading">
                <Loader2 className="qr-showcase-spinner" />
                <p className="qr-showcase-loading-text">Connecting to queue...</p>
            </div>
        );
    }

    // ── Error state ──
    if (status === "disconnected" && !queueData) {
        return (
            <div className="qr-showcase-page qr-showcase-loading">
                <div className="qr-showcase-error-icon">
                    <svg width="28" height="28" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                    </svg>
                </div>
                <h2 className="qr-showcase-error-title">Connection Error</h2>
                <p className="qr-showcase-error-desc">Unable to connect to the queue. Please check your network.</p>
            </div>
        );
    }

    if (!queueData || !joinUrl) return null;

    const queueName = queueData.queue_name || "Queue";
    const prefix = queueData.prefix || "";
    const waitingCount = queueData.waiting_count ?? 0;

    return (
        <>
            <style>{`
                .qr-showcase-page {
                    min-height: 100vh;
                    display: flex;
                    flex-direction: column;
                    align-items: center;
                    justify-content: center;
                    background: #ffffff;
                    font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
                    padding: 32px 24px;
                    position: relative;
                    overflow: hidden;
                }

                /* Subtle background pattern */
                .qr-showcase-page::before {
                    content: '';
                    position: absolute;
                    top: 0; left: 0; right: 0; bottom: 0;
                    background:
                        radial-gradient(circle at 15% 85%, rgba(99,102,241,0.04) 0%, transparent 50%),
                        radial-gradient(circle at 85% 15%, rgba(99,102,241,0.03) 0%, transparent 50%);
                    pointer-events: none;
                }

                .qr-showcase-loading {
                    gap: 16px;
                    color: #64748b;
                }

                .qr-showcase-spinner {
                    width: 40px;
                    height: 40px;
                    color: #6366f1;
                    animation: spin 1s linear infinite;
                }

                .qr-showcase-loading-text {
                    font-size: 15px;
                    font-weight: 500;
                    color: #94a3b8;
                }

                .qr-showcase-error-icon {
                    width: 56px;
                    height: 56px;
                    border-radius: 50%;
                    background: #fef2f2;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    color: #ef4444;
                    margin-bottom: 8px;
                }

                .qr-showcase-error-title {
                    font-size: 20px;
                    font-weight: 700;
                    color: #1e293b;
                    margin: 0;
                }

                .qr-showcase-error-desc {
                    font-size: 14px;
                    color: #94a3b8;
                    margin: 8px 0 0;
                    text-align: center;
                    max-width: 320px;
                }

                /* ── Main Content ── */
                .qr-showcase-content {
                    position: relative;
                    z-index: 1;
                    display: flex;
                    flex-direction: column;
                    align-items: center;
                    width: 100%;
                    max-width: 420px;
                }

                /* ── Header: queue name + badge ── */
                .qr-showcase-header {
                    text-align: center;
                    margin-bottom: 36px;
                }

                .qr-showcase-queue-name {
                    font-size: 28px;
                    font-weight: 800;
                    color: #0f172a;
                    margin: 0;
                    letter-spacing: -0.02em;
                    line-height: 1.2;
                }

                .qr-showcase-badges {
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    gap: 10px;
                    margin-top: 14px;
                    flex-wrap: wrap;
                }

                .qr-showcase-badge {
                    display: inline-flex;
                    align-items: center;
                    gap: 6px;
                    padding: 5px 14px;
                    border-radius: 100px;
                    font-size: 12px;
                    font-weight: 600;
                    letter-spacing: 0.03em;
                }

                .qr-showcase-badge-active {
                    background: #ecfdf5;
                    color: #059669;
                }

                .qr-showcase-badge-active::before {
                    content: '';
                    width: 7px;
                    height: 7px;
                    border-radius: 50%;
                    background: #10b981;
                    animation: pulse-dot 2s ease-in-out infinite;
                }

                .qr-showcase-badge-closed {
                    background: #f1f5f9;
                    color: #64748b;
                }

                .qr-showcase-badge-closed::before {
                    content: '';
                    width: 7px;
                    height: 7px;
                    border-radius: 50%;
                    background: #94a3b8;
                }

                .qr-showcase-badge-paused {
                    background: #fffbeb;
                    color: #b45309;
                }

                .qr-showcase-badge-paused::before {
                    content: '';
                    width: 7px;
                    height: 7px;
                    border-radius: 50%;
                    background: #f59e0b;
                }

                .qr-showcase-badge-waiting {
                    background: #f1f5f9;
                    color: #475569;
                }

                .qr-showcase-badge-prefix {
                    background: #eef2ff;
                    color: #4f46e5;
                    font-weight: 700;
                    font-family: 'SF Mono', 'Fira Code', monospace;
                    letter-spacing: 0.08em;
                }

                @keyframes pulse-dot {
                    0%, 100% { opacity: 1; }
                    50% { opacity: 0.4; }
                }

                /* ── QR Card ── */
                .qr-showcase-card {
                    width: 100%;
                    background: #ffffff;
                    border: 1.5px solid #e2e8f0;
                    border-radius: 24px;
                    padding: 40px 32px 32px;
                    display: flex;
                    flex-direction: column;
                    align-items: center;
                    box-shadow:
                        0 1px 3px rgba(0,0,0,0.04),
                        0 8px 32px rgba(0,0,0,0.06);
                }

                .qr-showcase-qr-frame {
                    background: #f8fafc;
                    border: 1.5px solid #e2e8f0;
                    border-radius: 20px;
                    padding: 24px;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    position: relative;
                }

                /* Corner accent dots */
                .qr-showcase-qr-frame::before,
                .qr-showcase-qr-frame::after {
                    content: '';
                    position: absolute;
                    width: 8px;
                    height: 8px;
                    border-radius: 50%;
                    background: #6366f1;
                    opacity: 0.25;
                }
                .qr-showcase-qr-frame::before { top: 10px; left: 10px; }
                .qr-showcase-qr-frame::after { bottom: 10px; right: 10px; }

                .qr-showcase-qr-inner {
                    background: #ffffff;
                    border-radius: 14px;
                    padding: 16px;
                    box-shadow: 0 2px 8px rgba(0,0,0,0.06);
                }

                .qr-showcase-instruction {
                    margin-top: 28px;
                    text-align: center;
                }

                .qr-showcase-instruction-title {
                    font-size: 16px;
                    font-weight: 700;
                    color: #0f172a;
                    margin: 0 0 6px;
                }

                .qr-showcase-instruction-desc {
                    font-size: 13px;
                    color: #94a3b8;
                    margin: 0;
                    line-height: 1.5;
                }

                /* ── Footer ── */
                .qr-showcase-footer {
                    margin-top: 56px;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                }

                .qr-showcase-footer img {
                    height: 22px;
                    width: auto;
                    object-fit: contain;
                }

                /* ── Time ── */
                .qr-showcase-time {
                    position: absolute;
                    top: 20px;
                    right: 24px;
                    font-size: 13px;
                    font-weight: 600;
                    color: #cbd5e1;
                    font-variant-numeric: tabular-nums;
                    z-index: 2;
                }

                /* ── Responsive ── */
                @media (min-width: 640px) {
                    .qr-showcase-queue-name {
                        font-size: 34px;
                    }
                    .qr-showcase-card {
                        padding: 48px 40px 40px;
                    }
                    .qr-showcase-qr-frame {
                        padding: 28px;
                    }
                }

                @media (min-width: 768px) {
                    .qr-showcase-queue-name {
                        font-size: 40px;
                    }
                }

                @keyframes spin {
                    from { transform: rotate(0deg); }
                    to { transform: rotate(360deg); }
                }
            `}</style>

            <div className="qr-showcase-page">

                {/* {ThemeToggle && <div style={{ position: 'absolute', top: 20, left: 24, zIndex: 2 }}><ThemeToggle /></div>} */}

                {(() => {
                    const isPaused = queueData.is_paused === true;
                    const isClosed = queueData.is_active === false || (!isPaused && isSessionActive === false);
                    const isLimitReached = isTokenLimitReached || (queueData as any)?.token_limit_reached === true;
                    const isOpen = !isClosed && !isPaused && !isLimitReached;

                    return (
                        <div className="qr-showcase-content">
                            {/* Header */}
                            <div className="qr-showcase-header">
                                <h1 className="qr-showcase-queue-name">{queueName}</h1>
                                <div className="qr-showcase-badges">
                                    {isClosed ? (
                                        <span className="qr-showcase-badge qr-showcase-badge-closed">Closed</span>
                                    ) : isPaused ? (
                                        <span className="qr-showcase-badge qr-showcase-badge-paused">On Break</span>
                                    ) : isLimitReached ? (
                                        <span className="qr-showcase-badge qr-showcase-badge-closed" style={{ background: '#fef2f2', color: '#dc2626' }}>Capacity Full</span>
                                    ) : (
                                        <span className="qr-showcase-badge qr-showcase-badge-active">Active</span>
                                    )}
                                    {prefix && (
                                        <span className="qr-showcase-badge qr-showcase-badge-prefix">{prefix}</span>
                                    )}
                                    <span className="qr-showcase-badge qr-showcase-badge-waiting">
                                        {waitingCount} waiting
                                    </span>
                                </div>
                            </div>

                            {/* State-aware Card */}
                            {isClosed ? (
                                <div className="qr-showcase-card">
                                    <div style={{
                                        width: 64,
                                        height: 64,
                                        borderRadius: '50%',
                                        background: '#f8fafc',
                                        border: '1.5px solid #e2e8f0',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        color: '#64748b',
                                        marginBottom: 16
                                    }}>
                                        <svg width="32" height="32" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m0 0v2m0-2h2m-2 0H10m11-3.5a9 9 0 11-18 0 9 9 0 0118 0z" />
                                        </svg>
                                    </div>
                                    <h2 style={{ fontSize: 20, fontWeight: 700, color: '#1e293b', margin: '0 0 8px' }}>Queue is Closed</h2>
                                    <p style={{ fontSize: 14, color: '#64748b', textAlign: 'center', maxWidth: 320, margin: 0, lineHeight: 1.5 }}>
                                        There is no active session open for this queue. QR code registration will become available once staff starts a session.
                                    </p>
                                </div>
                            ) : isPaused ? (
                                <div className="qr-showcase-card">
                                    <div style={{
                                        width: 64,
                                        height: 64,
                                        borderRadius: '50%',
                                        background: '#fffbeb',
                                        border: '1.5px solid #fef3c7',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        color: '#d97706',
                                        marginBottom: 16
                                    }}>
                                        <svg width="32" height="32" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 9v6m4-6v6m7-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                                        </svg>
                                    </div>
                                    <h2 style={{ fontSize: 20, fontWeight: 700, color: '#1e293b', margin: '0 0 8px' }}>Queue on Break</h2>
                                    <p style={{ fontSize: 14, color: '#64748b', textAlign: 'center', maxWidth: 320, margin: 0, lineHeight: 1.5 }}>
                                        The queue is temporarily taking a break. Registration will resume shortly.
                                    </p>
                                </div>
                            ) : isLimitReached ? (
                                <div className="qr-showcase-card">
                                    <div className="qr-showcase-qr-frame" style={{ position: "relative", overflow: "hidden" }}>
                                        <div className="qr-showcase-qr-inner" style={{ filter: "blur(12px)", opacity: 0.25, userSelect: "none", pointerEvents: "none" }}>
                                            <QRCodeCanvas
                                                value={joinUrl}
                                                size={220}
                                                level="H"
                                                includeMargin={false}
                                            />
                                        </div>
                                        <div style={{
                                            position: "absolute",
                                            inset: 0,
                                            backdropFilter: "blur(4px)",
                                            background: "rgba(255, 255, 255, 0.85)",
                                            display: "flex",
                                            flexDirection: "column",
                                            alignItems: "center",
                                            justifyContent: "center",
                                            padding: 24,
                                            textAlign: "center",
                                            zIndex: 5
                                        }}>
                                            <div style={{
                                                width: 52,
                                                height: 52,
                                                borderRadius: "50%",
                                                background: "#fef2f2",
                                                border: "1.5px solid #fee2e2",
                                                display: "flex",
                                                alignItems: "center",
                                                justifyContent: "center",
                                                color: "#ef4444",
                                                marginBottom: 12
                                            }}>
                                                <Lock style={{ width: 26, height: 26 }} />
                                            </div>
                                            <span style={{ fontSize: 13, fontWeight: 700, color: "#dc2626", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                                                Check-ins Closed
                                            </span>
                                            {tokensLimit !== null && (
                                                <span style={{ fontSize: 12, fontWeight: 600, color: "#64748b", marginTop: 4 }}>
                                                    Capacity: {tokensUsed} / {tokensLimit}
                                                </span>
                                            )}
                                        </div>
                                    </div>

                                    <div className="qr-showcase-instruction">
                                        <p className="qr-showcase-instruction-title" style={{ color: "#0f172a", fontSize: 18 }}>
                                            Queue Full — Check-ins Temporarily Closed
                                        </p>
                                        <p className="qr-showcase-instruction-desc" style={{ fontSize: 14, color: "#64748b", maxWidth: 320, margin: "8px auto 0" }}>
                                            Please see the front desk staff for assistance.
                                        </p>
                                        <div className="mt-4 flex justify-center">
                                            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold shadow-xs">
                                                <span className="relative flex h-2 w-2">
                                                    <span className="relative inline-flex rounded-full h-2 w-2 bg-rose-500"></span>
                                                </span>
                                                Admissions Suspended
                                            </span>
                                        </div>
                                    </div>
                                </div>
                            ) : (
                                <div className="qr-showcase-card">
                                    <div className="qr-showcase-qr-frame">
                                        <div className="qr-showcase-qr-inner">
                                            <QRCodeCanvas
                                                value={joinUrl}
                                                size={220}
                                                level="H"
                                                includeMargin={false}
                                            />
                                        </div>
                                    </div>

                                    <div className="qr-showcase-instruction">
                                        <p className="qr-showcase-instruction-title">Scan to join the queue</p>
                                        <p className="qr-showcase-instruction-desc">
                                            Open your phone camera and point it at the QR code to get your digital ticket instantly.
                                        </p>
                                        <div className="mt-4 flex justify-center">
                                            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-100 border border-slate-200 text-slate-600 text-xs font-semibold shadow-xs">
                                                <span className="relative flex h-2 w-2">
                                                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-slate-400 opacity-75"></span>
                                                    <span className="relative inline-flex rounded-full h-2 w-2 bg-slate-500"></span>
                                                </span>
                                                QR Refreshes In <span className="font-mono text-[11px] font-bold text-slate-800 bg-slate-200/80 px-1.5 py-0.5 rounded">{timeLeft}s</span>
                                            </span>
                                        </div>
                                    </div>
                                </div>
                            )}

                            {/* Footer */}
                            <div className="qr-showcase-footer">
                                <Image
                                    src="/logo-main-trimmed.png"
                                    alt="Q4Queue"
                                    width={300}
                                    height={60}
                                    priority
                                />
                            </div>
                        </div>
                    );
                })()}
            </div>
        </>
    );
}
