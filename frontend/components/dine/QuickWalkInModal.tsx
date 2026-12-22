"use client";

import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { AlertCircle, Check, Link2, Lock, X } from "lucide-react";
import { EnhancedTableConfig, QuickWalkInPayload, resolveTableStatus } from "@/types/dine";
import ModalPortal from "@/components/ui/ModalPortal";
import { getFloorAbbreviation, resolveFloorFullName } from "./floorLabels";
import type { FloorLayout } from "./hooks/useFloorLayout";

export interface QuickWalkInModalProps {
  isOpen: boolean;
  onClose: () => void;
  tables: EnhancedTableConfig[];
  floors?: FloorLayout[];
  initialTableId?: number | null;
  onSubmit: (payload: QuickWalkInPayload) => void | Promise<void>;
  onClearError?: () => void;
  isSubmitting?: boolean;
  submitError?: string | null;
}

const PARTY_SIZES = [1, 2, 3, 4, 5, 6, 7, 8];
const fieldClass = "rounded-md border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-500 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:placeholder:text-slate-400";

export default function QuickWalkInModal({ isOpen, ...props }: QuickWalkInModalProps) {
  if (!isOpen) return null;
  return <ModalPortal><WalkInDialog {...props} /></ModalPortal>;
}

function WalkInDialog({
  onClose,
  tables,
  floors = [],
  initialTableId = null,
  onSubmit,
  onClearError,
  isSubmitting = false,
  submitError = null,
}: Omit<QuickWalkInModalProps, "isOpen">) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const sizeId = useId();
  const nameId = useId();
  const phoneId = useId();

  const getRemainingSeats = (table: EnhancedTableConfig) =>
    table.spareSeats !== undefined ? table.spareSeats : table.capacity;

  const [partySize, setPartySize] = useState(() => {
    const target = tables.find(table => table.id === initialTableId);
    const availableCapacity = target ? getRemainingSeats(target) : 4;
    return String(target ? Math.max(1, Math.min(4, availableCapacity)) : 2);
  });
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [tableChoice, setTableChoice] = useState(initialTableId);
  const [isJoinMode, setIsJoinMode] = useState(false);
  const [selectedJoinIds, setSelectedJoinIds] = useState<number[]>([]);
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  const pax = Number(partySize);
  const validPartySize = Number.isInteger(pax) && pax >= 1 && pax <= 50;
  const vacantTables = useMemo(
    () => tables.filter((table) => resolveTableStatus(table) === "available"),
    [tables]
  );

  const fittingTables = validPartySize
    ? tables
        .filter((table) => {
          const st = resolveTableStatus(table);
          if (st === "blocked" || st === "held") return false;
          if (st === "available") return table.capacity >= pax;
          return getRemainingSeats(table) >= pax;
        })
        .sort((first, second) => {
          const firstVacant = resolveTableStatus(first) === "available";
          const secondVacant = resolveTableStatus(second) === "available";
          if (firstVacant !== secondVacant) return firstVacant ? -1 : 1;
          return getRemainingSeats(first) - getRemainingSeats(second);
        })
    : [];

  const smallerVacantTables = useMemo(() => {
    if (!validPartySize) return [];
    return vacantTables
      .filter((table) => table.capacity < pax)
      .sort((a, b) => b.capacity - a.capacity);
  }, [validPartySize, vacantTables, pax]);

  const initialSmallerVacant = useMemo(() => {
    if (!validPartySize || !initialTableId) return null;
    return vacantTables.find((t) => t.id === initialTableId && t.capacity < pax) ?? null;
  }, [validPartySize, vacantTables, initialTableId, pax]);

  const validJoinIds = useMemo(
    () => selectedJoinIds.filter((id) => vacantTables.some((t) => t.id === id)),
    [selectedJoinIds, vacantTables]
  );

  const selectedJoinCapacity = useMemo(
    () => validJoinIds.reduce((sum, id) => sum + (vacantTables.find((t) => t.id === id)?.capacity ?? 0), 0),
    [validJoinIds, vacantTables]
  );

  const canOfferJoin = validPartySize && vacantTables.length >= 2 && (Boolean(initialSmallerVacant) || fittingTables.length === 0);

  const lockedJoinId = initialSmallerVacant?.id ?? null;

  const toggleJoinTable = (tableId: number) => {
    if (tableId === lockedJoinId) return;
    setValidationError(null);
    onClearError?.();
    setSelectedJoinIds((prev) =>
      prev.includes(tableId) ? prev.filter((id) => id !== tableId) : [...prev, tableId]
    );
  };

  const openJoinMode = () => {
    setValidationError(null);
    onClearError?.();
    setSelectedJoinIds(lockedJoinId != null ? [lockedJoinId] : []);
    setIsJoinMode(true);
  };

  const closeJoinMode = () => {
    setIsJoinMode(false);
    setSelectedJoinIds([]);
    setValidationError(null);
    onClearError?.();
  };

  const selectedTable = tableChoice === null
    ? fittingTables[0]
    : fittingTables.find(table => table.id === tableChoice);

  const validateFields = (): string | null => {
    if (!validPartySize) {
      return "Please enter a valid party size between 1 and 50 guests.";
    }
    const trimmedName = customerName.trim();
    if (trimmedName.length > 0) {
      if (trimmedName.length > 80) {
        return "Guest name must be 80 characters or fewer.";
      }
      if (!/[a-zA-Z0-9\p{L}]/u.test(trimmedName)) {
        return "Guest name cannot consist solely of punctuation or symbols.";
      }
    }
    const trimmedPhone = customerPhone.trim();
    if (trimmedPhone.length > 0) {
      if (/[^0-9+\-\s()]/.test(trimmedPhone)) {
        return "Phone number can only contain digits (and optional + country code).";
      }
      const digits = trimmedPhone.replace(/\D/g, "");
      const hasPlus = trimmedPhone.startsWith("+");
      if (hasPlus) {
        if (digits.length < 10 || digits.length > 15) {
          return "International phone numbers must contain 10 to 15 digits.";
        }
      } else if (digits.length !== 10) {
        return "Please enter a valid 10-digit phone number (or leave blank since phone is optional).";
      }
    }
    return null;
  };

  const submit = (immediateTableId: number | null, immediateTableIds?: number[]) => {
    if (isSubmitting) return;
    const err = validateFields();
    if (err) {
      setValidationError(err);
      return;
    }
    setValidationError(null);
    void onSubmit({
      pax,
      customerName: customerName.trim() || undefined,
      customerPhone: customerPhone.trim() || undefined,
      immediateTableId,
      immediateTableIds,
    });
  };

  const displayedError = validationError || submitError;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={event => {
        event.preventDefault();
        if (!isSubmitting) onClose();
      }}
      onClick={event => {
        if (event.target === event.currentTarget && !isSubmitting) onClose();
      }}
      className="fixed inset-0 m-auto max-h-[calc(100dvh-1.5rem)] w-[calc(100%-1.5rem)] max-w-xl overflow-hidden rounded-xl border border-slate-200 bg-white p-0 text-slate-900 shadow-xl backdrop:bg-slate-950/55 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
    >
      <form
        className="flex max-h-[calc(100dvh-1.5rem)] flex-col"
        onSubmit={event => {
          event.preventDefault();
          if (isJoinMode) {
            if (validJoinIds.length >= 2) {
              submit(validJoinIds[0], validJoinIds);
            } else {
              setValidationError("Select at least 2 vacant tables to join.");
            }
            return;
          }
          if (selectedTable) {
            submit(selectedTable.id);
          } else {
            setValidationError("No single table fits this party. Click Join or Add to waitlist.");
          }
        }}
      >
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-700 sm:px-5">
          <h2 id={titleId} className="text-lg font-semibold tracking-tight">New walk-in</h2>
          <button type="button" aria-label="Close walk-in dialog" disabled={isSubmitting} onClick={onClose}
            className="grid size-9 place-items-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white">
            <X size={18} />
          </button>
        </header>

        {displayedError && (
          <div role="alert" className="mx-4 mt-3 shrink-0 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300 sm:mx-5">
            <AlertCircle size={15} className="shrink-0 mt-0.5" />
            <span>{displayedError}</span>
          </div>
        )}

        <div className="min-h-0 space-y-5 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5">

          <fieldset disabled={isSubmitting}>
            <legend className="mb-2 text-sm font-medium">Party size</legend>
            <div className="flex flex-wrap items-center gap-2">
              <div className="grid grid-cols-4 gap-1 sm:grid-cols-8">
                {PARTY_SIZES.map(size => (
                  <button
                    key={size}
                    type="button"
                    aria-label={`${size} ${size === 1 ? "guest" : "guests"}`}
                    aria-pressed={partySize === String(size)}
                    onClick={() => { setPartySize(String(size)); setValidationError(null); onClearError?.(); }}
                    className="h-9 min-w-9 rounded-md border border-slate-300 px-2 text-sm font-medium tabular-nums hover:bg-slate-100 aria-pressed:border-indigo-500 aria-pressed:bg-indigo-50 aria-pressed:text-indigo-700 dark:border-slate-700 dark:hover:bg-slate-800 dark:aria-pressed:bg-indigo-950 dark:aria-pressed:text-indigo-200"
                  >
                    {size}
                  </button>
                ))}
              </div>
              <label htmlFor={sizeId} className="text-xs text-slate-600 dark:text-slate-400">Guests</label>
              <input id={sizeId} type="number" inputMode="numeric" min={1} max={50} required value={partySize}
                onChange={event => { setPartySize(event.target.value); setValidationError(null); onClearError?.(); }} className={`${fieldClass} h-9 w-16 px-2 tabular-nums`} />
            </div>
            {!validPartySize && <p className="mt-2 text-xs text-rose-700 dark:text-rose-300">Enter a whole number from 1 to 50.</p>}
          </fieldset>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor={nameId} className="mb-1.5 block text-sm font-medium">
                Guest name <span className="text-xs font-normal text-slate-500 dark:text-slate-400">(optional)</span>
              </label>
              <input id={nameId} autoComplete="name" disabled={isSubmitting} value={customerName}
                placeholder="Walk-in Guest"
                onChange={event => { setCustomerName(event.target.value); setValidationError(null); onClearError?.(); }} className={`${fieldClass} h-10 w-full px-3`} />
            </div>
            <div>
              <label htmlFor={phoneId} className="mb-1.5 block text-sm font-medium">
                Phone for SMS <span className="text-xs font-normal text-slate-500 dark:text-slate-400">(optional)</span>
              </label>
              <input id={phoneId} type="tel" autoComplete="tel" disabled={isSubmitting} value={customerPhone}
                placeholder="10-digit mobile or leave blank"
                onChange={event => { setCustomerPhone(event.target.value); setValidationError(null); onClearError?.(); }} className={`${fieldClass} h-10 w-full px-3`} />
            </div>
          </div>

          <fieldset disabled={isSubmitting}>
            <legend className="float-left text-sm font-medium">{isJoinMode ? "Select tables to join" : "Table"}</legend>
            {isJoinMode ? (
              <>
                <div className="mb-2 flex items-center justify-end gap-2 text-xs">
                  {validJoinIds.length > 0 && (
                    <span className="text-slate-600 dark:text-slate-400">
                      {validJoinIds.length} selected ({selectedJoinCapacity} seats)
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={closeJoinMode}
                    className="font-medium text-indigo-600 hover:text-indigo-700 dark:text-indigo-400 dark:hover:text-indigo-300 cursor-pointer"
                  >
                    Back
                  </button>
                </div>
                {vacantTables.length >= 2 ? (
                  <div className="clear-both grid gap-2 sm:grid-cols-2">
                    {vacantTables.map((table) => {
                      const isLocked = table.id === lockedJoinId;
                      const isChecked = isLocked || validJoinIds.includes(table.id);
                      return (
                        <label
                          key={table.id}
                          className={`relative flex min-w-0 items-center gap-2 rounded-md border px-2.5 py-2 transition-colors ${
                            isLocked ? "cursor-default" : "cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800"
                          } ${
                            isChecked
                              ? "border-indigo-500 bg-indigo-50 dark:bg-indigo-950/70"
                              : "border-slate-200 dark:border-slate-700"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={isChecked}
                            disabled={isLocked}
                            onChange={() => toggleJoinTable(table.id)}
                            className="sr-only"
                          />
                          <span className={`grid size-4 shrink-0 place-items-center rounded border ${
                            isChecked
                              ? "border-indigo-600 bg-indigo-600 text-white"
                              : "border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-900"
                          }`}>
                            {isLocked ? <Lock size={10} /> : isChecked ? <Check size={11} strokeWidth={3} /> : null}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium">{table.name || `Table ${table.id}`}</span>
                            <span className="block truncate text-xs text-slate-600 dark:text-slate-400">
                              {resolveFloorFullName(table.section, floors)} ({getFloorAbbreviation(table.section, floors)})
                            </span>
                          </span>
                          <span className="shrink-0 text-xs font-medium text-slate-600 dark:text-slate-400">
                            {table.capacity} seats
                          </span>
                        </label>
                      );
                    })}
                  </div>
                ) : (
                  <p className="clear-both rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-600 dark:border-slate-700 dark:text-slate-400">
                    At least 2 vacant tables are required to join.
                  </p>
                )}
              </>
            ) : (
              <>
            {validPartySize && (
              <p role="status" className="mb-2 text-right text-xs text-slate-600 dark:text-slate-400">
                {fittingTables.length} {fittingTables.length === 1 ? "table fits" : "tables fit"}
              </p>
            )}
            {initialSmallerVacant && (
              <div className="clear-both mb-3 flex items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50/90 px-3 py-2.5 dark:border-amber-800/70 dark:bg-amber-950/40">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-amber-900 dark:text-amber-200">
                    {initialSmallerVacant.name || `Table ${initialSmallerVacant.id}`} has {initialSmallerVacant.capacity} seats (+{pax - initialSmallerVacant.capacity} extra needed)
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => submit(initialSmallerVacant.id)}
                  className="shrink-0 rounded-md bg-[#10B981] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#059669] disabled:opacity-50 cursor-pointer"
                >
                  {initialSmallerVacant.shape === "booth"
                    ? `Seat ${pax} Here`
                    : `+${pax - initialSmallerVacant.capacity} Chair${pax - initialSmallerVacant.capacity === 1 ? "" : "s"}`}
                </button>
              </div>
            )}
            {fittingTables.length > 0 && (
              <>
                {tableChoice !== null && !selectedTable && (
                  <p role="status" className="mb-2 clear-both text-xs text-amber-800 dark:text-amber-300">
                    The selected table is unavailable for this party. Choose another table.
                  </p>
                )}
                <div className="clear-both grid gap-2 sm:grid-cols-2">
                  {fittingTables.map(table => {
                    const isSharedCandidate = resolveTableStatus(table) !== "available";
                    const remainingSeats = getRemainingSeats(table);
                    return (
                      <label key={table.id} className="relative flex min-w-0 cursor-pointer items-center gap-2 rounded-md border border-slate-200 px-2.5 py-2 hover:bg-slate-50 has-[:checked]:border-indigo-500 has-[:checked]:bg-indigo-50 dark:border-slate-700 dark:hover:bg-slate-800 dark:has-[:checked]:bg-indigo-950/70">
                        <input type="radio" name="walk-in-table" checked={table.id === selectedTable?.id}
                          onChange={() => { setTableChoice(table.id); setValidationError(null); onClearError?.(); }} className="peer sr-only" />
                        <span className="pointer-events-none absolute inset-0 rounded-md peer-focus-visible:ring-2 peer-focus-visible:ring-indigo-500" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium">{table.name || `Table ${table.id}`}</span>
                          <span className="block truncate text-xs text-slate-600 dark:text-slate-400">
                            {resolveFloorFullName(table.section, floors)} ({getFloorAbbreviation(table.section, floors)})
                          </span>
                        </span>
                        <span className={`shrink-0 text-xs font-medium ${isSharedCandidate ? "text-teal-700 dark:text-teal-300" : "text-slate-600 dark:text-slate-400"}`}>
                          {isSharedCandidate ? `Shared · ${remainingSeats} left` : `${table.capacity} seats`}
                        </span>
                        <Check aria-hidden="true" size={14} className="invisible shrink-0 text-indigo-600 peer-checked:visible dark:text-indigo-300" />
                      </label>
                    );
                  })}
                </div>
              </>
            )}
            {!initialSmallerVacant && smallerVacantTables.length > 0 && validPartySize && fittingTables.length === 0 && (
              <div className="clear-both mt-3 space-y-1.5">
                <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                  Or seat on a vacant table with extra chairs:
                </p>
                <div className="grid gap-1.5 sm:grid-cols-2">
                  {smallerVacantTables.slice(0, 6).map((tbl) => {
                    const extra = pax - tbl.capacity;
                    return (
                      <button
                        key={tbl.id}
                        type="button"
                        disabled={isSubmitting}
                        onClick={() => submit(tbl.id)}
                        className="flex items-center justify-between gap-2 rounded-md border border-amber-200 bg-amber-50/70 px-2.5 py-2 text-left text-xs hover:bg-amber-100/80 dark:border-amber-800/60 dark:bg-amber-950/30 dark:hover:bg-amber-950/60 cursor-pointer disabled:opacity-50"
                      >
                        <span className="min-w-0">
                          <span className="block truncate font-semibold text-slate-900 dark:text-white">
                            {tbl.name || `Table ${tbl.id}`}
                          </span>
                          <span className="block text-[10.5px] text-slate-500 dark:text-slate-400">
                            {tbl.capacity} seats → {pax}p
                          </span>
                        </span>
                        <span className="shrink-0 rounded bg-amber-200/80 px-1.5 py-0.5 text-[10px] font-bold text-amber-900 dark:bg-amber-900/70 dark:text-amber-200">
                          {tbl.shape === "booth" ? `+${extra} flex` : `+${extra} chair${extra === 1 ? "" : "s"}`}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
              </>
            )}
          </fieldset>
        </div>

        <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-slate-200 px-4 py-3 dark:border-slate-700 sm:px-5">
          {isJoinMode ? (
            <>
              <button type="button" disabled={isSubmitting} onClick={closeJoinMode}
                className="min-h-10 rounded-md border border-slate-300 px-3 text-sm font-medium hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:hover:bg-slate-800 cursor-pointer">
                Cancel
              </button>
              <button type="submit" disabled={isSubmitting || validJoinIds.length < 2}
                className="min-h-10 rounded-md bg-[#10B981] px-4 text-sm font-medium text-white hover:bg-[#059669] disabled:opacity-50 cursor-pointer">
                {isSubmitting ? "Saving…" : "Seat"}
              </button>
            </>
          ) : (
            <>
              <button type="button" disabled={isSubmitting} onClick={() => submit(null)}
                className={`min-h-10 rounded-md px-3 text-sm font-medium disabled:opacity-50 cursor-pointer ${selectedTable || canOfferJoin
                  ? "border border-slate-300 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                  : "bg-indigo-600 text-white hover:bg-indigo-700"}`}>
                {isSubmitting && !selectedTable ? "Saving…" : "Add to waitlist"}
              </button>
              {canOfferJoin && (
                <button type="button" disabled={isSubmitting} onClick={openJoinMode}
                  className="min-h-10 inline-flex items-center gap-1.5 rounded-md bg-[#513BFA] px-4 text-sm font-medium text-white hover:bg-[#432EE0] disabled:opacity-50 cursor-pointer">
                  <Link2 size={14} />
                  <span>Join</span>
                </button>
              )}
              {selectedTable && (
                <button type="submit" disabled={isSubmitting}
                  className="min-h-10 min-w-0 truncate rounded-md bg-indigo-600 px-3 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer">
                  {isSubmitting
                    ? "Saving…"
                    : resolveTableStatus(selectedTable) !== "available"
                      ? `Share ${selectedTable.name || `Table ${selectedTable.id}`}`
                      : `Seat at ${selectedTable.name || `Table ${selectedTable.id}`}`}
                </button>
              )}
            </>
          )}
        </footer>
      </form>
    </dialog>
  );
}
