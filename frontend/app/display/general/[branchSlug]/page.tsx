"use client";

import { use, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Clock, Users } from "lucide-react";
import { Logo } from "@/components/ui/Logo";

type OverviewQueue = {
    queue_id: string;
    queue_name: string;
    prefix: string;
    queue_type: string;
    service_lines: number;
    is_active: boolean;
    is_paused: boolean;
    serving_tokens: Array<{ token_number: number; assigned_line: number | null; served_at: string | null }>;
    waiting_count: number;
    waiting_preview: number[];
};

export default function GeneralBranchDisplayPage({ params }: { params: Promise<{ branchSlug: string }> }) {
    const { branchSlug } = use(params);
    const [branchName, setBranchName] = useState("Q4Queue Display");
    const [queues, setQueues] = useState<OverviewQueue[]>([]);
    const [totalWaiting, setTotalWaiting] = useState(0);
    const [error, setError] = useState<string | null>(null);
    const [now, setNow] = useState<Date>(new Date());

    useEffect(() => {
        const clock = setInterval(() => setNow(new Date()), 1000);
        return () => clearInterval(clock);
    }, []);

    useEffect(() => {
        let alive = true;
        const load = async () => {
            try {
                const data = await api.getBranchDisplayOverview(branchSlug);
                if (!alive) return;
                setBranchName(data.branch_name);
                setQueues(data.queues || []);
                setTotalWaiting(data.total_waiting || 0);
                setError(null);
            } catch {
                if (!alive) return;
                setError("Unable to reach display feed. Retrying…");
            }
        };
        load();
        const timer = setInterval(load, 3000);
        return () => {
            alive = false;
            clearInterval(timer);
        };
    }, [branchSlug]);

    return (
        <div className="min-h-screen bg-[#f4f8ff] text-slate-900 flex flex-col">
            {/* Header */}
            <header className="px-6 sm:px-10 py-5 bg-white border-b border-blue-100 flex items-center justify-between gap-4 shadow-xs">
                <div className="flex items-center gap-4 min-w-0">
                    <Logo size="md" className="shrink-0" />
                    <div className="h-7 w-px bg-slate-200 hidden sm:block" />
                    <div className="min-w-0">
                        <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 truncate">
                            {branchName}
                        </h1>
                        <p className="text-xs font-medium text-blue-600 uppercase tracking-wider">
                            Live Queue Overview
                        </p>
                    </div>
                </div>
                <div className="flex items-center gap-5 shrink-0">
                    <div className="hidden sm:flex items-center gap-2 px-3.5 py-2 rounded-xl bg-blue-50 border border-blue-100 text-blue-700 font-bold text-sm">
                        <Users className="w-4 h-4" />
                        <span>{totalWaiting} Waiting</span>
                    </div>
                    <div className="flex items-center gap-2 text-slate-600 font-mono text-sm sm:text-base font-semibold">
                        <Clock className="w-4 h-4 text-blue-500" />
                        {now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                    </div>
                </div>
            </header>

            {/* Body */}
            <main className="flex-1 p-6 sm:p-10">
                {error && (
                    <div className="mb-6 px-4 py-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-sm font-medium">
                        {error}
                    </div>
                )}

                {queues.length === 0 ? (
                    <div className="h-[60vh] flex flex-col items-center justify-center text-slate-400">
                        <p className="text-xl font-bold">No active queues right now</p>
                    </div>
                ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
                        {queues.map((q) => {
                            const current = q.serving_tokens[0];
                            return (
                                <div
                                    key={q.queue_id}
                                    className="rounded-3xl bg-white border border-blue-100 shadow-sm p-6 flex flex-col justify-between gap-5"
                                >
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="min-w-0">
                                            <h2 className="text-lg font-extrabold text-slate-900 truncate">
                                                {q.queue_name}
                                            </h2>
                                            <p className="text-xs font-semibold text-slate-500 mt-0.5">
                                                Prefix {q.prefix}
                                            </p>
                                        </div>
                                        <span
                                            className={`px-3 py-1 rounded-full text-xs font-bold shrink-0 ${
                                                !q.is_active
                                                    ? "bg-slate-100 text-slate-500"
                                                    : q.is_paused
                                                    ? "bg-amber-100 text-amber-700"
                                                    : "bg-blue-100 text-blue-700"
                                            }`}
                                        >
                                            {!q.is_active ? "Closed" : q.is_paused ? "On Break" : "Live"}
                                        </span>
                                    </div>

                                    <div className="rounded-2xl bg-gradient-to-br from-blue-50 to-sky-50 border border-blue-100 py-7 px-4 text-center">
                                        <p className="text-xs font-bold uppercase tracking-widest text-blue-600 mb-2">
                                            Now Serving
                                        </p>
                                        <p className="text-6xl font-black tracking-tight text-slate-900 tabular-nums">
                                            {current ? `${q.prefix}${current.token_number}` : "—"}
                                        </p>
                                    </div>

                                    <div className="space-y-2">
                                        <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-slate-500">
                                            <span>Next Waiting</span>
                                            <span className="text-blue-600">{q.waiting_count} total</span>
                                        </div>
                                        {q.waiting_preview.length === 0 ? (
                                            <p className="text-sm text-slate-400">No tokens waiting</p>
                                        ) : (
                                            <div className="flex flex-wrap gap-2">
                                                {q.waiting_preview.map((num) => (
                                                    <span
                                                        key={num}
                                                        className="px-3 py-1 rounded-lg bg-slate-100 text-slate-800 font-mono text-sm font-bold"
                                                    >
                                                        {q.prefix}{num}
                                                    </span>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </main>
        </div>
    );
}
