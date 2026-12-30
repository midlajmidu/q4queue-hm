"use client";

import React from "react";
import {
  EnhancedTableConfig,
  TableLifecycleStatus,
  SmartSeatingMatch,
  LINGERING_THRESHOLD_MINS,
  resolveTableStatus,
  TABLE_STATUS_METADATA,
} from "@/types/dine";
import { ServingToken } from "@/types/api";
import { FloorRef, getFloorAbbreviation, resolveFloorFullName } from "./floorLabels";
import { assignGroupColors, getTokenKey, getTokenPax, PARTY_GROUP_COLORS } from "./hooks/use3DTableState";
import { formatMinutes } from "@/lib/time-utils";
import {
  Clock,
  Check,
  Link2,
  Users,
  CreditCard,
  UserPlus,
  Edit2,
  Lock,
  ClipboardList,
  Receipt,
  LogOut,
  Unlock,
  X,
} from "lucide-react";

const actionBase = "inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border px-2 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50";
const secondaryAction = `${actionBase} shrink-0 border-slate-200 text-slate-600 enabled:hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:enabled:hover:bg-slate-800`;
const iconAction = `${secondaryAction} w-9`;
const outlineAction = `${actionBase} min-w-0 flex-1 border-slate-200 text-indigo-700 enabled:hover:bg-indigo-50 dark:border-slate-700 dark:text-indigo-300 dark:enabled:hover:bg-indigo-950`;
const primaryAction = `${actionBase} min-w-0 flex-1 border-transparent bg-indigo-600 text-white enabled:hover:bg-indigo-700`;

export interface DineTableCardProps {
  table: EnhancedTableConfig;
  tokens?: ServingToken[];
  prefix?: string;
  match?: SmartSeatingMatch;
  elapsedMins?: number;
  isLoading?: boolean;
  isReadOnly?: boolean;
  isPaused?: boolean;
  canEditLayout?: boolean;
  groupTableIds?: number[];
  groupCapacity?: number;
  floors?: FloorRef[];
  tableShape?: "square" | "round" | "booth" | "banquet";
  extraChairs?: number;
  isBenchFull?: boolean;
  onToggleBenchFull?: (tableId: number) => void;
  onSeatMatch?: (tableId: number, waitingTokenId: string) => void;
  onSeatWalkIn?: (tableId: number) => void;
  onSeatParty?: (tableId: number) => void;
  onAssignParty?: (tableId: number) => void;
  onGiveBill?: (tableId: number) => void;
  onAdvanceStatus?: (tableId: number, nextStatus: TableLifecycleStatus) => void;
  onFreeTable?: (tableId: number, tableName: string) => void;
  onJoinTable?: (token: ServingToken, tableId: number, tableName: string) => void;
  onOpenCapacityEdit?: (table: EnhancedTableConfig, e: React.MouseEvent, focusField?: "name" | "capacity" | "section") => void;
  onUpdatePaymentStatus?: (tokenId: string, nextStatus: "pending" | "unpaid" | "paid") => void | Promise<void>;
  onOpenPaymentPicker?: (tableId: number, tableName: string, tokens: ServingToken[]) => void;
  sectionDisplayName?: string;
}

