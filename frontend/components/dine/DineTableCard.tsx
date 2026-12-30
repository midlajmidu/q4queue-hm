"use client";

import React from "react";
import {
  EnhancedTableConfig,
  TableLifecycleStatus,
  SmartSeatingMatch,
  resolveTableStatus,
  TABLE_STATUS_METADATA,
} from "@/types/dine";
import { ServingToken } from "@/types/api";
import { getTokenPax } from "./hooks/use3DTableState";
import { formatMinutes } from "@/lib/time-utils";
import {
  Clock,
  Check,
  UserPlus,
  Edit2,
  ChevronRight,
  ClipboardList,
  Receipt,
  Armchair,
  LoaderCircle,
  Unlock,
  X,
} from "lucide-react";

const actionBase = "inline-flex h-11 sm:h-9 items-center justify-center gap-1.5 rounded-lg border px-2 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50";
const secondaryAction = `${actionBase} shrink-0 border-slate-200 text-slate-600 enabled:hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:enabled:hover:bg-slate-800`;
const iconAction = `${secondaryAction} w-9`;
const outlineAction = `${actionBase} min-w-0 flex-1 border-slate-200 text-indigo-700 enabled:hover:bg-indigo-50 dark:border-slate-700 dark:text-indigo-300 dark:enabled:hover:bg-indigo-950`;
const primaryAction = `${actionBase} min-w-0 flex-1 border-transparent bg-indigo-600 text-white enabled:hover:bg-indigo-700`;
const paymentAction = `${actionBase} min-w-0 flex-1 border-rose-700 bg-rose-700 text-white enabled:hover:bg-rose-800 dark:border-rose-400 dark:bg-rose-400 dark:text-slate-950 dark:enabled:hover:bg-rose-300`;
const clearAction = `${actionBase} w-full border-emerald-700 bg-emerald-700 text-white enabled:hover:bg-emerald-800 enabled:active:bg-emerald-900 focus-visible:outline-emerald-600! dark:border-emerald-500 dark:bg-emerald-500 dark:text-slate-950 dark:enabled:hover:bg-emerald-400 dark:enabled:active:bg-emerald-300 dark:focus-visible:outline-emerald-400!`;

export interface DineTableCardProps {
  table: EnhancedTableConfig;
  tokens?: ServingToken[];
  prefix?: string;
  match?: SmartSeatingMatch;
  hasWaitingParties: boolean;
  elapsedMins?: number;
  isLoading?: boolean;
  isReadOnly?: boolean;
  isPaused?: boolean;
  canEditLayout?: boolean;
  groupCapacity?: number;
  isBenchFull?: boolean;
  onViewDetails?: (tableId: number) => void;
  clearTableLabel?: string;
  onClearTable?: () => void;
  onSeatMatch?: (tableId: number, waitingTokenId: string) => void;
  onAssignParty?: (tableId: number) => void;
  onGiveBill?: (tableId: number) => void;
  onAdvanceStatus?: (tableId: number, nextStatus: TableLifecycleStatus) => void;
  onOpenCapacityEdit?: (table: EnhancedTableConfig, e: React.MouseEvent, focusField?: "name" | "capacity" | "section") => void;
  onUpdatePaymentStatus?: (tokenId: string, nextStatus: "pending" | "unpaid" | "paid") => void | Promise<void>;
  onOpenPaymentPicker?: (tableId: number, tableName: string, tokens: ServingToken[]) => void;
}

