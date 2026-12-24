"use client";

import React, { Suspense, use, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, CheckCircle2, ChevronRight, Clock, Stethoscope, UserRound } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { PoweredByQ4Queue } from "@/components/ui/PoweredByQ4Queue";
import type { HospitalPublicDirectory, HospitalPublicDoctor, JoinResponse } from "@/types/api";

interface PageProps {
    params: Promise<{ branchSlug: string }>;
}

type Step = "dept" | "doctor" | "details" | "issued";

function HospitalJoinContent({ branchSlug }: { branchSlug: string }) {
    const searchParams = useSearchParams();
    const isKiosk = searchParams.get("kiosk") === "1";

    const [directory, setDirectory] = useState<HospitalPublicDirectory | null>(null);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);

    const [step, setStep] = useState<Step>("dept");
    const [selectedDeptId, setSelectedDeptId] = useState<string | null>(null);
    const [selectedDoctor, setSelectedDoctor] = useState<HospitalPublicDoctor | null>(null);

    const [name, setName] = useState("");
    const [phone, setPhone] = useState("");
    const [mrNumber, setMrNumber] = useState("");
    const [submitting, setSubmitting] = useState(false);
    const [submitError, setSubmitError] = useState<string | null>(null);
    const [issued, setIssued] = useState<JoinResponse | null>(null);
    const [countdown, setCountdown] = useState(10);

    const loadDirectory = useCallback(async () => {
        try {
            const data = await api.getPublicHospitalDirectory(branchSlug);
            setDirectory(data);
            setLoadError(null);
            // If only 1 department or no configured departments, skip straight to doctor list
            if (data.departments.length === 0) {
                setSelectedDeptId("__all__");
                setStep((prev) => (prev === "dept" ? "doctor" : prev));
            }
        } catch (err) {
            setLoadError(err instanceof ApiError ? err.detail : "Hospital check-in is currently unavailable.");
        } finally {
            setLoading(false);
        }
    }, [branchSlug]);

    useEffect(() => {
        loadDirectory();
    }, [loadDirectory]);

    const resetForNextPatient = useCallback(() => {
        setStep(directory && directory.departments.length > 0 ? "dept" : "doctor");
        setSelectedDeptId(directory && directory.departments.length > 0 ? null : "__all__");
        setSelectedDoctor(null);
        setName("");
        setPhone("");
        setMrNumber("");
        setSubmitError(null);
        setIssued(null);
        setCountdown(10);
        loadDirectory();
    }, [directory, loadDirectory]);

    // Kiosk auto-reset after 10 seconds so the next patient never sees the previous patient's token
    useEffect(() => {
        if (!isKiosk || step !== "issued") return;
        setCountdown(10);
        const timer = setInterval(() => {
            setCountdown((prev) => {
                if (prev <= 1) {
                    resetForNextPatient();
                    return 0;
                }
                return prev - 1;
            });
        }, 1000);
        return () => clearInterval(timer);
    }, [isKiosk, step, resetForNextPatient]);

    const deptCounts = useMemo(() => {
        const map = new Map<string, number>();
        for (const doc of directory?.doctors || []) {
            const key = doc.department_id || "__general__";
            map.set(key, (map.get(key) || 0) + 1);
        }
        return map;
    }, [directory]);

    const filteredDoctors = useMemo(() => {
        if (!directory) return [];
        if (!selectedDeptId || selectedDeptId === "__all__") return directory.doctors;
        if (selectedDeptId === "__general__") return directory.doctors.filter((d) => !d.department_id);
        return directory.doctors.filter((d) => d.department_id === selectedDeptId);
    }, [directory, selectedDeptId]);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!selectedDoctor) return;
        const cleanName = name.trim();
        const digits = phone.replace(/\D/g, "");
        if (cleanName.length < 2) {
            setSubmitError("Please enter the patient's full name.");
            return;
        }
        if (digits.length < 10) {
            setSubmitError("Please enter a valid 10-digit mobile number.");
            return;
        }
        setSubmitting(true);
        setSubmitError(null);
        try {
            const normalizedPhone = digits.length === 10 ? `+91${digits}` : `+${digits}`;
            const res = await api.joinHospitalLobby(
                branchSlug,
                selectedDoctor.id,
                {
                    name: cleanName,
                    phone: normalizedPhone,
                    pax_count: 1,
                    mr_number: mrNumber.trim() || undefined,
                    send_whatsapp: true,
                },
                isKiosk
            );
            setIssued(res);
            setStep("issued");
            // In kiosk mode, replace URL history entry to avoid exposing prior token via back button
            if (isKiosk && typeof window !== "undefined") {
                window.history.replaceState(null, "", `/join/hospital/${branchSlug}?kiosk=1`);
            }
        } catch (err) {
            setSubmitError(err instanceof ApiError ? err.detail : "Could not generate token. Please check with reception.");
        } finally {
            setSubmitting(false);
        }
    };

    if (loading) {
        return (
            <div className="min-h-screen bg-[#f9fafb] flex items-center justify-center p-6 text-sm font-semibold text-[#6b7280]">
                Loading hospital check-in…
            </div>
        );
    }

    if (loadError || !directory) {
        return (
            <div className="min-h-screen bg-[#f9fafb] flex items-center justify-center p-6 text-center">
                <div className="bg-white border border-slate-200 rounded-2xl p-8 max-w-md shadow-sm">
                    <h1 className="text-lg font-bold text-[#111827]">Check-In Unavailable</h1>
                    <p className="text-sm text-[#6b7280] mt-2">{loadError || "Branch not found."}</p>
                </div>
            </div>
        );
    }

    return (
        <div className="min-h-screen bg-[#f9fafb] text-[#111827] flex flex-col">
            <header className="bg-white border-b border-slate-200 px-5 py-4 shadow-xs">
                <div className="max-w-2xl mx-auto flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                        <div className="w-1 h-9 rounded-full bg-indigo-600 shrink-0" />
                        <div className="min-w-0">
                            <div className="text-[10px] font-bold uppercase tracking-widest text-indigo-600">
                                {isKiosk ? "Self-Check-In Kiosk" : "OPD Patient Check-In"}
                            </div>
                            <h1 className="text-xl sm:text-2xl font-black truncate text-[#111827]">{directory.branch_name}</h1>
                        </div>
                    </div>
                    {step !== "dept" && step !== "issued" && (
                        <button
                            type="button"
                            onClick={() => {
                                if (step === "details") setStep("doctor");
                                else if (step === "doctor" && directory.departments.length > 0) setStep("dept");
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 border border-slate-200 text-xs font-semibold cursor-pointer shrink-0 transition-colors"
                        >
                            <ArrowLeft size={14} /> Back
                        </button>
                    )}
                </div>
            </header>

            <main className="flex-1 w-full max-w-2xl mx-auto p-4 sm:p-6">
                {/* Step Progress Pills */}
                <div className="flex items-center gap-2 mb-5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    <span className={step === "dept" ? "text-indigo-600" : ""}>1. Dept</span>
                    <ChevronRight size={12} />
                    <span className={step === "doctor" ? "text-indigo-600" : ""}>2. Doctor</span>
                    <ChevronRight size={12} />
                    <span className={step === "details" ? "text-indigo-600" : ""}>3. Details</span>
                    <ChevronRight size={12} />
                    <span className={step === "issued" ? "text-emerald-600" : ""}>4. Token</span>
                </div>

                {/* ── Step 1: Select Department ── */}
                {step === "dept" && (
                    <div className="space-y-3">
                        <h2 className="text-lg font-extrabold text-[#111827]">Choose Department</h2>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            {directory.departments.map((d) => {
                                const count = deptCounts.get(d.id) || 0;
                                return (
                                    <button
                                        key={d.id}
                                        type="button"
                                        onClick={() => {
                                            setSelectedDeptId(d.id);
                                            setStep("doctor");
                                        }}
                                        className="bg-white border border-slate-200 hover:border-indigo-500 rounded-2xl p-5 text-left shadow-xs transition-all flex items-center justify-between gap-3 cursor-pointer"
                                    >
                                        <div className="flex items-center gap-3 min-w-0">
                                            <div className="w-11 h-11 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                                                <Stethoscope size={20} />
                                            </div>
                                            <div className="min-w-0">
                                                <div className="text-base font-bold truncate">{d.name}</div>
                                                <div className="text-xs text-[#6b7280]">{count} {count === 1 ? "Doctor" : "Doctors"}</div>
                                            </div>
                                        </div>
                                        <ChevronRight size={18} className="text-slate-400 shrink-0" />
                                    </button>
                                );
                            })}
                            {(deptCounts.get("__general__") || 0) > 0 && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setSelectedDeptId("__general__");
                                        setStep("doctor");
                                    }}
                                    className="bg-white border border-slate-200 hover:border-indigo-500 rounded-2xl p-5 text-left shadow-xs transition-all flex items-center justify-between gap-3 cursor-pointer"
                                >
                                    <div className="flex items-center gap-3">
                                        <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">
                                            <UserRound size={20} />
                                        </div>
                                        <div>
                                            <div className="text-base font-bold">General OPD</div>
                                            <div className="text-xs text-[#6b7280]">{deptCounts.get("__general__")} Doctors</div>
                                        </div>
                                    </div>
                                    <ChevronRight size={18} className="text-slate-400" />
                                </button>
                            )}
                        </div>
                    </div>
                )}

                {/* ── Step 2: Select Doctor ── */}
                {step === "doctor" && (
                    <div className="space-y-3">
                        <h2 className="text-lg font-extrabold text-[#111827]">Choose Doctor</h2>
                        {filteredDoctors.length === 0 ? (
                            <div className="bg-white border border-dashed border-slate-300 rounded-2xl p-8 text-center text-sm text-[#6b7280]">
                                No doctors available in this department right now.
                            </div>
                        ) : (
                            <div className="space-y-3">
                                {filteredDoctors.map((doc) => {
                                    const unavailable = !doc.is_session_open || doc.is_paused || doc.cap_reached;
                                    return (
                                        <button
                                            key={doc.id}
                                            type="button"
                                            disabled={unavailable}
                                            onClick={() => {
                                                setSelectedDoctor(doc);
                                                setSubmitError(null);
                                                setStep("details");
                                            }}
                                            className={`w-full bg-white border rounded-2xl p-4 sm:p-5 text-left shadow-xs flex items-center gap-4 transition-all ${
                                                unavailable
                                                    ? "border-slate-200 opacity-65 cursor-not-allowed"
                                                    : "border-slate-200 hover:border-indigo-500 cursor-pointer"
                                            }`}
                                        >
                                            <div className="w-14 h-14 rounded-full overflow-hidden bg-indigo-50 border border-indigo-200 flex items-center justify-center shrink-0">
                                                {doc.doctor_photo_url ? (
                                                    <img src={doc.doctor_photo_url} alt={doc.doctor_name} className="w-full h-full object-cover" />
                                                ) : (
                                                    <span className="text-sm font-black text-indigo-600">
                                                        {doc.doctor_name.replace(/^dr\.?\s*/i, "").slice(0, 2).toUpperCase()}
                                                    </span>
                                                )}
                                            </div>
                                            <div className="flex-1 min-w-0">
                                                <div className="text-base font-extrabold truncate">{doc.doctor_name}</div>
                                                <div className="text-xs text-[#6b7280] mt-0.5 truncate">
                                                    {[doc.department_name, doc.floor_name, doc.room_number ? `Room ${doc.room_number}` : null]
                                                        .filter(Boolean)
                                                        .join(" · ")}
                                                </div>
                                                <div className="flex flex-wrap items-center gap-2 mt-2">
                                                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700">
                                                        <Clock size={11} /> {doc.waiting_count} waiting
                                                    </span>
                                                    {doc.cap_reached && (
                                                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-rose-100 text-rose-700">
                                                            OPD Full
                                                        </span>
                                                    )}
                                                    {!doc.is_session_open && (
                                                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                                                            Session Closed
                                                        </span>
                                                    )}
                                                    {doc.is_paused && doc.is_session_open && (
                                                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                                                            Paused
                                                        </span>
                                                    )}
                                                </div>
                                            </div>
                                            {!unavailable && <ChevronRight size={18} className="text-indigo-600 shrink-0" />}
                                        </button>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                )}

                {/* ── Step 3: Patient Details ── */}
                {step === "details" && selectedDoctor && (
                    <form onSubmit={handleSubmit} className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs space-y-4">
                        <div className="pb-3 border-b border-slate-100">
                            <div className="text-xs font-bold uppercase tracking-wider text-indigo-600">Selected Doctor</div>
                            <div className="text-lg font-extrabold mt-0.5 text-[#111827]">{selectedDoctor.doctor_name}</div>
                            <div className="text-xs text-[#6b7280]">
                                {[selectedDoctor.department_name, selectedDoctor.floor_name, selectedDoctor.room_number ? `Room ${selectedDoctor.room_number}` : null]
                                    .filter(Boolean)
                                    .join(" · ")}
                            </div>
                        </div>

                        {submitError && (
                            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700">
                                {submitError}
                            </div>
                        )}

                        <div>
                            <label className="block text-xs font-bold uppercase tracking-wider text-[#6b7280] mb-1.5">
                                Patient Name <span className="text-rose-500">*</span>
                            </label>
                            <input
                                type="text"
                                required
                                autoComplete={isKiosk ? "off" : "name"}
                                value={name}
                                onChange={(e) => setName(e.target.value)}
                                placeholder="Enter full name"
                                className="w-full h-12 px-4 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-indigo-500 focus:outline-none text-base font-medium"
                            />
                        </div>

                        <div>
                            <label className="block text-xs font-bold uppercase tracking-wider text-[#6b7280] mb-1.5">
                                Mobile Number <span className="text-rose-500">*</span>
                            </label>
                            <input
                                type="tel"
                                required
                                autoComplete={isKiosk ? "off" : "tel"}
                                value={phone}
                                onChange={(e) => setPhone(e.target.value.replace(/\D/g, "").slice(0, 12))}
                                placeholder="10-digit mobile number"
                                className="w-full h-12 px-4 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-indigo-500 focus:outline-none text-base font-medium"
                            />
                        </div>

                        <div>
                            <label className="block text-xs font-bold uppercase tracking-wider text-[#6b7280] mb-1.5">
                                MR Number <span className="text-slate-400 font-normal">(Optional)</span>
                            </label>
                            <input
                                type="text"
                                autoComplete="off"
                                value={mrNumber}
                                onChange={(e) => setMrNumber(e.target.value)}
                                maxLength={64}
                                placeholder="If returning patient"
                                className="w-full h-12 px-4 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-indigo-500 focus:outline-none text-base font-mono font-medium"
                            />
                        </div>

                        <button
                            type="submit"
                            disabled={submitting}
                            className="w-full h-12 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-base shadow-sm disabled:opacity-50 cursor-pointer transition-colors"
                        >
                            {submitting ? "Generating Token…" : "Get My Token"}
                        </button>
                    </form>
                )}

                {/* ── Step 4: Token Issued ── */}
                {step === "issued" && issued && selectedDoctor && (
                    <div className="bg-white border border-slate-200 rounded-3xl p-8 text-center shadow-sm space-y-5">
                        <div className="w-14 h-14 mx-auto rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center">
                            <CheckCircle2 size={32} />
                        </div>
                        <div>
                            <div className="text-xs font-bold uppercase tracking-widest text-[#6b7280]">Your Token Number</div>
                            <div className="text-6xl font-black text-indigo-600 tabular-nums mt-1">
                                {issued.queue_prefix}{issued.token_number}
                            </div>
                        </div>

                        <div className="bg-indigo-50 rounded-2xl p-4 text-sm space-y-1">
                            <div className="font-extrabold text-[#111827]">{selectedDoctor.doctor_name}</div>
                            <div className="text-[#6b7280]">
                                {[selectedDoctor.department_name, selectedDoctor.floor_name, selectedDoctor.room_number ? `Room ${selectedDoctor.room_number}` : null]
                                    .filter(Boolean)
                                    .join(" · ")}
                            </div>
                            <div className="text-xs font-semibold text-indigo-600 pt-1">
                                Position in queue: #{issued.position + 1}
                            </div>
                        </div>

                        <div className="flex flex-col gap-2.5">
                            {!isKiosk && issued.tracking_id && (
                                <a
                                    href={`/track/${issued.tracking_id}`}
                                    className="w-full py-3 rounded-xl bg-indigo-600 text-white font-bold text-sm hover:bg-indigo-700"
                                >
                                    Track Live Status
                                </a>
                            )}
                            <button
                                type="button"
                                onClick={resetForNextPatient}
                                className="w-full py-3 rounded-xl bg-slate-900 text-white font-bold text-sm hover:bg-slate-800 cursor-pointer"
                            >
                                {isKiosk ? `Done / Next Patient (${countdown}s)` : "Book Another Token"}
                            </button>
                        </div>
                    </div>
                )}
            </main>

            <footer className="py-4 flex items-center justify-center border-t border-slate-200/70 bg-white">
                <PoweredByQ4Queue theme="light" size="sm" />
            </footer>
        </div>
    );
}

export default function HospitalJoinPage({ params }: PageProps) {
    const { branchSlug } = use(params);
    return (
        <Suspense
            fallback={
                <div className="min-h-screen bg-[#f9fafb] flex items-center justify-center text-sm font-semibold text-[#6b7280]">
                    Loading check-in…
                </div>
            }
        >
            <HospitalJoinContent branchSlug={branchSlug} />
        </Suspense>
    );
}
