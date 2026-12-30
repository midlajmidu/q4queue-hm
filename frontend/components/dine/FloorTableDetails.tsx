"use client";

import { useEffect, useId, useRef, type MouseEvent } from "react";
import { Armchair, X } from "lucide-react";
import type { ServingToken } from "@/types/api";
import type { SmartSeatingMatch } from "@/types/dine";
import { getTokenKey, getTokenPax } from "./hooks/use3DTableState";

interface FloorTableDetailsProps {
    name: string;
    zoneName: string;
    onEditZone?: (event: MouseEvent<HTMLButtonElement>) => void;
    summary: string;
    status: string;
    prefix: string;
    parties: ServingToken[];
    suggestedParty?: SmartSeatingMatch;
    joinedTableIds?: number[];
    extraSeats?: number;
    isBooth?: boolean;
    isBenchFull?: boolean;
    serverName?: string;
    onToggleBench?: () => void;
    durationNotice?: string;
    onClose: () => void;
    onPartyPayment?: (party: ServingToken) => void;
    busyPartyIds?: Set<string>;
    clearTableLabel?: string;
    onClearTable?: () => void;
    assignPartyLabel: string;
    onAssignParty?: () => void;
    onJoinTable?: () => void;
}

const actionClass = "min-h-10 rounded-lg border border-slate-300 px-3 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800";

