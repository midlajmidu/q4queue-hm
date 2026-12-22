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
  Utensils,
  Sparkles,
  Link2,
  Users,
  CreditCard,
  UserPlus,
  RefreshCw,
  Edit2,
  Lock,
  ClipboardList,
  Receipt,
  LogOut,
  Unlock,
  X,
} from "lucide-react";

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
  const isPrimaryUnpaid = primaryToken?.payment_status === "unpaid";
  const canEdit = canEditLayout && !isReadOnly;
  const seatDisabled = isLoading || isReadOnly || isPaused;
  const tokenColorMap = React.useMemo(() => assignGroupColors(tokens), [tokens]);

  return (
    <div
      className={`group relative flex flex-col justify-between rounded-xl p-3 transition-all duration-150 min-h-[150px] h-full border border-l-[3px] overflow-hidden ${status === "available"
          ? "bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-800 border-l-emerald-500 hover:border-emerald-300/80 dark:hover:border-emerald-700/60"
          : status === "seated"
            ? isLingering
              ? "bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-800 border-l-rose-400 hover:border-slate-300 dark:hover:border-slate-700"
              : "bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-800 border-l-[#513BFA] hover:border-slate-300 dark:hover:border-slate-700"
            : status === "check_dropped"
              ? !isAllPaid
                ? "bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-800 border-l-rose-500 hover:border-rose-300/80 dark:hover:border-rose-800/60"
                : "bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-800 border-l-purple-500 hover:border-purple-300/80 dark:hover:border-purple-800/60"
              : status === "held"
                ? "bg-amber-50/25 dark:bg-amber-950/15 border-amber-200/80 dark:border-amber-800/60 border-l-amber-400"
                : "bg-slate-50/80 dark:bg-slate-800/40 border-slate-200/80 dark:border-slate-700 border-l-slate-400"
        }`}
    >
      {/* ========================================================================= */}
      {/* 1. COMPACT CARD HEADER                                                    */}
      {/* ========================================================================= */}
      <div>
        <div className="flex items-center justify-between gap-1.5 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            {/* Table Name (click to rename; edit icon reveals on hover) */}
            <button
              type="button"
              onClick={(e) => onOpenCapacityEdit?.(table, e, "name")}
              disabled={!canEdit}
              title={canEdit ? "Click to edit table name" : undefined}
              className="group/name inline-flex items-center gap-1 text-[12.5px] font-bold text-slate-900 dark:text-white tracking-tight truncate hover:text-[#513BFA] dark:hover:text-indigo-400 transition-colors cursor-pointer disabled:cursor-default disabled:hover:text-slate-900 dark:disabled:hover:text-white text-left shrink min-w-0"
            >
              <span className="truncate">{tableName}</span>
              {canEdit && (
                <Edit2
                  size={9.5}
                  className="opacity-0 group-hover:opacity-60 group-hover/name:opacity-100 text-slate-400 group-hover/name:text-[#513BFA] transition-opacity shrink-0"
                />
              )}
            </button>

            {/* Capacity (subtle inline tag, click to edit) */}
            <button
              type="button"
              onClick={(e) => onOpenCapacityEdit?.(table, e, "capacity")}
              disabled={!canEdit}
              title={canEdit ? "Edit chair capacity" : undefined}
              className="inline-flex items-center gap-0.5 text-[10.5px] font-semibold px-1.5 py-0.2 rounded bg-slate-100/90 dark:bg-slate-800 text-slate-500 dark:text-slate-400 hover:bg-[#F0EEFF] hover:text-[#513BFA] dark:hover:bg-slate-700 disabled:cursor-default disabled:hover:bg-slate-100/90 disabled:hover:text-slate-500 transition-colors cursor-pointer shrink-0"
            >
              <span>{table.capacity}p</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {/* Minimal Status Indicator */}
            {status === "available" && (
              <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                <span>Ready</span>
              </span>
            )}

            {status === "check_dropped" && (
              !isAllPaid ? (
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-rose-600 dark:text-rose-400">
                  <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                  <span>{isUnpaid ? "Settling" : "Pending"}</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-purple-600 dark:text-purple-400">
                  <span className="w-1.5 h-1.5 rounded-full bg-purple-500" />
                  <span>Settling</span>
                </span>
              )
            )}

            {status === "held" && (
              <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                <Clock size={10} />
                <span>Held</span>
              </span>
            )}

            {status === "blocked" && (
              <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                <Lock size={9.5} />
                <span>Blocked</span>
              </span>
            )}
          </div>
        </div>

        {/* Subtle Meta Row: Floor Code + Optional Badges & Join */}
        <div className="flex items-center justify-between gap-1.5 min-w-0 mt-0.5 mb-2">
          <div className="flex items-center gap-1 min-w-0">
            <button
              type="button"
              onClick={(e) => onOpenCapacityEdit?.(table, e, "section")}
              disabled={!canEdit}
              title={canEdit ? `${resolveFloorFullName(sectionDisplayName || table.section, floors)} — Click to edit table zone or chairs` : resolveFloorFullName(sectionDisplayName || table.section, floors)}
              className="text-[10px] font-medium text-slate-400 dark:text-slate-500 hover:text-[#513BFA] dark:hover:text-slate-300 disabled:cursor-default transition-colors cursor-pointer truncate flex items-center gap-0.5"
            >
              <span>{getFloorAbbreviation(sectionDisplayName || table.section, floors)}</span>
              {canEdit && <Edit2 size={8} className="opacity-0 group-hover:opacity-60 shrink-0" />}
            </button>

            {isMerged && (
              <span className="inline-flex items-center gap-0.5 text-[9.5px] font-semibold px-1.5 py-0.2 rounded bg-indigo-50/90 dark:bg-indigo-950/70 text-[#513BFA] dark:text-indigo-300 shrink-0">
                <Link2 size={9} /> +{mergedPeers.map((id) => `T${id}`).join(", ")}
              </span>
            )}

            {isShared && (
              <span className="inline-flex items-center gap-0.5 text-[9.5px] font-semibold px-1.5 py-0.2 rounded bg-teal-50/90 dark:bg-teal-950/70 text-teal-700 dark:text-teal-300 shrink-0">
                {seatedPax}/{effectiveTableCapacity}p
              </span>
            )}
            {isOccupied && extraChairs > 0 && (
              <span
                title={isBoothTable ? `${extraChairs} flex guest(s) on booth bench` : `${extraChairs} extra chair(s) added`}
                className="inline-flex items-center gap-0.5 text-[9.5px] font-bold px-1.5 py-0.2 rounded bg-amber-100/90 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 shrink-0"
              >
                {baseCapacity}+{extraChairs}p
              </span>
            )}
            {isOccupied && isBenchFull && (
              <span className="inline-flex items-center gap-0.5 text-[9.5px] font-bold px-1.5 py-0.2 rounded bg-amber-100/90 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 shrink-0">
                <Lock size={8.5} /> Full
              </span>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {isOccupied && isBoothTable && onToggleBenchFull && (isPartiallyOccupied || isBenchFull) && !isReadOnly && (
              <button
                type="button"
                onClick={() => onToggleBenchFull(table.id)}
                disabled={isLoading || isReadOnly || isPaused}
                title={isBenchFull ? "Reopen remaining bench seats for sharing" : "Mark booth full so no extra party is matched"}
                className={`inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[9.5px] font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                  isBenchFull
                    ? "bg-amber-100 text-amber-800 hover:bg-amber-200 dark:bg-amber-950/80 dark:text-amber-300"
                    : "text-slate-500 hover:text-amber-700 hover:bg-amber-50 dark:text-slate-400 dark:hover:bg-amber-950/60"
                }`}
              >
                {isBenchFull ? <Unlock size={9} /> : <Lock size={9} />}
                <span>{isBenchFull ? "Unlock" : "Full"}</span>
              </button>
            )}
            {status === "seated" && !isShared && primaryToken && onJoinTable && (
              <button
                type="button"
                onClick={() => onJoinTable(primaryToken, table.id, tableName)}
                disabled={seatDisabled}
                title="Join another vacant table to this party"
                className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[10px] font-semibold text-slate-500 hover:text-[#513BFA] hover:bg-[#F0EEFF] dark:text-slate-400 dark:hover:bg-indigo-950/60 dark:hover:text-indigo-300 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer shrink-0"
              >
                <Link2 size={10} />
                <span>Join</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 2. COMPACT CARD BODY                                                      */}
      {/* ========================================================================= */}
      <div className="flex-1 flex flex-col justify-center my-0.5">
        {/* State A: Available Table */}
        {status === "available" && (
          <div className="py-0.5">
            {match ? (
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-7 h-7 rounded-full bg-emerald-50 dark:bg-emerald-950/70 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                    <Users size={13} strokeWidth={2.2} />
                  </div>
                  <div className="flex flex-col min-w-0">
                    <div className="flex items-center gap-1 min-w-0">
                      <span className="font-mono font-bold text-[11.5px] text-emerald-600 dark:text-emerald-400 shrink-0">
                        #{prefix}{match.tokenNumber}
                      </span>
                      <span className="font-semibold text-[11.5px] text-slate-800 dark:text-slate-100 truncate capitalize">
                        {match.customerName || "Guest"}
                      </span>
                    </div>
                    <span className="text-[10.5px] text-slate-500 dark:text-slate-400 leading-tight">
                      {match.pax} Pax
                    </span>
                  </div>
                </div>

                <span className="shrink-0 text-[9.5px] font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50/80 dark:bg-emerald-950/50 px-1.5 py-0.5 rounded-md">
                  Next in line
                </span>
              </div>
            ) : (
              <div className="flex items-center gap-2 py-1 text-slate-400 dark:text-slate-500">
                <div className="w-7 h-7 rounded-lg bg-slate-50 dark:bg-slate-800/70 flex items-center justify-center shrink-0">
                  <Utensils size={13} />
                </div>
                <div className="min-w-0">
                  <span className="block text-[11.5px] font-semibold text-slate-600 dark:text-slate-300 leading-tight">
                    Clean & Ready
                  </span>
                  <span className="block text-[10px] text-slate-400 dark:text-slate-500 leading-tight mt-0.5">
                    Seats up to {table.capacity} guests
                  </span>
                </div>
              </div>
            )}
          </div>
        )}

        {/* State B: Seated Table */}
        {status === "seated" && primaryToken && (
          <div className="flex flex-col gap-1 py-0.5">
            {isShared ? (
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-[9.5px] font-bold text-[#513BFA] dark:text-indigo-300 uppercase tracking-wider">
                    Shared ({tokens.length} · {seatedPax}/{effectiveTableCapacity}p)
                  </span>
                  {isPartiallyOccupied && (
                    <span className="text-teal-600 dark:text-teal-400 font-semibold text-[10px] shrink-0">
                      +{spareSeats} left
                    </span>
                  )}
                </div>
                <div className="space-y-0.5 max-h-[60px] overflow-y-auto pr-0.5">
                  {tokens.map((tok) => {
                    const partyColor = tokenColorMap[getTokenKey(tok)] || PARTY_GROUP_COLORS[0];
                    return (
                    <div
                      key={tok.id || tok.token_number}
                      className="flex items-center justify-between gap-1 px-1.5 py-0.5 rounded-md bg-slate-50/90 dark:bg-slate-800/60 text-[10.5px]"
                    >
                      <div className="flex items-center gap-1 min-w-0">
                        <span
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                          style={{ backgroundColor: partyColor }}
                          aria-hidden="true"
                        />
                        <span className="font-mono font-bold text-[#513BFA] dark:text-indigo-400 shrink-0">
                          #{prefix}{tok.token_number}
                        </span>
                        <span className="font-semibold text-slate-700 dark:text-slate-100 truncate">
                          {tok.customer_name || "Guest"}
                        </span>
                        <span className="text-slate-400 shrink-0">
                          · {getTokenPax(tok)}p
                        </span>
                      </div>
                      <span
                        className={`text-[9px] font-semibold shrink-0 ${
                          tok.payment_status === "paid"
                            ? "text-emerald-600 dark:text-emerald-400"
                            : tok.payment_status === "unpaid"
                              ? "text-rose-600 dark:text-rose-400"
                              : "text-amber-600 dark:text-amber-400"
                        }`}
                      >
                        {tok.payment_status === "paid" ? "Paid" : tok.payment_status === "unpaid" ? "Unpaid" : "No bill"}
                      </span>
                    </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-7 h-7 rounded-full bg-[#F0EEFF] dark:bg-indigo-950/70 text-[#513BFA] dark:text-indigo-400 flex items-center justify-center shrink-0">
                    <Users size={13} strokeWidth={2.2} />
                  </div>
                  <div className="flex flex-col min-w-0">
                    <div className="flex items-center gap-1 min-w-0">
                      <span className="font-mono font-bold text-[11.5px] text-[#513BFA] dark:text-indigo-400 shrink-0">
                        #{prefix}{primaryToken.token_number}
                      </span>
                      <span className="font-semibold text-[11.5px] text-slate-800 dark:text-slate-100 truncate capitalize">
                        {primaryToken.customer_name || "Guest"}
                      </span>
                    </div>
                    <span className="text-[10.5px] text-slate-500 dark:text-slate-400 leading-tight">
                      {seatedPax} Pax
                    </span>
                  </div>
                </div>

                {isPartiallyOccupied && (
                  <span className="text-teal-600 dark:text-teal-400 font-semibold text-[10px] shrink-0">
                    +{spareSeats} left
                  </span>
                )}
              </div>
            )}

            {table.serverName && (
              <div className="text-[9.5px] text-slate-400 dark:text-slate-500 pl-0.5">
                Server: {table.serverName}
              </div>
            )}

            {isLingering && (
              <div
                title={`Seated for ${formatMinutes(elapsedMins)} (${formatMinutes(Math.max(1, elapsedMins - LINGERING_THRESHOLD_MINS))} past the ${formatMinutes(LINGERING_THRESHOLD_MINS)} target)`}
                className="flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-50/90 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 w-fit"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0" />
                <span className="text-[10px] font-semibold tracking-tight">
                  {formatMinutes(Math.max(1, elapsedMins - LINGERING_THRESHOLD_MINS))} past time limit
                </span>
              </div>
            )}
          </div>
        )}

        {/* State C: Check Dropped (Bill Presented) */}
        {status === "check_dropped" && (
          <div className="flex flex-col gap-1 py-0.5">
            {primaryToken ? (
              isShared ? (
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-[9.5px] font-bold text-purple-700 dark:text-purple-300 uppercase tracking-wider">
                      Shared ({tokens.filter(t => t.payment_status === "paid").length}/{tokens.length} Paid)
                    </span>
                    {isPartiallyOccupied && (
                      <span className="text-teal-600 dark:text-teal-400 font-semibold text-[10px] shrink-0">
                        +{spareSeats} left
                      </span>
                    )}
                  </div>
                  <div className="space-y-0.5 max-h-[60px] overflow-y-auto pr-0.5">
                    {tokens.map((tok) => {
                      const partyColor = tokenColorMap[getTokenKey(tok)] || PARTY_GROUP_COLORS[0];
                      return (
                      <div
                        key={tok.id || tok.token_number}
                        className="flex items-center justify-between gap-1 px-1.5 py-0.5 rounded-md bg-slate-50/90 dark:bg-slate-800/60 text-[10.5px]"
                      >
                        <div className="flex items-center gap-1 min-w-0">
                          <span
                            className="w-1.5 h-1.5 rounded-full shrink-0"
                            style={{ backgroundColor: partyColor }}
                            aria-hidden="true"
                          />
                          <span className="font-mono font-bold text-[#513BFA] dark:text-indigo-400 shrink-0">
                            #{prefix}{tok.token_number}
                          </span>
                          <span className="font-semibold text-slate-700 dark:text-slate-100 truncate">
                            {tok.customer_name || "Guest"}
                          </span>
                          <span className="text-slate-400 shrink-0">
                            · {getTokenPax(tok)}p
                          </span>
                        </div>
                        <span
                          className={`text-[9px] font-semibold shrink-0 ${
                            tok.payment_status === "paid"
                              ? "text-emerald-600 dark:text-emerald-400"
                              : tok.payment_status === "unpaid"
                                ? "text-rose-600 dark:text-rose-400"
                                : "text-amber-600 dark:text-amber-400"
                          }`}
                        >
                          {tok.payment_status === "paid" ? "Bill paid" : tok.payment_status === "unpaid" ? "Unpaid" : "No bill"}
                        </span>
                      </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <div
                        className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
                          isPrimaryUnpaid
                            ? "bg-rose-50 dark:bg-rose-950/70 text-rose-600 dark:text-rose-400"
                            : isPrimaryPaid
                              ? "bg-purple-50 dark:bg-purple-950/70 text-purple-600 dark:text-purple-400"
                              : "bg-amber-50 dark:bg-amber-950/70 text-amber-600 dark:text-amber-400"
                        }`}
                      >
                        <Users size={13} strokeWidth={2.2} />
                      </div>
                      <div className="flex flex-col min-w-0">
                        <div className="flex items-center gap-1 min-w-0">
                          <span
                            className={`font-mono font-bold text-[11.5px] shrink-0 ${
                              isPrimaryUnpaid
                                ? "text-rose-600 dark:text-rose-400"
                                : isPrimaryPaid
                                  ? "text-purple-600 dark:text-purple-400"
                                  : "text-amber-600 dark:text-amber-400"
                            }`}
                          >
                            #{prefix}{primaryToken.token_number}
                          </span>
                          <span className="font-semibold text-[11.5px] text-slate-800 dark:text-slate-100 truncate capitalize">
                            {primaryToken.customer_name || "Guest"}
                          </span>
                        </div>
                        <span className="text-[10.5px] text-slate-500 dark:text-slate-400 leading-tight">
                          {seatedPax} Pax
                        </span>
                      </div>
                    </div>

                    <div className="shrink-0 text-right">
                      {isPrimaryPaid ? (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                          <Check size={10.5} strokeWidth={2.5} />
                          <span>Bill paid</span>
                        </span>
                      ) : isPrimaryUnpaid ? (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-rose-600 dark:text-rose-400">
                          <Receipt size={10.5} />
                          <span>Unpaid</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                          <Clock size={10.5} />
                          <span>No bill</span>
                        </span>
                      )}
                    </div>
                  </div>

                  {isLingering && (
                    <div
                      title={`Seated for ${formatMinutes(elapsedMins)} (${formatMinutes(Math.max(1, elapsedMins - LINGERING_THRESHOLD_MINS))} past the ${formatMinutes(LINGERING_THRESHOLD_MINS)} target)`}
                      className="flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-50/90 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 w-fit"
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0" />
                      <span className="text-[10px] font-semibold tracking-tight">
                        {formatMinutes(Math.max(1, elapsedMins - LINGERING_THRESHOLD_MINS))} past time limit
                      </span>
                    </div>
                  )}

                  {table.serverName && (
                    <div className="text-[9.5px] text-slate-400 dark:text-slate-500 pl-0.5">
                      Server: {table.serverName}
                    </div>
                  )}
                </>
              )
            ) : (
              <div className="py-1.5 text-center text-[11px] text-slate-400 font-medium">
                Settling
              </div>
            )}
          </div>
        )}

        {/* State E: Held */}
        {status === "held" && (
          <div className="py-1.5 px-2.5 rounded-lg bg-amber-50/70 dark:bg-amber-950/30 text-center">
            <span className="text-[11px] font-semibold text-amber-800 dark:text-amber-300 block">
              Paged Party Hold
            </span>
            <span className="text-[9.5px] text-amber-700/80 dark:text-amber-400/80">
              Held for arriving party (5m grace window)
            </span>
          </div>
        )}

        {/* State F: Blocked */}
        {status === "blocked" && (
          <div className="py-1.5 text-center text-[11px] text-slate-500 dark:text-slate-400 font-medium">
            Table blocked or reserved for private event
          </div>
        )}
      </div>

      {/* ========================================================================= */}
      {/* 3. COMPACT CARD FOOTER ACTIONS (Symmetric 32px baseline)                  */}
      {/* ========================================================================= */}
      <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800/80 flex items-center gap-1.5">
        {/* Actions for Available Table */}
        {status === "available" && (
          <div className="flex items-center gap-1.5 w-full">
            {match ? (
              <>
                <button
                  type="button"
                  onClick={() => onSeatMatch?.(table.id, match.waitingTokenId)}
                  disabled={seatDisabled}
                  className="flex-1 h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold text-[11.5px] flex items-center justify-center gap-1 transition-all cursor-pointer truncate"
                >
                  <Check size={13} strokeWidth={2.5} className="shrink-0" />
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
                    className="shrink-0 w-8 h-8 rounded-lg bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50 disabled:cursor-not-allowed border border-slate-200/70 dark:border-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <ClipboardList size={13} />
                  </button>
                )}
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => onAssignParty ? onAssignParty(table.id) : onSeatParty ? onSeatParty(table.id) : onSeatWalkIn?.(table.id)}
                  disabled={seatDisabled}
                  className="flex-1 h-8 px-2.5 rounded-lg bg-slate-50/70 dark:bg-slate-800/50 hover:bg-[#F0EEFF] dark:hover:bg-slate-800 active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed text-slate-700 dark:text-slate-200 hover:text-[#513BFA] border border-slate-200/80 dark:border-slate-700 hover:border-[#C7BFFA] font-semibold text-[11.5px] flex items-center justify-center gap-1.5 transition-all cursor-pointer truncate"
                >
                  <Users size={12.5} className="shrink-0 text-[#513BFA] dark:text-indigo-400" />
                  <span className="truncate">Assign Customer</span>
                </button>

                {onSeatWalkIn && (
                  <button
                    type="button"
                    onClick={() => onSeatWalkIn(table.id)}
                    disabled={seatDisabled}
                    title="Seat Walk-in without Waitlist"
                    className="shrink-0 w-8 h-8 rounded-lg bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50 disabled:cursor-not-allowed border border-slate-200/70 dark:border-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <UserPlus size={13} />
                  </button>
                )}
              </>
            )}
          </div>
        )}

        {/* Actions for Seated Table (Give Bill first before Mark Paid & Free Table) */}
        {status === "seated" && (
          <div className="flex items-center gap-1.5 w-full">
            <button
              type="button"
              onClick={() => (onGiveBill ? onGiveBill(table.id) : onAdvanceStatus?.(table.id, "check_dropped"))}
              disabled={isLoading || isReadOnly || !hasUnbilled}
              title="Mark bill given / guest settling payment"
              className="flex-1 h-8 px-2.5 rounded-lg bg-[#513BFA] hover:bg-[#432EE0] active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold text-[11.5px] flex items-center justify-center gap-1.5 transition-all cursor-pointer truncate"
            >
              <Receipt size={12.5} className="shrink-0" />
              <span className="truncate">
                {isShared && hasAnyBilledOrPaid && hasUnbilled
                  ? `Give Bill (${unbilledTokens.length})`
                  : "Give Bill"}
              </span>
            </button>

            {isShared && hasAnyBilledOrPaid && onOpenPaymentPicker && (
              <button
                type="button"
                onClick={() => onOpenPaymentPicker(table.id, tableName, tokens)}
                disabled={isLoading || isReadOnly}
                title="Manage payment status for billed parties"
                className="shrink-0 h-8 px-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold text-[10.5px] flex items-center justify-center gap-1 transition-all cursor-pointer"
              >
                <CreditCard size={11.5} />
                <span>{tokens.filter((t) => t.payment_status === "paid").length}/{tokens.length}</span>
              </button>
            )}

            {isPartiallyOccupied && onAssignParty && (
              <button
                type="button"
                onClick={() => onAssignParty(table.id)}
                disabled={seatDisabled}
                title={`Seat another party in the ${spareSeats} remaining open seats`}
                className="shrink-0 h-8 px-2 rounded-lg bg-teal-600 hover:bg-teal-700 active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold text-[10.5px] flex items-center justify-center gap-1 transition-all cursor-pointer"
              >
                <UserPlus size={12} />
                <span>+{spareSeats}p</span>
              </button>
            )}
          </div>
        )}

        {/* Actions for Check Dropped Table */}
        {status === "check_dropped" && (
          <div className="flex items-center gap-1.5 w-full">
            {isShared && hasUnbilled ? (
              <button
                type="button"
                onClick={() => (onGiveBill ? onGiveBill(table.id) : onAdvanceStatus?.(table.id, "check_dropped"))}
                disabled={isLoading || isReadOnly}
                title="Drop bill for remaining unbilled parties"
                className="flex-1 h-8 px-2.5 rounded-lg bg-[#513BFA] hover:bg-[#432EE0] active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold text-[11.5px] flex items-center justify-center gap-1.5 transition-all cursor-pointer truncate"
              >
                <Receipt size={12.5} className="shrink-0" />
                <span className="truncate">Give Bill ({unbilledTokens.length})</span>
              </button>
            ) : isShared && onOpenPaymentPicker && !isAllPaid ? (
              <button
                type="button"
                onClick={() => onOpenPaymentPicker(table.id, tableName, tokens)}
                disabled={isLoading || isReadOnly}
                title="Select which party has paid the bill"
                className="flex-1 h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold text-[11.5px] flex items-center justify-center gap-1.5 transition-all cursor-pointer truncate"
              >
                <CreditCard size={12.5} className="shrink-0" />
                <span className="truncate">Mark Paid ({tokens.filter(t => t.payment_status === "paid").length}/{tokens.length})</span>
              </button>
            ) : isAllPaid ? (
              <button
                type="button"
                onClick={() => onFreeTable ? onFreeTable(table.id, tableName) : onAdvanceStatus?.(table.id, "available")}
                disabled={isLoading || isReadOnly}
                title={isShared ? "Select departing party or clear table" : "Guests departed — clear table and mark available"}
                className="flex-1 h-8 px-2.5 rounded-lg bg-[#151B35] hover:bg-slate-800 active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-900 font-semibold text-[11.5px] flex items-center justify-center gap-1.5 transition-all cursor-pointer truncate"
              >
                <LogOut size={12.5} className="shrink-0" />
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
                className="flex-1 h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold text-[11.5px] flex items-center justify-center gap-1.5 transition-all cursor-pointer truncate"
              >
                <CreditCard size={12.5} className="shrink-0" />
                <span className="truncate">Mark Paid</span>
              </button>
            )}

            {isPartiallyOccupied && onAssignParty && (
              <button
                type="button"
                onClick={() => onAssignParty(table.id)}
                disabled={seatDisabled}
                title={`Seat another party in the ${spareSeats} remaining open seats`}
                className="shrink-0 h-8 px-2 rounded-lg bg-teal-600 hover:bg-teal-700 active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold text-[10.5px] flex items-center justify-center gap-1 transition-all cursor-pointer"
              >
                <UserPlus size={12} />
                <span>+{spareSeats}p</span>
              </button>
            )}

            {isShared && onOpenPaymentPicker && isAllPaid ? (
              <button
                type="button"
                onClick={() => onOpenPaymentPicker(table.id, tableName, tokens)}
                disabled={isLoading || isReadOnly}
                title="Manage per-party payment status"
                className="shrink-0 w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 disabled:opacity-50 disabled:cursor-not-allowed text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800 flex items-center justify-center transition-all cursor-pointer"
              >
                <Check size={13} strokeWidth={2.5} />
              </button>
            ) : !isShared && primaryToken?.id && isPrimaryPaid ? (
              <button
                type="button"
                onClick={() => onUpdatePaymentStatus?.(primaryToken.id, "unpaid")}
                disabled={isLoading || isReadOnly}
                title="Payment settled — click to revert to Unpaid if needed"
                className="shrink-0 w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 disabled:opacity-50 disabled:cursor-not-allowed text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800 flex items-center justify-center transition-all cursor-pointer"
              >
                <Check size={13} strokeWidth={2.5} />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onFreeTable ? onFreeTable(table.id, tableName) : onAdvanceStatus?.(table.id, "available")}
                disabled={isLoading || isReadOnly}
                title={isAllPaid ? "Clear table and mark available" : "Bill must be paid before freeing table"}
                className="shrink-0 w-8 h-8 rounded-lg bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700 flex items-center justify-center transition-all cursor-pointer"
              >
                <LogOut size={13} />
              </button>
            )}
          </div>
        )}

        {/* Actions for Held Table */}
        {status === "held" && (
          <div className="flex items-center gap-1.5 w-full">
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
              className="flex-1 h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold text-[11.5px] flex items-center justify-center gap-1 transition-all cursor-pointer truncate"
            >
              <Check size={13} strokeWidth={2.5} className="shrink-0" />
              <span className="truncate">Confirm Arrival</span>
            </button>
            <button
              type="button"
              onClick={() => onAdvanceStatus?.(table.id, "available")}
              disabled={isLoading || isReadOnly}
              title="Release held table back to available"
              className="shrink-0 w-8 h-8 rounded-lg bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50 disabled:cursor-not-allowed border border-slate-200/70 dark:border-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center transition-all cursor-pointer"
            >
              <X size={13} />
            </button>
          </div>
        )}

        {/* Actions for Blocked Table */}
        {status === "blocked" && (
          <button
            type="button"
            onClick={() => onAdvanceStatus?.(table.id, "available")}
            disabled={isLoading || isReadOnly}
            className="w-full h-8 px-2.5 rounded-lg bg-slate-50 hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed text-slate-700 dark:text-slate-200 font-semibold text-[11.5px] flex items-center justify-center gap-1.5 border border-slate-200/80 dark:border-slate-700 transition-all cursor-pointer"
          >
            <Unlock size={12.5} className="shrink-0" />
            <span>Unblock Table</span>
          </button>
        )}
      </div>
    </div>
  );
}
