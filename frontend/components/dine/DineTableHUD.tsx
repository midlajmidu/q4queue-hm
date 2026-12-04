"use client";

import React from "react";
import { Check, Clock, Edit2, Link2, X } from "lucide-react";
import { ServingToken, WaitingToken, TableConfig } from "@/types/api";
import { TableOccupancy, getTokenPax } from "./hooks/use3DTableState";

interface Props {
  tableId: number;
  tables: TableConfig[];
  getOccupancy: (tableId: number, capacity: number) => TableOccupancy;
  waitingTokens: WaitingToken[];
  prefix: string;
  onAssignTable: (table: TableConfig) => void;
  onWalkIn: (tableId: number) => void;
  skippedToken?: WaitingToken;
  onRecall: (tokenNumber: number) => void;
  isReadOnly: boolean;
  isPaused: boolean;
  isBlocked: boolean;
  canEditLayout: boolean;
  sectionName?: string;
  onFreeTable: (tableId: number, tableName: string) => void;
  onFreeSingleParty: (token: ServingToken, tableId: number, tableName: string) => void;
  onSkipTable: (tableId: number) => void;
  onSeatNext: (tableId: number, capacity: number) => void;
  onOpenAssignModal: (token: WaitingToken) => void;
  onJoinTable: (token: ServingToken, currentTableId: number, currentTableName: string) => void;
  onOpenCapacityEdit: (tbl: TableConfig, e: React.MouseEvent) => void;
  onUpdatePaymentStatus?: (tokenId: string, nextStatus: "pending" | "unpaid" | "paid") => void | Promise<void>;
  vacantTables: TableConfig[];
  onClose: () => void;
}

const actionClass = "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-md border border-white/15 px-2.5 text-xs font-medium text-zinc-100 hover:bg-white/10 disabled:opacity-45";
const primaryClass = "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-md bg-indigo-500 px-3 text-xs font-semibold text-white hover:bg-indigo-400 disabled:opacity-45";

