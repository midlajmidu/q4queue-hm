"use client";

import React, { use, useEffect, useState } from "react";
import { QRCodeCanvas } from "qrcode.react";
import { Printer, Tablet, Tv } from "lucide-react";
import { api } from "@/lib/api";
import { PoweredByQ4Queue } from "@/components/ui/PoweredByQ4Queue";
import type { HospitalPublicDirectory } from "@/types/api";

interface PageProps {
    params: Promise<{ branchSlug: string }>;
}

export default function MasterHospitalQrPage({ params }: PageProps) {
    const { branchSlug } = use(params);
    const [directory, setDirectory] = useState<HospitalPublicDirectory | null>(null);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        api.getPublicHospitalDirectory(branchSlug)
            .then(setDirectory)
            .catch((err: any) => setError(err?.detail || err?.message || "Hospital QR directory unavailable."));
    }, [branchSlug]);

    const origin = typeof window !== "undefined" ? window.location.origin : "";
    const joinUrl = `${origin}/join/hospital/${branchSlug}`;

    if (error) {
        return (
            <div className="min-h-screen bg-[#f9fafb] flex items-center justify-center p-6 text-center">
                <div className="bg-white border border-slate-200 rounded-2xl p-8 max-w-md shadow-sm">
                    <h1 className="text-lg font-bold text-[#111827]">QR Poster Unavailable</h1>
                    <p className="text-sm text-[#6b7280] mt-2">{error}</p>
                </div>
            </div>
        );
    }

    return (
        <div className="min-h-screen bg-[#f9fafb] py-8 px-4 print:bg-white print:p-0">
            <div className="max-w-xl mx-auto mb-4 flex items-center justify-between gap-3 print:hidden">
                <div className="text-xs font-semibold text-[#6b7280]">Printable Reception Standee</div>
                <div className="flex items-center gap-2">
                    <a
                        href={`/join/hospital/${branchSlug}?kiosk=1`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-700"
                    >
                        <Tablet size={14} /> Kiosk Mode
                    </a>
                    <a
                        href={`/display/hospital/${branchSlug}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-slate-800 text-white hover:bg-slate-900"
                    >
                        <Tv size={14} /> TV Board
                    </a>
                    <button
                        type="button"
                        onClick={() => window.print()}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700 cursor-pointer"
                    >
                        <Printer size={14} /> Print Poster
                    </button>
                </div>
            </div>

            <div className="max-w-xl mx-auto bg-white rounded-3xl border border-slate-200 shadow-lg overflow-hidden print:shadow-none print:border-slate-300">
                <div className="bg-indigo-600 text-white px-8 py-8 text-center">
                    <div className="text-xs font-bold uppercase tracking-[0.2em] text-indigo-100">Patient Self Check-In</div>
                    <h1 className="text-3xl font-black tracking-tight mt-2">
                        {directory?.branch_name || "Hospital Reception"}
                    </h1>
                    {directory?.address && (
                        <p className="text-sm text-indigo-100 mt-1.5">{directory.address}</p>
                    )}
                </div>

                <div className="p-8 sm:p-10 flex flex-col items-center text-center">
                    <p className="text-lg font-extrabold text-[#111827]">Scan to Get Your OPD Token</p>
                    <p className="text-sm text-[#6b7280] mt-1">
                        Choose your <strong>Department</strong> → <strong>Doctor</strong> → get your live token instantly.
                    </p>

                    <div className="mt-6 p-5 bg-white rounded-3xl border-2 border-indigo-200 shadow-sm">
                        <QRCodeCanvas value={joinUrl} size={240} level="H" includeMargin={false} />
                    </div>

                    <div className="mt-4 text-xs font-mono text-[#6b7280] break-all">{joinUrl}</div>

                    {directory && directory.departments.length > 0 && (
                        <div className="mt-6 w-full pt-5 border-t border-slate-100">
                            <div className="text-[11px] font-bold uppercase tracking-widest text-[#6b7280] mb-2.5">
                                Available Departments
                            </div>
                            <div className="flex flex-wrap justify-center gap-2">
                                {directory.departments.map((d) => (
                                    <span
                                        key={d.id}
                                        className="px-3 py-1 rounded-full text-xs font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200"
                                    >
                                        {d.name}
                                    </span>
                                ))}
                            </div>
                        </div>
                    )}

                    <div className="mt-7">
                        <PoweredByQ4Queue theme="light" size="sm" />
                    </div>
                </div>
            </div>
        </div>
    );
}
