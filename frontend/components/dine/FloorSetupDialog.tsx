"use client";

import { useEffect, useId, useRef, useState } from "react";
import { X } from "lucide-react";

interface FloorSetupDialogProps {
    zones: { id: string; name: string; tableCount: number; canRemove: boolean }[];
    saving: boolean;
    onAddZone: (name: string) => Promise<void>;
    onRemoveZone: (id: string) => Promise<void>;
    onClose: () => void;
}

const inputStyle = "h-10 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900";

export default function FloorSetupDialog({ zones, saving, onAddZone, onRemoveZone, onClose }: FloorSetupDialogProps) {
    const dialogRef = useRef<HTMLDialogElement>(null);
    const titleId = useId();
    const inputId = useId();
    const [name, setName] = useState("");

    useEffect(() => {
        dialogRef.current?.showModal();
    }, []);

    return (
        <dialog
            ref={dialogRef}
            aria-labelledby={titleId}
            onClose={onClose}
            onCancel={(event) => { if (saving) event.preventDefault(); }}
            className="m-auto max-h-[calc(100dvh_-_2rem)] w-[calc(100%_-_2rem)] max-w-md rounded-xl border border-slate-200 bg-white p-5 text-slate-900 shadow-xl backdrop:bg-slate-950/50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        >
            <header className="flex items-center justify-between gap-2">
                <h2 id={titleId} className="text-lg font-semibold">Floor setup</h2>
                <button type="button" aria-label="Close floor setup" disabled={saving} onClick={() => dialogRef.current?.close()} className="grid size-10 place-items-center rounded-lg hover:bg-slate-100 disabled:opacity-50 dark:hover:bg-slate-800">
                    <X size={18} aria-hidden="true" />
                </button>
            </header>
            <h3 className="mt-3 text-sm font-medium">Dining zones</h3>
            <ul className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">
                {zones.map(zone => (
                    <li key={zone.id} className="flex items-center justify-between gap-2 py-2">
                        <div className="min-w-0">
                            <p className="break-words text-sm font-medium">{zone.name}</p>
                            <p className="text-xs text-slate-500 dark:text-slate-400">{zone.tableCount} {zone.tableCount === 1 ? "table" : "tables"}</p>
                        </div>
                        {zone.canRemove && (
                            <button type="button" aria-label={`Remove empty zone ${zone.name}`} disabled={saving} className="rounded-md px-2 py-2 text-sm text-rose-700 hover:bg-rose-50 disabled:opacity-50 dark:text-rose-300 dark:hover:bg-rose-950" onClick={() => {
                                if (window.confirm(`Remove empty zone "${zone.name}"?`)) void onRemoveZone(zone.id);
                            }}>
                                Remove
                            </button>
                        )}
                    </li>
                ))}
            </ul>
            <form className="mt-4 border-t border-slate-200 pt-4 dark:border-slate-800" onSubmit={async (event) => {
                event.preventDefault();
                if (!name.trim() || saving) return;
                await onAddZone(name.trim());
                setName("");
            }}>
                <label htmlFor={inputId} className="text-sm font-medium">New zone name</label>
                <div className="mt-2 flex gap-2">
                    <input id={inputId} value={name} onChange={event => setName(event.target.value)} className={inputStyle} placeholder="Patio" disabled={saving} />
                    <button type="submit" disabled={saving || !name.trim()} className="h-10 shrink-0 rounded-lg bg-indigo-600 px-3 text-sm font-semibold text-white enabled:hover:bg-indigo-700 disabled:opacity-50">Add zone</button>
                </div>
            </form>
        </dialog>
    );
}