export default function DineTableHUD({
  tableId,
  tables,
  getOccupancy,
  waitingTokens,
  prefix,
  onAssignTable,
  onWalkIn,
  skippedToken,
  onRecall,
  isReadOnly,
  isPaused,
  isBlocked,
  canEditLayout,
  sectionName,
  onFreeTable,
  onFreeSingleParty,
  onSkipTable,
  onSeatNext,
  onOpenAssignModal,
  onJoinTable,
  onOpenCapacityEdit,
  onUpdatePaymentStatus,
  vacantTables,
  onClose,
}: Props) {
  const table = tables.find((t) => t.id === tableId);
  if (!table) return null;

  const {
    tokens, seatedPax, spareSeats, isVacant, isShared, isMerged, primaryToken,
    elapsedMins, isLingering, isExtended, isPartiallyOccupied, tokenTables,
  } = getOccupancy(tableId, table.capacity);

  const tableName = table.name || `Table ${table.id}`;
  const section = sectionName && sectionName !== "Ground Floor" ? sectionName : table.section || "Main Dining";
  const bestMatch = waitingTokens.find(token => getTokenPax(token) <= table.capacity);
  const shareMatch = isPartiallyOccupied && !isShared
    ? waitingTokens.find(token => getTokenPax(token) <= spareSeats)
    : undefined;
  const status = isVacant ? (isBlocked ? "Unavailable" : "Ready")
    : isLingering ? "Lingering" : isShared ? "Shared" : "Occupied";
  const statusColor = isBlocked || isLingering ? "text-amber-300"
    : isVacant ? "text-emerald-300" : "text-zinc-300";

  return (
    <section aria-label={`${tableName} details`}
      className="pointer-events-auto flex max-h-full min-h-0 w-full flex-col overflow-hidden rounded-xl border border-white/15 bg-[#181a1f] text-zinc-100 shadow-xl sm:w-[27rem]">
      <header className="flex shrink-0 items-start gap-2 border-b border-white/10 px-3 py-2.5">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h3 className="truncate text-sm font-semibold">{tableName}</h3>
            <span role="status" className={`shrink-0 text-xs font-medium ${statusColor}`}>{status}</span>
          </div>
          <p className="mt-0.5 truncate text-xs text-zinc-400">
            {section} · {isVacant ? `${table.capacity} seats` : `${seatedPax}/${table.capacity} seats`}
            {isMerged && ` · Joined ${tokenTables.map(id => `T${id}`).join(" + ")}`}
          </p>
        </div>
        {canEditLayout && !isReadOnly && (
          <button type="button" aria-label="Edit table details" title="Edit table details"
            onClick={(event) => { onOpenCapacityEdit(table, event); onClose(); }}
            className="grid size-8 shrink-0 place-items-center rounded-md text-zinc-400 hover:bg-white/10 hover:text-white">
            <Edit2 size={14} />
          </button>
        )}
        <button type="button" aria-label="Close table details" onClick={onClose}
          className="grid size-8 shrink-0 place-items-center rounded-md text-zinc-400 hover:bg-white/10 hover:text-white">
          <X size={16} />
        </button>
      </header>

      {!isVacant && (
        <ul className="min-h-0 divide-y divide-white/10 overflow-y-auto overscroll-contain px-3">
          {tokens.map(token => (
            <li key={token.id || token.token_number} className="flex min-w-0 items-center gap-2 py-2">
              <span className="shrink-0 rounded bg-white/10 px-1.5 py-1 text-xs font-semibold tabular-nums">
                #{prefix}{token.token_number}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium" title={token.customer_name || undefined}>{token.customer_name || "Guest"}</p>
                <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-zinc-400">
                  <span>{getTokenPax(token)} guests</span>
                  {token.customer_phone && <span>{token.customer_phone}</span>}
                  {token === primaryToken && elapsedMins > 0 && (
                    <span className={`inline-flex items-center gap-1 ${isExtended || isLingering ? "text-amber-300" : ""}`}>
                      <Clock size={11} /> {elapsedMins}m
                    </span>
                  )}
                  {token.payment_status && token.payment_status !== "pending" && (
                    <span className={token.payment_status === "paid" ? "text-emerald-300" : "text-amber-300"}>
                      {token.payment_status === "paid" ? "Paid" : "Unpaid"}
                    </span>
                  )}
                </p>
              </div>
              {isShared && !isReadOnly && (
                <button type="button" aria-label={`Free party ${prefix}${token.token_number}`} className={actionClass}
                  onClick={() => { onFreeSingleParty(token, tableId, tableName); onClose(); }}>
                  Free party
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {!isReadOnly && (!isVacant || !isBlocked || skippedToken) && (
        <footer className="flex shrink-0 flex-wrap items-center gap-1.5 border-t border-white/10 p-2.5">
          {isVacant && !isBlocked && (
            <>
              <button type="button" disabled={isPaused} className={primaryClass} onClick={() => onAssignTable(table)}>Assign customer</button>
              <button type="button" disabled={isPaused} className={actionClass} onClick={() => onWalkIn(tableId)}>Walk-in</button>
              {bestMatch && (
                <button type="button" disabled={isPaused} className={actionClass}
                  onClick={() => { onSeatNext(tableId, table.capacity); onClose(); }}>
                  Seat next #{prefix}{bestMatch.token_number}
                </button>
              )}
            </>
          )}
          {skippedToken && (
            <button type="button" disabled={isPaused} className={actionClass} onClick={() => onRecall(skippedToken.token_number)}>
              Recall #{prefix}{skippedToken.token_number}
            </button>
          )}
          {!isVacant && (
            <>
              <button type="button" className={primaryClass} onClick={() => { onFreeTable(tableId, tableName); onClose(); }}>
                <Check size={14} /> {isMerged ? "Free joined" : "Free table"}
              </button>
              {primaryToken && onUpdatePaymentStatus && (
                <button type="button" disabled={isPaused} className={actionClass} onClick={() => {
                  void onUpdatePaymentStatus(primaryToken.id, primaryToken.payment_status === "paid" ? "unpaid" : "paid");
                }}>
                  {primaryToken.payment_status === "paid" ? "Mark unpaid" : "Mark paid"}
                </button>
              )}
              <button type="button" disabled={isPaused} className={actionClass}
                onClick={() => { onSkipTable(tableId); onClose(); }}>
                Skip
              </button>
              {vacantTables.length > 0 && !isShared && primaryToken && (
                <button type="button" disabled={isPaused} className={actionClass}
                  onClick={() => { onJoinTable(primaryToken, tableId, tableName); onClose(); }}>
                  <Link2 size={13} /> Join table
                </button>
              )}
              {shareMatch && (
                <button type="button" disabled={isPaused} className={actionClass}
                  onClick={() => { onOpenAssignModal(shareMatch); onClose(); }}>
                  Share with #{prefix}{shareMatch.token_number}
                </button>
              )}
            </>
          )}
        </footer>
      )}
    </section>
  );
}
