"use client";

import { use, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { Clock, Pause, Users, Volume2, VolumeX } from "lucide-react";
import { Logo } from "@/components/ui/Logo";

type OverviewQueue = {
    queue_id: string;
    queue_name: string;
    prefix: string;
    queue_type: string;
    service_lines: number;
    lane_config?: Array<{ line_number: number; label: string; is_paused?: boolean }> | null;
    is_active: boolean;
    is_paused: boolean;
    serving_tokens: Array<{ token_number: number; assigned_line: number | null; served_at: string | null }>;
    waiting_count: number;
    waiting_preview: number[];
};

export default function CounterBranchDisplayPage({ params }: { params: Promise<{ branchSlug: string }> }) {
    const { branchSlug } = use(params);
    const [branchName, setBranchName] = useState("Q4Queue Counter Display");
    const [queues, setQueues] = useState<OverviewQueue[]>([]);
    const [totalWaiting, setTotalWaiting] = useState(0);
    const [error, setError] = useState<string | null>(null);
    const [now, setNow] = useState<Date>(new Date());
    const [soundOn, setSoundOn] = useState(false);
    const prevTokenByLaneRef = useRef<Map<string, number>>(new Map());
    const hasInitializedRef = useRef(false);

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
                const list = data.queues || [];
                setQueues(list);
                setTotalWaiting(data.total_waiting || 0);
                setError(null);

                // Detect newly called tokens per counter for Web Speech announcement
                const nextMap = new Map<string, number>();
                const announcements: string[] = [];
                for (const q of list) {
                    const totalLines = Math.max(1, q.service_lines || q.lane_config?.length || 1);
                    for (let ln = 1; ln <= totalLines; ln++) {
                        const tok = q.serving_tokens.find((t) => t.assigned_line === ln);
                        if (!tok) continue;
                        const key = `${q.queue_id}:${ln}`;
                        nextMap.set(key, tok.token_number);
                        if (hasInitializedRef.current && prevTokenByLaneRef.current.get(key) !== tok.token_number) {
                            const lLabel = q.lane_config?.find((l) => l.line_number === ln)?.label?.trim() || `Counter ${ln}`;
                            announcements.push(`Token ${q.prefix}${tok.token_number}, please proceed to ${lLabel}`);
                        }
                    }
                }
                prevTokenByLaneRef.current = nextMap;
                hasInitializedRef.current = true;

                if (soundOn && announcements.length > 0 && typeof window !== "undefined" && "speechSynthesis" in window) {
                    for (const msg of announcements) {
                        const utter = new SpeechSynthesisUtterance(msg);
                        utter.rate = 0.92;
                        window.speechSynthesis.speak(utter);
                    }
                }
            } catch {
                if (!alive) return;
                setError("Unable to reach counter display feed. Retrying…");
            }
        };
        load();
        const timer = setInterval(load, 2500);
        return () => {
            alive = false;
            clearInterval(timer);
        };
    }, [branchSlug, soundOn]);

    return (
        <div className="min-h-screen bg-[#f4f8ff] text-slate-900 flex flex-col">
            <header className="px-6 sm:px-10 py-5 bg-white border-b border-blue-100 flex items-center justify-between gap-4 shadow-xs">
                <div className="flex items-center gap-4 min-w-0">
                    <Logo size="md" className="shrink-0" />
                    <div className="h-7 w-px bg-slate-200 hidden sm:block" />
                    <div className="min-w-0">
                        <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 truncate">
                            {branchName}
                        </h1>
                        <p className="text-xs font-medium text-blue-600 uppercase tracking-wider">
                            Overall Counter Display
                        </p>
                    </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                    <button
                        type="button"
                        onClick={() => setSoundOn((prev) => !prev)}
                        className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                            soundOn
                                ? "bg-blue-600 text-white border-blue-600"
                                : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                        }`}
                    >
                        {soundOn ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                        {soundOn ? "Voice On" : "Voice Off"}
                    </button>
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

            <main className="flex-1 p-6 sm:p-10 space-y-8">
                {error && (
                    <div className="px-4 py-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-sm font-medium">
                        {error}
                    </div>
                )}

                {queues.length === 0 ? (
                    <div className="h-[60vh] flex items-center justify-center text-slate-400">
                        <p className="text-xl font-bold">No active counter queues right now</p>
                    </div>
                ) : (
                    queues.map((q) => {
                        const totalLines = Math.max(1, q.service_lines || q.lane_config?.length || 1);
                        return (
                            <section key={q.queue_id} className="space-y-4">
                                <div className="flex flex-wrap items-center justify-between gap-3">
                                    <div>
                                        <h2 className="text-xl font-extrabold text-slate-900">{q.queue_name}</h2>
                                        <p className="text-xs font-semibold text-slate-500">
                                            {totalLines} {totalLines === 1 ? "Counter" : "Counters"} · Centralized Waiting Queue
                                        </p>
                                    </div>
                                    <span className="px-3 py-1 rounded-full bg-blue-100 text-blue-700 text-xs font-bold">
                                        {q.waiting_count} Waiting
                                    </span>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                                    {Array.from({ length: totalLines }, (_, idx) => {
                                        const ln = idx + 1;
                                        const meta = q.lane_config?.find((l) => l.line_number === ln);
                                        const label = meta?.label?.trim() || `Counter ${ln}`;
                                        const isPaused = Boolean(meta?.is_paused || q.is_paused);
                                        const tok = q.is_active ? q.serving_tokens.find((t) => t.assigned_line === ln) : undefined;
                                        return (
                                            <div
                                                key={ln}
                                                className={`rounded-3xl border p-6 text-center transition-colors shadow-sm ${
                                                    isPaused
                                                        ? "bg-amber-50/70 border-amber-200"
                                                        : tok
                                                        ? "bg-white border-blue-300 ring-2 ring-blue-100"
                                                        : "bg-white border-slate-200"
                                                }`}
                                            >
                                                <div className="flex items-center justify-between gap-2 mb-4">
                                                    <span className="text-sm font-extrabold text-slate-700 truncate">{label}</span>
                                                    {isPaused ? (
                                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                                                            <Pause className="w-3 h-3" /> Break
                                                        </span>
                                                    ) : tok ? (
                                                        <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 text-[10px] font-bold">
                                                            Serving
                                                        </span>
                                                    ) : (
                                                        <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 text-[10px] font-bold">
                                                            Open
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="text-5xl font-black tracking-tight text-slate-900 tabular-nums py-2">
                                                    {tok ? `${q.prefix}${tok.token_number}` : "—"}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>

                                <div className="rounded-2xl bg-white border border-blue-100 px-5 py-3.5 flex flex-wrap items-center gap-3">
                                    <span className="text-xs font-extrabold uppercase tracking-wider text-blue-600">
                                        Next Waiting:
                                    </span>
                                    {q.waiting_preview.length === 0 ? (
                                        <span className="text-sm text-slate-400">Queue empty</span>
                                    ) : (
                                        q.waiting_preview.map((num) => (
                                            <span
                                                key={num}
                                                className="px-3 py-1 rounded-lg bg-blue-50 border border-blue-100 text-blue-800 font-mono text-sm font-bold"
                                            >
                                                {q.prefix}{num}
                                            </span>
                                        ))
                                    )}
                                </div>
                            </section>
                        );
                    })
                )}
            </main>
        </div>
    );
}
