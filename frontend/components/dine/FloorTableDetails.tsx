"use client";

import { useEffect, useId, useRef } from "react";
import { X } from "lucide-react";
import type { ServingToken } from "@/types/api";
import { getTokenKey, getTokenPax } from "./hooks/use3DTableState";

interface FloorTableDetailsProps {
    name: string;
    summary: string;
    status: string;
    prefix: string;
    parties: ServingToken[];
    onClose: () => void;
    onManagePayments?: () => void;
    onClearTable?: () => void;
    onAssignParty?: () => void;
}

const actionClass = "min-h-10 rounded-lg border border-slate-300 px-3 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800";

export default function FloorTableDetails({
    name, summary, status, prefix, parties, onClose, onManagePayments, onClearTable, onAssignParty,
}: FloorTableDetailsProps) {
    const dialogRef = useRef<HTMLDialogElement>(null);
    const headingId = useId();

    useEffect(() => {
        const dialog = dialogRef.current;
        dialog?.showModal();
        return () => dialog?.close();
    }, []);

    return (
        <dialog
            ref={dialogRef}
            aria-labelledby={headingId}
            onCancel={(event) => { event.preventDefault(); onClose(); }}
            className="fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-none w-full max-w-none border-0 bg-white p-0 text-slate-900 shadow-xl backdrop:bg-slate-950/45 sm:max-w-md dark:bg-slate-900 dark:text-slate-100"
        >
            <div className="flex h-full flex-col">
                <header className="flex items-start justify-between gap-4 border-b border-slate-200 p-5 dark:border-slate-800">
                    <div className="min-w-0">
                        <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{status}</p>
                        <h2 id={headingId} className="mt-1 break-words text-xl font-semibold tracking-tight">{name} details</h2>
                        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{summary}</p>
                    </div>
                    <button type="button" aria-label="Close table details" className="grid size-10 shrink-0 place-items-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800" onClick={onClose}>
                        <X size={18} aria-hidden="true" />
                    </button>
                </header>
                <section aria-label="Seated parties" className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-5">
                    <h3 className="text-sm font-semibold">Seated parties</h3>
                    {parties.length === 0 ? (
                        <p className="mt-3 text-sm text-slate-600 dark:text-slate-400">No parties seated.</p>
                    ) : (
                        <ul className="mt-2 divide-y divide-slate-200 dark:divide-slate-800">
                            {parties.map((party) => {
                                const pax = getTokenPax(party);
                                return (
                                    <li key={getTokenKey(party)} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 py-3">
                                        <div className="min-w-0 flex-1">
                                            <p className="text-sm font-medium [overflow-wrap:anywhere]">{party.customer_name || "Guest"}</p>
                                            <p className="mt-1 text-xs tabular-nums text-slate-600 [overflow-wrap:anywhere] dark:text-slate-400">
                                                #{prefix}{party.token_number} · {pax} {pax === 1 ? "guest" : "guests"}
                                            </p>
                                        </div>
                                        <span className="shrink-0 text-xs font-medium text-slate-600 dark:text-slate-300">
                                            {party.payment_status === "paid" ? "Paid" : party.payment_status === "unpaid" ? "Unpaid" : "No bill"}
                                        </span>
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </section>
                {(onAssignParty || onManagePayments || onClearTable) && (
                    <footer className="flex shrink-0 flex-wrap gap-2 border-t border-slate-200 p-5 dark:border-slate-800">
                        {onAssignParty && <button type="button" className={actionClass} onClick={onAssignParty}>Assign party</button>}
                        {onManagePayments && <button type="button" className={actionClass} onClick={onManagePayments}>Manage payments</button>}
                        {onClearTable && <button type="button" className={actionClass} onClick={onClearTable}>{parties.length > 1 ? "Clear party or table" : "Clear table"}</button>}
                    </footer>
                )}
            </div>
        </dialog>
    );
}
