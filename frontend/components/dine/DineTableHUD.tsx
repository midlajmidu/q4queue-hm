"use client";

import React from "react";
import { Check, Clock, CreditCard, Edit2, Link2, Lock, Receipt, Unlink, Unlock, UserPlus, Users, X } from "lucide-react";
import { ServingToken, WaitingToken, TableConfig } from "@/types/api";
import type { TableLifecycleStatus } from "@/types/dine";
import { TableOccupancy, getTokenPax, getTokenKey, PARTY_GROUP_COLORS } from "./hooks/use3DTableState";
import { formatDisplayPhone, getFloorAbbreviation, resolveFloorFullName } from "./floorLabels";
import { JoinedTableGroup } from "./tableNeighbors";

interface Props {
  tableId: number;
  tables: TableConfig[];
  getOccupancy: (tableId: number, capacity: number) => TableOccupancy;
  waitingTokens: WaitingToken[];
  prefix: string;
  onAssignTable: (table: TableConfig, joinedCapacity?: number) => void;
  onWalkIn: (tableId: number) => void;
  skippedToken?: WaitingToken;
  onRecall: (tokenNumber: number) => void;
  isReadOnly: boolean;
  isPaused: boolean;
  isBlocked: boolean;
  canEditLayout: boolean;
  sectionName?: string;
  tableShape?: "square" | "round" | "booth" | "banquet";
  onToggleBenchFull?: (tableId: number) => void;
  preJoinedGroup?: JoinedTableGroup | null;
  onFreeTable: (tableId: number, tableName: string) => void;
  onFreeSingleParty: (token: ServingToken, tableId: number, tableName: string) => void;
  onSkipTable: (tableId: number) => void;
  onSeatNext: (tableId: number, capacity: number, preJoinedGroup?: JoinedTableGroup | null) => void;
  onSeatWaitingParty?: (token: WaitingToken, tableId: number, preJoinedGroup?: JoinedTableGroup | null) => Promise<boolean | void> | void;
  onOpenAssignModal: (token: WaitingToken) => void;
  onJoinTable: (token: ServingToken | null, currentTableId: number, currentTableName: string) => void;
  onSplitJoinedGroup?: (group: JoinedTableGroup) => void;
  onOpenCapacityEdit: (tbl: TableConfig, e: React.MouseEvent) => void;
  tableStatusOverride?: TableLifecycleStatus;
  onGiveBill?: (tableId: number) => void | Promise<void>;
  onGiveBillSingleParty?: (token: ServingToken, tableId: number, tableName: string) => void | Promise<void>;
  onUpdatePaymentStatus?: (tokenId: string, nextStatus: "pending" | "unpaid" | "paid") => void | Promise<void>;
  onOpenPaymentPicker?: (tableId: number, tableName: string, tokens: ServingToken[]) => void;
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
  tableShape,
  onToggleBenchFull,
  preJoinedGroup,
  onFreeTable,
  onFreeSingleParty,
  onSkipTable,
  onSeatNext,
  onSeatWaitingParty,
  onOpenAssignModal,
  onJoinTable,
  onSplitJoinedGroup,
  onOpenCapacityEdit,
  tableStatusOverride,
  onGiveBill,
  onGiveBillSingleParty,
  onUpdatePaymentStatus,
  onOpenPaymentPicker,
  vacantTables,
  onClose,
}: Props) {
  const [isSharingMatch, setIsSharingMatch] = React.useState(false);
  const table = tables.find((t) => t.id === tableId);
  if (!table) return null;

  const {
    tokens, seatedPax, tokenColors, spareSeats, extraChairs, isBenchFull, groupCapacity, isVacant, isShared, isMerged, primaryToken,
    elapsedMins, isLingering, isExtended, isPartiallyOccupied, tokenTables,
  } = getOccupancy(tableId, table.capacity);

  const tableName = table.name || `Table ${table.id}`;
  const fullSection = resolveFloorFullName(sectionName || table.section);
  const shortSection = getFloorAbbreviation(fullSection);
  const isPreJoinedAllReady = Boolean(
    preJoinedGroup &&
    preJoinedGroup.tableIds.includes(tableId) &&
    preJoinedGroup.tableIds.every((id) => {
      if (id === tableId) return isVacant && !isBlocked;
      const peer = tables.find((t) => t.id === id);
      return Boolean(peer && vacantTables.some((v) => v.id === id) && getOccupancy(id, peer.capacity).isVacant);
    })
  );
  const effectiveCapacity = isPreJoinedAllReady && preJoinedGroup
    ? preJoinedGroup.totalCapacity
    : isVacant
      ? table.capacity
      : groupCapacity;
  const sortByBestFitWait = (a: WaitingToken, b: WaitingToken) => {
    const paxDiff = getTokenPax(b) - getTokenPax(a);
    if (paxDiff !== 0) return paxDiff;
    const tA = a.created_at ? new Date(a.created_at).getTime() : 0;
    const tB = b.created_at ? new Date(b.created_at).getTime() : 0;
    return (Number.isFinite(tA) ? tA : 0) - (Number.isFinite(tB) ? tB : 0);
  };
  const bestMatch = [...waitingTokens]
    .filter((token) => getTokenPax(token) <= effectiveCapacity)
    .sort(sortByBestFitWait)[0];
  const shareMatch = isPartiallyOccupied && !isBlocked
    ? [...waitingTokens]
        .filter((token) => getTokenPax(token) <= spareSeats)
        .sort(sortByBestFitWait)[0]
    : undefined;
  const allTokensBilledOrPaid = !isVacant && tokens.every((t) => t.payment_status === "unpaid" || t.payment_status === "paid");
  const hasAnyBillGiven = !isVacant && (
    allTokensBilledOrPaid ||
    tokens.some((t) => t.payment_status === "unpaid" || t.payment_status === "paid")
  );
  const unbilledCount = tokens.filter((t) => !t.payment_status || t.payment_status === "pending").length;
  const paidCount = tokens.filter((t) => t.payment_status === "paid").length;
  const isAllPaid = !isVacant && paidCount === tokens.length;
  const status = isVacant ? (isBlocked ? "Unavailable" : "Ready")
    : isLingering ? "Lingering" : isBenchFull ? "Full (Locked)" : isShared ? "Shared" : allTokensBilledOrPaid ? "Bill Given" : "Occupied";
  const statusColor = (isVacant && isBlocked) || isLingering || isBenchFull ? "text-amber-300"
    : isVacant ? "text-emerald-300" : allTokensBilledOrPaid ? "text-purple-300" : isShared ? "text-teal-300" : "text-indigo-300";
  const isBoothTable = (tableShape ?? table.shape) === "booth";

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
            {fullSection} ({shortSection}) ·{" "}
            {isVacant
              ? `${effectiveCapacity} seats`
              : extraChairs > 0
                ? `${seatedPax}/${effectiveCapacity}+${extraChairs} seats (0 free)`
                : isBenchFull
                  ? `${seatedPax}/${effectiveCapacity} seats (Full · Locked)`
                  : `${seatedPax}/${effectiveCapacity} seats${spareSeats > 0 ? ` (${spareSeats} free)` : ""}`}
            {isMerged && ` · Joined ${tokenTables.map(id => `T${id}`).join(" + ")}`}
            {!isMerged && preJoinedGroup && ` · Joined ${preJoinedGroup.tableIds.map(id => `T${id}`).join(" + ")}`}
          </p>
          {!isVacant && extraChairs > 0 && (
            <span className="mt-1 inline-flex items-center gap-1 rounded bg-amber-500/20 border border-amber-400/35 px-1.5 py-0.5 text-[10.5px] font-semibold text-amber-200">
              {isBoothTable
                ? `+${extraChairs} flex guest${extraChairs === 1 ? "" : "s"} on bench`
                : `+${extraChairs} extra chair${extraChairs === 1 ? "" : "s"} added`}
            </span>
          )}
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
          {tokens.map(token => {
            const isTokPaid = token.payment_status === "paid";
            const isTokUnpaid = token.payment_status === "unpaid";
            const isTokBillGiven = isTokPaid || isTokUnpaid;
            const partyColor = tokenColors[getTokenKey(token)] || PARTY_GROUP_COLORS[0];
            return (
              <li key={token.id || token.token_number} className="flex min-w-0 items-center gap-2 py-2">
                <span
                  className="inline-flex shrink-0 items-center gap-1.5 rounded bg-white/10 px-1.5 py-1 text-xs font-semibold tabular-nums"
                  style={{ borderLeft: `3px solid ${partyColor}` }}
                >
                  <span
                    className="size-2 shrink-0 rounded-full"
                    style={{ backgroundColor: partyColor }}
                    aria-hidden="true"
                  />
                  #{prefix}{token.token_number}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium" title={token.customer_name || undefined}>{token.customer_name || "Guest"}</p>
                  <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-zinc-400">
                    <span>{getTokenPax(token)} guests</span>
                    {formatDisplayPhone(token.customer_phone) && (
                      <span>{formatDisplayPhone(token.customer_phone)}</span>
                    )}
                    {token === primaryToken && elapsedMins > 0 && (
                      <span className={`inline-flex items-center gap-1 ${isExtended || isLingering ? "text-amber-300" : ""}`}>
                        <Clock size={11} /> {elapsedMins}m
                      </span>
                    )}
                    <span className={isTokPaid ? "text-emerald-300 font-semibold" : isTokUnpaid ? "text-rose-300 font-semibold" : "text-amber-300 font-semibold"}>
                      {isTokPaid ? "Paid" : isTokUnpaid ? "Unpaid" : "No Bill"}
                    </span>
                  </p>
                </div>
                {isShared && !isReadOnly && (
                  <div className="flex shrink-0 items-center gap-1">
                    {!isTokBillGiven ? (
                      onGiveBillSingleParty && (
                        <button
                          type="button"
                          disabled={isPaused}
                          onClick={() => void onGiveBillSingleParty(token, tableId, tableName)}
                          className="inline-flex min-h-8 items-center justify-center gap-1 rounded-md bg-purple-600/85 hover:bg-purple-500 px-2 text-[11px] font-semibold text-white cursor-pointer disabled:opacity-45"
                        >
                          <Receipt size={11} /> Give bill
                        </button>
                      )
                    ) : (
                      <>
                        {onUpdatePaymentStatus && (
                          <button
                            type="button"
                            disabled={isPaused}
                            onClick={() => void onUpdatePaymentStatus(token.id, isTokPaid ? "unpaid" : "paid")}
                            className={`inline-flex min-h-8 items-center justify-center rounded-md px-2 text-[11px] font-semibold cursor-pointer disabled:opacity-45 ${
                              isTokPaid
                                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 hover:bg-emerald-500/30"
                                : "bg-indigo-500/25 text-indigo-200 border border-indigo-400/40 hover:bg-indigo-500/35"
                            }`}
                          >
                            {isTokPaid ? "Paid" : "Mark paid"}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isPaused}
                          aria-label={`Free party ${prefix}${token.token_number}`}
                          className={isTokPaid ? primaryClass : actionClass}
                          title={isTokPaid ? "Free this party" : "Bill must be paid before freeing"}
                          onClick={() => onFreeSingleParty(token, tableId, tableName)}
                        >
                          Free
                        </button>
                      </>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {!isReadOnly && (!isVacant || !isBlocked || skippedToken) && (
        <footer className="flex shrink-0 flex-wrap items-center gap-1.5 border-t border-white/10 p-2.5">
          {isVacant && !isBlocked && (
            <>
              <button type="button" disabled={isPaused} className={primaryClass} onClick={() => onAssignTable(table, isPreJoinedAllReady && preJoinedGroup ? effectiveCapacity : undefined)}>
                {isPreJoinedAllReady && preJoinedGroup ? `Assign customer (${effectiveCapacity}p)` : "Assign customer"}
              </button>
              <button type="button" disabled={isPaused} className={actionClass} onClick={() => onWalkIn(tableId)}>Walk-in</button>
              {bestMatch && (
                <button type="button" disabled={isPaused} className={actionClass}
                  onClick={() => { onSeatNext(tableId, effectiveCapacity, isPreJoinedAllReady ? preJoinedGroup : null); onClose(); }}>
                  Seat #{prefix}{bestMatch.token_number} ({getTokenPax(bestMatch)}p)
                </button>
              )}
              {!preJoinedGroup && vacantTables.length > 0 && (
                <button type="button" disabled={isPaused} className={actionClass}
                  onClick={() => { onJoinTable(null, tableId, tableName); onClose(); }}>
                  <Link2 size={13} /> Join neighbor
                </button>
              )}
              {preJoinedGroup && canEditLayout && onSplitJoinedGroup && (
                <button type="button" disabled={isPaused} className={actionClass}
                  onClick={() => { onSplitJoinedGroup(preJoinedGroup); onClose(); }}>
                  <Unlink size={13} /> Split joined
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
              {!hasAnyBillGiven ? (
                <button
                  type="button"
                  disabled={isPaused}
                  onClick={() => void onGiveBill?.(tableId)}
                  className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-md bg-purple-600 px-3 text-xs font-semibold text-white hover:bg-purple-500 disabled:opacity-45 cursor-pointer"
                >
                  <Receipt size={13} /> Give bill
                </button>
              ) : (
                <>
                  {isShared && onOpenPaymentPicker ? (
                    <button
                      type="button"
                      disabled={isPaused}
                      className={paidCount < tokens.length ? "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-md bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-45 cursor-pointer" : actionClass}
                      onClick={() => onOpenPaymentPicker(tableId, tableName, tokens)}
                    >
                      <CreditCard size={13} /> Mark paid ({paidCount}/{tokens.length})
                    </button>
                  ) : !isShared && primaryToken && onUpdatePaymentStatus ? (
                    <button
                      type="button"
                      disabled={isPaused}
                      className={primaryToken.payment_status === "paid" ? actionClass : "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-md bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-45 cursor-pointer"}
                      onClick={() => {
                        void onUpdatePaymentStatus(primaryToken.id, primaryToken.payment_status === "paid" ? "unpaid" : "paid");
                      }}
                    >
                      <CreditCard size={13} /> {primaryToken.payment_status === "paid" ? "Paid (Undo)" : "Mark paid"}
                    </button>
                  ) : null}
                  {isShared && unbilledCount > 0 && onGiveBill && (
                    <button
                      type="button"
                      disabled={isPaused}
                      onClick={() => void onGiveBill(tableId)}
                      className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-md bg-purple-600 px-2.5 text-xs font-semibold text-white hover:bg-purple-500 disabled:opacity-45 cursor-pointer"
                    >
                      <Receipt size={13} /> Give bill ({unbilledCount})
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isPaused}
                    className={isAllPaid ? primaryClass : actionClass}
                    title={isAllPaid ? "Clear table and mark available" : "Bill must be paid before freeing table"}
                    onClick={() => onFreeTable(tableId, tableName)}
                  >
                    <Check size={14} /> {isMerged ? "Free joined" : "Free table"}
                  </button>
                </>
              )}
              {isPartiallyOccupied && !isBlocked && (
                <>
                  <button
                    type="button"
                    disabled={isPaused}
                    onClick={() => onAssignTable(table)}
                    className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-md bg-teal-600 hover:bg-teal-500 px-2.5 text-xs font-semibold text-white disabled:opacity-45 cursor-pointer"
                  >
                    <Users size={13} /> Share customer (+{spareSeats}p)
                  </button>
                  <button
                    type="button"
                    disabled={isPaused}
                    onClick={() => onWalkIn(tableId)}
                    className={actionClass}
                  >
                    <UserPlus size={13} /> Walk-in (+{spareSeats}p)
                  </button>
                  {shareMatch && (
                    <button
                      type="button"
                      disabled={isPaused || isSharingMatch}
                      onClick={async () => {
                        if (onSeatWaitingParty) {
                          setIsSharingMatch(true);
                          try {
                            await onSeatWaitingParty(shareMatch, tableId, null);
                          } finally {
                            setIsSharingMatch(false);
                          }
                        } else {
                          onOpenAssignModal(shareMatch);
                        }
                      }}
                      className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-md border border-teal-400/45 bg-teal-500/20 hover:bg-teal-500/30 px-2.5 text-xs font-semibold text-teal-200 disabled:opacity-45 cursor-pointer"
                    >
                      Seat #{prefix}{shareMatch.token_number} ({getTokenPax(shareMatch)}p)
                    </button>
                  )}
                </>
              )}
              {isBoothTable && onToggleBenchFull && (isPartiallyOccupied || isBenchFull) && (
                <button
                  type="button"
                  disabled={isPaused}
                  onClick={() => onToggleBenchFull(tableId)}
                  className={
                    isBenchFull
                      ? "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-md border border-amber-400/45 bg-amber-500/20 hover:bg-amber-500/30 px-2.5 text-xs font-semibold text-amber-200 disabled:opacity-45 cursor-pointer"
                      : actionClass
                  }
                  title={isBenchFull ? "Reopen remaining bench seat(s) for sharing" : "Mark this booth full so no extra guest is suggested to share"}
                >
                  {isBenchFull ? <Unlock size={13} /> : <Lock size={13} />}
                  <span>{isBenchFull ? "Unlock bench" : "Mark bench full"}</span>
                </button>
              )}
              <button type="button" disabled={isPaused} className={actionClass}
                onClick={() => { onSkipTable(tableId); onClose(); }}>
                Skip
              </button>
              {vacantTables.length > 0 && !isShared && primaryToken && (
                <button type="button" disabled={isPaused} className={actionClass}
                  onClick={() => { onJoinTable(primaryToken, tableId, tableName); onClose(); }}>
                  <Link2 size={13} /> Join neighbor
                </button>
              )}
            </>
          )}
        </footer>
      )}
    </section>
  );
}