export default function DineTableCard({
  table,
  tokens = [],
  prefix = "",
  match,
  elapsedMins = 0,
  isLoading = false,
  isReadOnly = false,
  isPaused = false,
  canEditLayout = true,
  groupTableIds,
  groupCapacity,
  floors = [],
  tableShape,
  extraChairs = 0,
  isBenchFull = false,
  onToggleBenchFull,
  onSeatMatch,
  onSeatWalkIn,
  onSeatParty,
  onAssignParty,
  onGiveBill,
  onAdvanceStatus,
  onFreeTable,
  onJoinTable,
  onOpenCapacityEdit,
  onUpdatePaymentStatus,
  onOpenPaymentPicker,
  sectionDisplayName,
}: DineTableCardProps) {
  // 1. Resolve Effective Table Lifecycle Status
  const status: TableLifecycleStatus = resolveTableStatus(table, tokens);
  const meta = TABLE_STATUS_METADATA[status] || TABLE_STATUS_METADATA.available;

  // 2. Occupancy & Seating Computations
  const isOccupied = tokens.length > 0;
  const primaryToken = tokens[0] || null;
  const seatedPax = table.seatedPax !== undefined ? table.seatedPax : tokens.reduce((sum, t) => sum + getTokenPax(t), 0);
  const baseCapacity = groupCapacity && groupCapacity > 0 ? groupCapacity : table.capacity;
  const spareSeats = isBenchFull ? 0 : (table.spareSeats !== undefined ? table.spareSeats : Math.max(0, baseCapacity - seatedPax));
  const effectiveTableCapacity = Math.max(baseCapacity, seatedPax + spareSeats);
  const isShared = tokens.length > 1;
  const isPartiallyOccupied = !isBenchFull && seatedPax > 0 && spareSeats > 0;
  const isBoothTable = (tableShape ?? table.shape) === "booth";

  // Joined/Merged Table info (derived from groupTableIds or mergedWithTableIds)
  const mergedPeers = groupTableIds && groupTableIds.length > 1
    ? groupTableIds.filter((id) => id !== table.id)
    : (table.mergedWithTableIds || []);
  const isMerged = isOccupied && mergedPeers.length > 0;

  // 3. Dining Timer Thresholds (shared constant with 3D View)
  const isLingering = isOccupied && elapsedMins >= LINGERING_THRESHOLD_MINS;

  const tableName = table.name || `Table ${table.id}`;
  const isUnpaid = tokens.some((t) => t.payment_status === "unpaid");
  const unbilledTokens = tokens.filter((t) => !t.payment_status || t.payment_status === "pending");
  const hasUnbilled = unbilledTokens.length > 0;
  const isAllPaid = tokens.length > 0 && tokens.every((t) => t.payment_status === "paid");
  const hasAnyBilledOrPaid = tokens.some((t) => t.payment_status === "unpaid" || t.payment_status === "paid");
  const isPrimaryPaid = primaryToken?.payment_status === "paid";
  const paidCount = tokens.filter((token) => token.payment_status === "paid").length;
  const canEdit = canEditLayout && !isReadOnly;
  const seatDisabled = isLoading || isReadOnly || isPaused;
  const tokenColorMap = React.useMemo(() => assignGroupColors(tokens), [tokens]);

  const floor = sectionDisplayName || table.section;
  const floorName = resolveFloorFullName(floor, floors);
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
  const hasAddPartyAction = isPartiallyOccupied && Boolean(onAssignParty);
  const hasSeatedSecondaryAction = isShared
    ? hasAnyBilledOrPaid && Boolean(onOpenPaymentPicker)
    : Boolean(primaryToken && onJoinTable);
  const compactPrimaryIcon = hasAddPartyAction && (status === "check_dropped" || hasSeatedSecondaryAction)
    ? "shrink-0 @max-[15rem]:hidden"
    : "shrink-0";
  return (
    <article aria-label={tableName} className="flex min-h-[11.5rem] min-w-0 flex-col gap-[7px] rounded-xl border border-slate-200 bg-white p-4 transition-colors hover:border-slate-300 dark:border-slate-700/80 dark:bg-slate-900 dark:hover:border-slate-600 [&_button:enabled]:cursor-pointer [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-offset-2 [&_button:focus-visible]:outline-indigo-500">
      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          disabled={!canEdit}
          onClick={(e) => onOpenCapacityEdit?.(table, e, "capacity")}
          title={canEdit ? "Edit chair capacity" : undefined}
          aria-label={`${tableName}, ${table.capacity} seats${dining ? `, ${seatedPax} seated` : ""}`}
          className="grid -my-0.5 h-12 w-12 shrink-0 place-items-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 transition-colors enabled:hover:border-slate-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:enabled:hover:border-slate-500"
        >
          <span className={`font-semibold leading-6 tabular-nums ${table.capacity >= 100 ? "text-sm" : "text-lg"}`}>
            {table.capacity}
          </span>
        </button>
        <div className="min-w-0 flex-1">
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
          <div className="mt-1 flex min-w-0 items-center gap-2 text-xs leading-4 text-slate-500 dark:text-slate-400">
            <button type="button" disabled={!canEdit} onClick={(e) => onOpenCapacityEdit?.(table, e, "section")}
              title={canEdit ? `${floorName} — Edit zone` : floorName} className="min-w-0 truncate enabled:hover:text-indigo-600">
              {getFloorAbbreviation(floor, floors)}
            </button>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
            <button type="button" disabled={!canEdit} onClick={(e) => onOpenCapacityEdit?.(table, e, "capacity")}
              title={canEdit ? "Edit chair capacity" : undefined} className="min-w-0 truncate tabular-nums enabled:hover:text-indigo-600">
              {dining ? isShared ? `${seatedPax}/${effectiveTableCapacity} seated · ${tokens.length} parties` : `${seatedPax} of ${effectiveTableCapacity} seated` : `${table.capacity} ${table.capacity === 1 ? "seat" : "seats"}`}
            </button>
          </div>
        </div>
      </div>

      <div
        role="group"
        aria-label={isShared ? `${tableName}: ${tokens.length} seated parties and table details` : `${tableName} details`}
        className={`flex min-h-0 min-w-0 flex-1 flex-col gap-1 rounded-lg bg-slate-100 px-2.5 dark:bg-slate-700/60 ${isShared ? "py-px" : "py-2"} ${dining ? "" : "justify-center"}`}
      >
        <div className="flex shrink-0 flex-wrap items-center gap-2 text-xs text-slate-600 empty:hidden dark:text-slate-400">
          {isMerged && (
            <span className="inline-flex min-w-0 max-w-full items-center gap-1">
              <Link2 size={12} className="shrink-0" />
              <span className="break-words">{mergedPeers.map((id) => `T${id}`).join(", ")}</span>
            </span>
          )}
          {isOccupied && extraChairs > 0 && (
            <span
              title={isBoothTable ? `${extraChairs} flex guest(s) on booth bench` : `${extraChairs} extra chair(s) added`}
              className="inline-flex items-center gap-0.5 text-[11px] font-bold px-1.5 py-0.5 rounded bg-amber-100/90 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 shrink-0"
            >
              {baseCapacity}+{extraChairs}p
            </span>
          )}
          {isOccupied && isBenchFull && (
            <span className="inline-flex items-center gap-0.5 text-[11px] font-bold px-1.5 py-0.5 rounded bg-amber-100/90 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 shrink-0">
              <Lock size={8.5} /> Full
            </span>
          )}
          {isOccupied && isBoothTable && onToggleBenchFull && (isPartiallyOccupied || isBenchFull) && !isReadOnly && (
            <button
              type="button"
              onClick={() => onToggleBenchFull(table.id)}
              disabled={isLoading || isReadOnly || isPaused}
              title={isBenchFull ? "Reopen remaining bench seats for sharing" : "Mark booth full so no extra party is matched"}
              className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                isBenchFull
                  ? "bg-amber-100 text-amber-800 hover:bg-amber-200 dark:bg-amber-950/80 dark:text-amber-300"
                  : "text-slate-500 hover:text-amber-700 hover:bg-amber-50 dark:text-slate-400 dark:hover:bg-amber-950/60"
              }`}
            >
              {isBenchFull ? <Unlock size={9} /> : <Lock size={9} />}
              <span>{isBenchFull ? "Unlock" : "Full"}</span>
            </button>
          )}
        </div>

        <div className={`flex min-w-0 shrink-0 flex-col text-xs text-slate-600 empty:hidden dark:text-slate-400 ${isShared ? "gap-0" : "gap-1"}`}>
          {status === "available" && !match && (
            <div className="flex min-w-0 flex-col gap-1">
              <div className="flex items-center justify-between gap-2 tabular-nums">
                <span className="text-slate-500 dark:text-slate-400">0 seated</span>
                <span className="font-medium text-emerald-700 dark:text-emerald-400">
                  {table.capacity} {table.capacity === 1 ? "seat" : "seats"} available
                </span>
              </div>
              <div aria-hidden="true" className="h-1 rounded-full bg-emerald-200 dark:bg-emerald-700" />
            </div>
          )}
          {status === "available" && match && (
            <div className="flex min-w-0 flex-col gap-1">
              <div className="flex items-center justify-between gap-2 text-[11px] leading-3">
                <span className="text-slate-500 dark:text-slate-400">Next in line</span>
                <span className="shrink-0 tabular-nums">{match.pax} {match.pax === 1 ? "guest" : "guests"}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="max-w-[45%] truncate font-mono text-indigo-700 dark:text-indigo-300">#{prefix}{match.tokenNumber}</span>
                <span className="truncate font-medium text-slate-900 dark:text-slate-100">{match.customerName || "Guest"}</span>
              </div>
            </div>
          )}
          {dining && (
            <>
              <div className={`divide-y divide-slate-200/80 empty:hidden dark:divide-slate-600/50 ${isShared ? "grid grid-cols-[fit-content(3.75rem)_minmax(0,1fr)_max-content_2.5rem] gap-x-1" : ""}`}>
                {tokens.map((token) => {
                  const tokenLabel = `#${prefix}${token.token_number}`;
                  const customerName = token.customer_name || "Guest";
                  const useFullWidthName = isShared && (customerName.length > 16 || tokenLabel.length > 7);
                  const tokenDisplay = (
                    <span className={`flex min-w-0 gap-1 ${isShared ? "items-start" : "max-w-[40%] items-center"} ${useFullWidthName ? "flex-1" : ""}`}>
                      {isShared && (
                        <span aria-hidden="true" className="mt-[5px] size-1.5 shrink-0 rounded-full" style={{ backgroundColor: tokenColorMap[getTokenKey(token)] || PARTY_GROUP_COLORS[0] }} />
                      )}
                      <span className={`min-w-0 font-mono font-medium text-indigo-700 dark:text-indigo-300 ${isShared ? "whitespace-normal break-all" : "truncate"}`} title={tokenLabel}>
                        {tokenLabel}
                      </span>
                    </span>
                  );
                  const nameDisplay = (
                    <span className={`min-w-0 flex-1 text-[13px] leading-4 font-medium text-slate-900 dark:text-slate-100 ${isShared ? "whitespace-normal [overflow-wrap:anywhere]" : "truncate"}`} title={customerName}>
                      {customerName}
                    </span>
                  );
                  const paxDisplay = (
                    <span className="inline-flex min-w-0 shrink-0 items-center justify-end gap-0.5 tabular-nums" title={`${getTokenPax(token)} guests`}>
                      <Users size={12} className="shrink-0" />
                      <span className="truncate">{getTokenPax(token)}</span>
                    </span>
                  );
                  const paymentDisplay = isShared && (
                    <span className={`w-10 shrink-0 truncate text-right text-[11px] font-medium ${token.payment_status === "paid" ? "text-teal-700 dark:text-teal-300" : token.payment_status === "unpaid" ? "text-amber-700 dark:text-amber-300" : "text-slate-500 dark:text-slate-400"}`}>
                      {token.payment_status === "paid" ? "Paid" : token.payment_status === "unpaid" ? "Unpaid" : "No bill"}
                    </span>
                  );

                  if (useFullWidthName) {
                    return (
                      <div key={getTokenKey(token)} className="col-span-full flex min-w-0 flex-col py-px leading-4">
                        <div className="flex min-w-0 items-start gap-1">
                          {tokenDisplay}
                          {paxDisplay}
                          {paymentDisplay}
                        </div>
                        <div className="min-w-0 pl-2.5">{nameDisplay}</div>
                      </div>
                    );
                  }

                  return (
                    <div
                      key={getTokenKey(token)}
                      className={`leading-4 ${isShared
                        ? "col-span-full grid min-h-[18px] grid-cols-subgrid items-start pt-px"
                        : "flex h-4 items-center gap-1.5"}`}
                    >
                      {tokenDisplay}
                      {nameDisplay}
                      {paxDisplay}
                      {paymentDisplay}
                    </div>
                  );
                })}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 tabular-nums empty:hidden">
                {isOccupied && (
                  <span className={`inline-flex items-center gap-1 ${isLingering ? "text-rose-700 dark:text-rose-400" : ""}`}>
                    <Clock size={12} />
                    {formatMinutes(elapsedMins)}
                    {isLingering && " · Time limit reached"}
                  </span>
                )}
                {isOccupied && (
                  <span className={`font-medium ${spareSeats > 0 ? "text-emerald-700 dark:text-emerald-400" : "text-slate-500 dark:text-slate-400"}`}>
                    {spareSeats > 0 ? `${spareSeats} ${spareSeats === 1 ? "seat" : "seats"} open` : "Full"}
                  </span>
                )}
                {isShared && hasAnyBilledOrPaid && <span>{paidCount}/{tokens.length} paid</span>}
                {table.serverName && <span className="truncate" title={table.serverName}>Server: {table.serverName}</span>}
              </div>
            </>
          )}
          {status === "held" && <p>Awaiting arrival · 5 min grace period</p>}
          {status === "blocked" && <p>Unavailable for seating</p>}
        </div>
      </div>

      <div className="@container mt-auto shrink-0">
        {/* Actions for Available Table */}
        {status === "available" && (
          <div className="flex items-center gap-2">
            {match ? (
              <>
                <button
                  type="button"
                  onClick={() => onSeatMatch?.(table.id, match.waitingTokenId)}
                  disabled={seatDisabled}
                  className={primaryAction}
                >
                  <Check size={15} strokeWidth={2.5} className="shrink-0" />
                  <span className="truncate">
                    Seat #{prefix}{match.tokenNumber} ({match.pax}p)
                  </span>
                </button>

                {(onAssignParty || onSeatParty) && (
                  <button
                    type="button"
                    onClick={() => onAssignParty ? onAssignParty(table.id) : onSeatParty?.(table.id)}
                    disabled={seatDisabled}
                    title="Browse waitlist to seat a different party"
                    className={iconAction}
                  >
                    <ClipboardList size={15} />
                  </button>
                )}
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => onAssignParty ? onAssignParty(table.id) : onSeatParty ? onSeatParty(table.id) : onSeatWalkIn?.(table.id)}
                  disabled={seatDisabled}
                  className={outlineAction}
                >
                  <Users size={14} className="shrink-0" />
                  <span className="truncate">Assign Customer</span>
                </button>

                {onSeatWalkIn && (
                  <button
                    type="button"
                    onClick={() => onSeatWalkIn(table.id)}
                    disabled={seatDisabled}
                    title="Seat Walk-in without Waitlist"
                    className={iconAction}
                  >
                    <UserPlus size={15} />
                  </button>
                )}
              </>
            )}
          </div>
        )}

        {/* Actions for Seated Table (Give Bill first before Mark Paid & Free Table) */}
        {status === "seated" && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => (onGiveBill ? onGiveBill(table.id) : onAdvanceStatus?.(table.id, "check_dropped"))}
              disabled={isLoading || isReadOnly || !hasUnbilled}
              title="Mark bill given / guest settling payment"
              className={primaryAction}
            >
              <Receipt size={14} className={compactPrimaryIcon} />
              <span className="truncate">
                {isShared && hasAnyBilledOrPaid && hasUnbilled
                  ? `Give Bill (${unbilledTokens.length})`
                  : "Give Bill"}
              </span>
            </button>

            {!isShared && primaryToken && onJoinTable && (
              <button
                type="button"
                onClick={() => onJoinTable(primaryToken, table.id, tableName)}
                disabled={seatDisabled}
                title="Join another vacant table to this party"
                className={secondaryAction}
              >
                <Link2 size={14} />
                <span>Join</span>
              </button>
            )}

            {isShared && hasAnyBilledOrPaid && onOpenPaymentPicker && (
              <button
                type="button"
                onClick={() => onOpenPaymentPicker(table.id, tableName, tokens)}
                disabled={isLoading || isReadOnly}
                title="Manage payment status for billed parties"
                className={secondaryAction}
              >
                <CreditCard size={14} />
                <span>{paidCount}/{tokens.length}</span>
              </button>
            )}

            {isPartiallyOccupied && onAssignParty && (
              <button
                type="button"
                onClick={() => onAssignParty(table.id)}
                disabled={seatDisabled}
                title={`Seat another party in the ${spareSeats} remaining open seats`}
                className={secondaryAction}
              >
                <UserPlus size={14} />
                <span>+{spareSeats}p</span>
              </button>
            )}
          </div>
        )}

        {/* Actions for Check Dropped Table */}
        {status === "check_dropped" && (
          <div className="flex items-center gap-2">
            {isShared && hasUnbilled ? (
              <button
                type="button"
                onClick={() => (onGiveBill ? onGiveBill(table.id) : onAdvanceStatus?.(table.id, "check_dropped"))}
                disabled={isLoading || isReadOnly}
                title="Drop bill for remaining unbilled parties"
                className={primaryAction}
              >
                <Receipt size={14} className={compactPrimaryIcon} />
                <span className="truncate">Give Bill ({unbilledTokens.length})</span>
              </button>
            ) : isShared && onOpenPaymentPicker && !isAllPaid ? (
              <button
                type="button"
                onClick={() => onOpenPaymentPicker(table.id, tableName, tokens)}
                disabled={isLoading || isReadOnly}
                title="Select which party has paid the bill"
                className={primaryAction}
              >
                <CreditCard size={14} className={compactPrimaryIcon} />
                <span className="truncate">Mark Paid ({paidCount}/{tokens.length})</span>
              </button>
            ) : isAllPaid ? (
              <button
                type="button"
                onClick={() => onFreeTable ? onFreeTable(table.id, tableName) : onAdvanceStatus?.(table.id, "available")}
                disabled={isLoading || isReadOnly}
                title={isShared ? "Select departing party or clear table" : "Guests departed — clear table and mark available"}
                className={primaryAction}
              >
                <LogOut size={14} className={compactPrimaryIcon} />
                <span className="truncate">{isMerged ? "Clear Joined" : "Clear Table"}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  if (primaryToken?.id) {
                    onUpdatePaymentStatus?.(primaryToken.id, "paid");
                  }
                }}
                disabled={isLoading || isReadOnly || !primaryToken?.id}
                title="Mark bill as paid"
                className={primaryAction}
              >
                <CreditCard size={14} className={compactPrimaryIcon} />
                <span className="truncate">Mark Paid</span>
              </button>
            )}

            {isPartiallyOccupied && onAssignParty && (
              <button
                type="button"
                onClick={() => onAssignParty(table.id)}
                disabled={seatDisabled}
                title={`Seat another party in the ${spareSeats} remaining open seats`}
                className={secondaryAction}
              >
                <UserPlus size={14} />
                <span>+{spareSeats}p</span>
              </button>
            )}

            {isShared && onOpenPaymentPicker && isAllPaid ? (
              <button
                type="button"
                onClick={() => onOpenPaymentPicker(table.id, tableName, tokens)}
                disabled={isLoading || isReadOnly}
                title="Manage per-party payment status"
                className={iconAction}
              >
                <Check size={15} strokeWidth={2.5} />
              </button>
            ) : !isShared && primaryToken?.id && isPrimaryPaid ? (
              <button
                type="button"
                onClick={() => onUpdatePaymentStatus?.(primaryToken.id, "unpaid")}
                disabled={isLoading || isReadOnly}
                title="Payment settled — click to revert to Unpaid if needed"
                className={iconAction}
              >
                <Check size={15} strokeWidth={2.5} />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onFreeTable ? onFreeTable(table.id, tableName) : onAdvanceStatus?.(table.id, "available")}
                disabled={isLoading || isReadOnly}
                title={isAllPaid ? "Clear table and mark available" : "Bill must be paid before freeing table"}
                className={iconAction}
              >
                <LogOut size={15} />
              </button>
            )}
          </div>
        )}

        {/* Actions for Held Table */}
        {status === "held" && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (table.heldForTokenId && onSeatMatch) {
                  onSeatMatch(table.id, table.heldForTokenId);
                } else if (onAssignParty) {
                  onAssignParty(table.id);
                } else {
                  onSeatParty?.(table.id);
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