export default function FloorTableDetails({
    name, zoneName, onEditZone, summary, status, prefix, parties, suggestedParty, joinedTableIds = [],
    extraSeats = 0, isBooth, isBenchFull, serverName, onToggleBench, durationNotice, onClose,
    onPartyPayment, busyPartyIds, clearTableLabel = "Clear table", onClearTable, assignPartyLabel, onAssignParty, onJoinTable,
}: FloorTableDetailsProps) {
    const dialogRef = useRef<HTMLDialogElement>(null);
    const headingId = useId();
    const allPartiesPaid = parties.length > 0 && parties.every((party) => party.payment_status === "paid");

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
                        <div className="mt-2 flex flex-wrap items-center gap-x-2 text-sm text-slate-600 dark:text-slate-400">
                            <span className="[overflow-wrap:anywhere]">{zoneName}</span>
                            {onEditZone && (
                                <button type="button" onClick={onEditZone} className="min-h-7 rounded px-1 font-medium text-indigo-700 hover:bg-indigo-50 focus-visible:outline-2 dark:text-indigo-300 dark:hover:bg-slate-800">
                                    Edit zone
                                </button>
                            )}
                        </div>
                    </div>
                    <button type="button" aria-label="Close table details" className="grid size-10 shrink-0 place-items-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800" onClick={onClose}>
                        <X size={18} aria-hidden="true" />
                    </button>
                </header>
                <section aria-label="Seated parties" className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-5">
                    {durationNotice && <p className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">{durationNotice}</p>}
                    {suggestedParty && (
                        <div className="mb-4 rounded-lg bg-slate-100 p-3 text-sm dark:bg-slate-800">
                            <h3 className="font-semibold">Suggested party</h3>
                            <p className="mt-1 [overflow-wrap:anywhere]">{suggestedParty.customerName || "Guest"}</p>
                            <p className="mt-1 text-xs text-slate-600 [overflow-wrap:anywhere] dark:text-slate-300">
                                #{prefix}{suggestedParty.tokenNumber} · {suggestedParty.pax} {suggestedParty.pax === 1 ? "guest" : "guests"}
                            </p>
                        </div>
                    )}
                    {(joinedTableIds.length > 0 || extraSeats > 0 || isBenchFull || serverName || onToggleBench) && (
                        <section aria-label="Seating setup" className="mb-4 space-y-2 rounded-lg bg-slate-100 p-3 text-sm dark:bg-slate-800">
                            <h3 className="font-semibold">Seating setup</h3>
                            {joinedTableIds.length > 0 && <p>Joined with {joinedTableIds.map((id) => `T${id}`).join(", ")}</p>}
                            {extraSeats > 0 && <p>{extraSeats} {isBooth ? (extraSeats === 1 ? "extra guest on booth bench" : "extra guests on booth bench") : (extraSeats === 1 ? "extra chair" : "extra chairs")}</p>}
                            {serverName && <p className="[overflow-wrap:anywhere]">Server: {serverName}</p>}
                            {isBenchFull && <p>Booth bench is closed for sharing.</p>}
                            {onToggleBench && (
                                <button type="button" className={actionClass} onClick={onToggleBench}>
                                    {isBenchFull ? "Reopen bench seats" : "Mark booth bench full"}
                                </button>
                            )}
                        </section>
                    )}
                    <h3 className="text-sm font-semibold">Seated parties</h3>
                    {allPartiesPaid && (
                        <p className="mt-2 text-sm font-medium text-emerald-700 dark:text-emerald-400">All parties paid</p>
                    )}
                    {parties.length === 0 ? (
                        <p className="mt-3 text-sm text-slate-600 dark:text-slate-400">No parties seated.</p>
                    ) : (
                        <ul className="mt-2 divide-y divide-slate-200 dark:divide-slate-800">
                            {parties.map((party) => {
                                const pax = getTokenPax(party);
                                return (
                                    <li key={getTokenKey(party)} className="flex flex-wrap items-center justify-between gap-3 py-3">
                                        <div className="min-w-0 flex-1">
                                            <p className="text-sm font-medium [overflow-wrap:anywhere]">{party.customer_name || "Guest"}</p>
                                            <p className="mt-1 text-xs tabular-nums text-slate-600 [overflow-wrap:anywhere] dark:text-slate-400">
                                                #{prefix}{party.token_number} · {pax} {pax === 1 ? "guest" : "guests"}
                                            </p>
                                            <p className={`mt-1 text-xs font-medium ${party.payment_status === "paid" ? "text-emerald-700 dark:text-emerald-400" : "text-slate-600 dark:text-slate-300"}`}>
                                                {party.payment_status === "paid" ? "Paid" : party.payment_status === "unpaid" ? "Payment outstanding" : "No bill"}
                                            </p>
                                        </div>
                                        {onPartyPayment && (
                                            <button type="button" disabled={!party.id || busyPartyIds?.has(getTokenKey(party))}
                                                aria-label={`${party.payment_status === "paid" ? "Undo paid for" : party.payment_status === "unpaid" ? "Mark paid for" : "Give bill to"} ${party.customer_name || "Guest"}, token ${prefix}${party.token_number}`}
                                                onClick={() => onPartyPayment(party)}
                                                className={`min-h-10 shrink-0 rounded-lg border px-3 text-sm font-medium disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 ${party.payment_status === "paid" ? "border-slate-300 text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800" : party.payment_status === "unpaid" ? "border-rose-700 bg-rose-700 text-white hover:bg-rose-800 dark:border-rose-400 dark:bg-rose-400 dark:text-slate-950 dark:hover:bg-rose-300" : "border-indigo-600 bg-indigo-600 text-white hover:bg-indigo-700"}`}>
                                                {busyPartyIds?.has(getTokenKey(party)) ? "Saving…" : party.payment_status === "paid" ? "Undo paid" : party.payment_status === "unpaid" ? "Mark paid" : "Give bill"}
                                            </button>
                                        )}
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </section>
                {(onAssignParty || onJoinTable || onClearTable) && (
                    <footer className="flex shrink-0 flex-wrap gap-2 border-t border-slate-200 p-5 dark:border-slate-800">
                        {onAssignParty && <button type="button" className={actionClass} onClick={onAssignParty}>{assignPartyLabel}</button>}
                        {onJoinTable && <button type="button" className={actionClass} onClick={onJoinTable}>Join another table</button>}
                        {onClearTable && (
                            <button type="button" className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-emerald-700 bg-emerald-700 px-3 text-sm font-semibold text-white transition-colors hover:bg-emerald-800 active:bg-emerald-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 dark:border-emerald-500 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400 dark:active:bg-emerald-300 dark:focus-visible:outline-emerald-400" onClick={onClearTable}>
                                <Armchair size={15} className="shrink-0" aria-hidden="true" />
                                {clearTableLabel}
                            </button>
                        )}
                    </footer>
                )}
            </div>
        </dialog>
    );
}