export default function DineTableCard({
  table,
  tokens = [],
  prefix = "",
  match,
  hasWaitingParties,
  elapsedMins = 0,
  isLoading = false,
  isReadOnly = false,
  isPaused = false,
  canEditLayout = true,
  groupCapacity,
  isBenchFull = false,
  onViewDetails,
  clearTableLabel = "Clear table",
  onClearTable,
  onSeatMatch,
  onAssignParty,
  onGiveBill,
  onAdvanceStatus,
  onOpenCapacityEdit,
  onUpdatePaymentStatus,
  onOpenPaymentPicker,
}: DineTableCardProps) {
  // 1. Resolve Effective Table Lifecycle Status
  const status: TableLifecycleStatus = resolveTableStatus(table, tokens);
  const meta = TABLE_STATUS_METADATA[status] || TABLE_STATUS_METADATA.available;

  // 2. Occupancy & Seating Computations
  const primaryToken = tokens[0] || null;
  const seatedPax = table.seatedPax !== undefined ? table.seatedPax : tokens.reduce((sum, t) => sum + getTokenPax(t), 0);
  const baseCapacity = groupCapacity && groupCapacity > 0 ? groupCapacity : table.capacity;
  const spareSeats = isBenchFull ? 0 : (table.spareSeats !== undefined ? table.spareSeats : Math.max(0, baseCapacity - seatedPax));
  const effectiveTableCapacity = Math.max(baseCapacity, seatedPax + spareSeats);
  const isShared = tokens.length > 1;

  const tableName = table.name || `Table ${table.id}`;
  const isUnpaid = tokens.some((t) => t.payment_status === "unpaid");
  const unbilledTokens = tokens.filter((t) => !t.payment_status || t.payment_status === "pending");
  const hasUnbilled = unbilledTokens.length > 0;
  const isAllPaid = tokens.length > 0 && tokens.every((t) => t.payment_status === "paid");
  const paidCount = tokens.filter((token) => token.payment_status === "paid").length;
  const canEdit = canEditLayout && !isReadOnly;
  const seatDisabled = isLoading || isReadOnly || isPaused;

  const dining = status === "seated" || status === "check_dropped";
  const statusLabel = status === "check_dropped"
    ? isAllPaid ? "Paid" : isUnpaid ? "Settling" : "Pending"
    : meta.shortLabel;
  const statusColor = {
    available: "text-emerald-700 dark:text-emerald-400",
    seated: "text-indigo-700 dark:text-indigo-300",
    check_dropped: isAllPaid ? "text-teal-700 dark:text-teal-300" : "text-amber-700 dark:text-amber-300",
    held: "text-amber-700 dark:text-amber-300",
    blocked: "text-slate-600 dark:text-slate-400",
  }[status];
  const hasTableDetails = status !== "available" || Boolean(match);

  return (
    <article aria-label={tableName} className="grid min-w-0 grid-rows-[2.5rem_3.25rem_auto] gap-1.5 rounded-xl border border-slate-200 bg-white p-3 transition-colors hover:border-slate-300 dark:border-slate-700/80 dark:bg-slate-900 dark:hover:border-slate-600 [&_button:enabled]:cursor-pointer [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-offset-2 [&_button:focus-visible]:outline-indigo-500">
      <div className="flex min-w-0 flex-col justify-center">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            disabled={!canEdit}
            onClick={(e) => onOpenCapacityEdit?.(table, e, "name")}
            title={canEdit ? `${tableName} — Edit table name` : tableName}
            className="group/name flex min-w-0 items-center gap-1 text-left text-[15px] font-semibold leading-5 tracking-tight text-slate-900 enabled:hover:text-indigo-600 dark:text-white"
          >
            <span className="truncate">{tableName}</span>
            {canEdit && <Edit2 size={11} className="shrink-0 opacity-0 group-hover/name:opacity-100 group-focus-visible/name:opacity-100" />}
          </button>
          <span className={`inline-flex shrink-0 items-center gap-1.5 text-xs font-medium leading-5 ${statusColor}`}>
            <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
            {statusLabel}
          </span>
        </div>
        <div className="mt-0.5 flex min-w-0 items-center gap-2 text-xs leading-4 text-slate-500 dark:text-slate-400">
          <button type="button" disabled={!canEdit} onClick={(e) => onOpenCapacityEdit?.(table, e, "capacity")}
            title={canEdit ? "Edit chair capacity" : undefined} className="min-w-0 truncate tabular-nums enabled:hover:text-indigo-600">
            {dining ? `${seatedPax} of ${effectiveTableCapacity} seated` : `${table.capacity} ${table.capacity === 1 ? "seat" : "seats"}`}
          </button>
          {onViewDetails && (
            <button type="button" onClick={() => onViewDetails(table.id)}
              aria-label={`View details for ${tableName}`}
              className="ml-auto inline-flex min-h-5 shrink-0 items-center gap-0.5 rounded px-1 font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800">
              Details <ChevronRight size={13} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Keep the preview to two lines. Party lists and seating controls live in Details. */}
      <div className={hasTableDetails ? "grid min-w-0 grid-cols-[minmax(0,1fr)] content-center gap-1 rounded-lg bg-slate-100 px-3 py-2 text-xs leading-4 text-slate-600 dark:bg-slate-700/60 dark:text-slate-300" : undefined}>
        {status === "available" && match && (
          <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">Suggested party</span>
              <span className="shrink-0 tabular-nums">{match.pax} {match.pax === 1 ? "guest" : "guests"}</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="max-w-[42%] shrink-0 truncate font-mono text-indigo-700 dark:text-indigo-300" title={`#${prefix}${match.tokenNumber}`}>#{prefix}{match.tokenNumber}</span>
              <span className="min-w-0 flex-1 truncate font-medium text-slate-900 dark:text-slate-100" title={match.customerName || "Guest"}>{match.customerName || "Guest"}</span>
            </div>
          </div>
        )}
        {dining && (
          <>
            {isShared ? (
              <div className="flex min-w-0 items-center justify-between gap-2 leading-4">
                <span className="truncate text-[13px] font-medium text-slate-900 dark:text-slate-100">{tokens.length} parties</span>
                <span className="shrink-0 tabular-nums">{paidCount} of {tokens.length} paid</span>
              </div>
            ) : primaryToken ? (
              <div className="flex min-w-0 items-center gap-1.5 leading-4">
                <span className="max-w-[36%] shrink-0 truncate font-mono font-medium text-indigo-700 dark:text-indigo-300" title={`#${prefix}${primaryToken.token_number}`}>
                  #{prefix}{primaryToken.token_number}
                </span>
                <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-slate-900 dark:text-slate-100" title={primaryToken.customer_name || "Guest"}>
                  {primaryToken.customer_name || "Guest"}
                </span>
              </div>
            ) : null}
            <div className="flex min-w-0 items-center justify-between gap-2 leading-4 tabular-nums">
              <span className="inline-flex min-w-0 items-center gap-1">
                <Clock size={12} className="shrink-0" aria-hidden="true" />
                <span className="truncate">{formatMinutes(elapsedMins)}</span>
              </span>
              <span className={`shrink-0 font-medium ${spareSeats > 0 ? "text-emerald-700 dark:text-emerald-400" : "text-slate-500 dark:text-slate-400"}`}>
                {spareSeats > 0 ? `${spareSeats} ${spareSeats === 1 ? "seat" : "seats"} open` : "Full"}
              </span>
            </div>
          </>
        )}
        {status === "held" && (
          <>
            <p>Awaiting arrival</p>
            <p>5 min grace period</p>
          </>
        )}
        {status === "blocked" && <p>Unavailable for seating</p>}
      </div>

      <div className="grid min-w-0">
        {/* Actions for Available Table */}
        {status === "available" && (
          <button
            type="button"
            onClick={() => onAssignParty?.(table.id)}
            disabled={seatDisabled || !onAssignParty}
            className={`${outlineAction} w-full`}
          >
            {hasWaitingParties ? <ClipboardList size={14} aria-hidden="true" /> : <UserPlus size={14} aria-hidden="true" />}
            {hasWaitingParties ? "Seat party" : "Seat walk-in"}
          </button>
        )}

        {status === "seated" && (
          <button
            type="button"
            onClick={() => (onGiveBill ? onGiveBill(table.id) : onAdvanceStatus?.(table.id, "check_dropped"))}
            disabled={isLoading || isReadOnly || !hasUnbilled}
            className={`${primaryAction} w-full`}
          >
            <Receipt size={14} className="shrink-0" aria-hidden="true" />
            <span className="truncate">
              {isShared ? `Give bill to ${unbilledTokens.length} ${unbilledTokens.length === 1 ? "party" : "parties"}` : "Give bill"}
            </span>
          </button>
        )}

        {status === "check_dropped" && (
          isAllPaid ? (
            <button
              type="button"
              onClick={onClearTable}
              disabled={!onClearTable || isLoading || isReadOnly}
              aria-busy={isLoading}
              className={clearAction}
            >
              {isLoading ? (
                <LoaderCircle size={15} className="shrink-0 motion-safe:animate-spin" aria-hidden="true" />
              ) : (
                <Armchair size={15} className="shrink-0" aria-hidden="true" />
              )}
              {isLoading ? "Clearing…" : clearTableLabel}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                if (isShared) {
                  onOpenPaymentPicker?.(table.id, tableName, tokens);
                } else if (primaryToken?.id) {
                  void onUpdatePaymentStatus?.(primaryToken.id, "paid");
                }
              }}
              disabled={isLoading || isReadOnly || (isShared ? !onOpenPaymentPicker : !primaryToken?.id || !onUpdatePaymentStatus)}
              className={`${isShared ? outlineAction : paymentAction} w-full`}
            >
              {isShared ? <ClipboardList size={14} aria-hidden="true" /> : <Check size={14} aria-hidden="true" />}
              <span className="truncate">{isShared ? "Manage payments" : "Mark paid"}</span>
            </button>
          )
        )}

        {/* Actions for Held Table */}
        {status === "held" && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (table.heldForTokenId && onSeatMatch) {
                  onSeatMatch(table.id, table.heldForTokenId);
                } else {
                  onAssignParty?.(table.id);
                }
              }}
              disabled={seatDisabled}
              className={primaryAction}
            >
              <Check size={15} strokeWidth={2.5} className="shrink-0" />
              <span className="truncate">Confirm Arrival</span>
            </button>
            <button
              type="button"
              onClick={() => onAdvanceStatus?.(table.id, "available")}
              disabled={isLoading || isReadOnly}
              aria-label="Release held table"
              title="Release held table back to available"
              className={iconAction}
            >
              <X size={15} />
            </button>
          </div>
        )}

        {/* Actions for Blocked Table */}
        {status === "blocked" && (
          <button
            type="button"
            onClick={() => onAdvanceStatus?.(table.id, "available")}
            disabled={isLoading || isReadOnly}
            className={`${outlineAction} w-full`}
          >
            <Unlock size={14} className="shrink-0" />
            <span>Unblock Table</span>
          </button>
        )}
      </div>
    </article>
  );
}
