"use client";

import React, { useEffect, useId, useMemo, useState } from "react";
import {
  AlertCircle,
  Armchair,
  Baby,
  Calendar,
  Check,
  Clock,
  Crown,
  Heart,
  Link2,
  Loader2,
  Lock,
  Minus,
  Plus,
  Search,
  Sun,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import ModalPortal from "@/components/ui/ModalPortal";
import { WaitingToken } from "@/types/api";
import { EnhancedTableConfig, QuickWalkInPayload, TableLifecycleStatus } from "@/types/dine";
import { FloorRef, formatDisplayPhone, getFloorAbbreviation, resolveFloorFullName } from "./floorLabels";
import type { FloorLayout } from "./hooks/useFloorLayout";
import { getSortedNeighborCandidates, type JoinedTableGroup } from "./tableNeighbors";
import { formatMinutes } from "@/lib/time-utils";

export type SeatDrawerTab = "waitlist" | "walkin";

export interface SeatTableDrawerProps {
  targetTable: EnhancedTableConfig;
  initialTab?: "auto" | SeatDrawerTab;
  tables: EnhancedTableConfig[];
  vacantTables: EnhancedTableConfig[];
  floors: FloorLayout[];
  waitingTokens: WaitingToken[];
  prefix: string;
  isSharingTarget: boolean;
  isBenchFull: boolean;
  canSeatTargetTable: boolean;
  targetStatusOverride?: TableLifecycleStatus;
  targetTableIds: number[];
  targetPreJoinedGroup: JoinedTableGroup | null;
  effectiveCapacity: number;
  tableShape?: "square" | "round" | "booth" | "banquet";
  isReadOnly?: boolean;
  isPaused?: boolean;
  seatingTokenId: string | null;
  isSubmittingWalkIn: boolean;
  walkInError: string | null;
  onClearWalkInError: () => void;
  onClose: () => void;
  onSeatWaitingToken: (
    token: WaitingToken,
    targetTableId: number,
    preJoinedGroup: JoinedTableGroup | null
  ) => Promise<boolean>;
  onRequestExtraChairsForToken: (params: {
    token: WaitingToken;
    tableIds: number[];
    tableName: string;
    baseCapacity: number;
    partyPax: number;
    isBooth: boolean;
    preJoinedGroup: JoinedTableGroup | null;
  }) => void;
  onOpenJoinTablesForToken: (token: WaitingToken, baseTableIds: number[]) => void;
  onSubmitWalkIn: (payload: QuickWalkInPayload) => void | Promise<void>;
}

const PRESET_SIZES = [1, 2, 3, 4, 5, 6, 7];

function getTokenPax(token: WaitingToken): number {
  if (token.pax_count && token.pax_count > 0) {
    return token.pax_count;
  }
  const cd = token.custom_data as Record<string, unknown> | null | undefined;
  if (cd && typeof cd === "object") {
    const val =
      cd.pax ??
      cd.pax_count ??
      cd.no_of_pax ??
      cd.number_of_pax ??
      cd.group_size ??
      cd.party_size ??
      cd.guests;
    if (val !== undefined && val !== null) {
      const parsed = parseInt(String(val), 10);
      if (!isNaN(parsed) && parsed > 0) return parsed;
    }
  }
  return 1;
}

function formatWaitBadge(isoString?: string | null): {
  text: string;
  severity: "low" | "medium" | "high";
} {
  if (!isoString) return { text: "Just now", severity: "low" };
  const ts = new Date(isoString).getTime();
  if (!Number.isFinite(ts)) return { text: "Just now", severity: "low" };
  const mins = Math.max(0, Math.floor((Date.now() - ts) / 60000));
  if (mins < 1) return { text: "Just now", severity: "low" };
  if (mins < 15) return { text: `${formatMinutes(mins)}`, severity: "low" };
  if (mins < 30) return { text: `${formatMinutes(mins)}`, severity: "medium" };
  return { text: `${formatMinutes(mins)}`, severity: "high" };
}

interface GuestTag {
  label: string;
  icon?: React.ReactNode;
  className: string;
}

function extractGuestTags(token: WaitingToken): GuestTag[] {
  const tags: GuestTag[] = [];
  const cd = token.custom_data as Record<string, unknown> | null | undefined;
  if (cd && typeof cd === "object") {
    if (cd.vip) {
      tags.push({
        label: "VIP",
        icon: <Crown size={10} />,
        className:
          "bg-amber-50 text-amber-700 border-amber-200/80 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/60",
      });
    }
    if (cd.birthday || cd.anniversary || cd.celebration) {
      tags.push({
        label: "Celebration",
        icon: <Heart size={10} />,
        className:
          "bg-pink-50 text-pink-700 border-pink-200/80 dark:bg-pink-950/60 dark:text-pink-300 dark:border-pink-800/60",
      });
    }
    if (cd.high_chair || cd.highchair) {
      tags.push({
        label: "High Chair",
        icon: <Baby size={10} />,
        className:
          "bg-orange-50 text-orange-700 border-orange-200/80 dark:bg-orange-950/60 dark:text-orange-300 dark:border-orange-800/60",
      });
    }
    if (cd.patio || cd.outdoor) {
      tags.push({
        label: "Patio",
        icon: <Sun size={10} />,
        className:
          "bg-sky-50 text-sky-700 border-sky-200/80 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800/60",
      });
    }
    if (cd.booth) {
      tags.push({
        label: "Booth",
        icon: <Armchair size={10} />,
        className:
          "bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/60",
      });
    }
    if (typeof cd.notes === "string" && cd.notes.trim()) {
      tags.push({
        label: cd.notes.trim().slice(0, 26),
        className:
          "bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
      });
    }
  }
  if (token.entry_type === "appointment") {
    tags.push({
      label: "Reservation",
      icon: <Calendar size={10} />,
      className:
        "bg-indigo-50 text-indigo-700 border-indigo-200/80 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800/60",
    });
  }
  return tags;
}

export default function SeatTableDrawer({
  targetTable,
  initialTab = "auto",
  tables,
  vacantTables,
  floors,
  waitingTokens,
  prefix,
  isSharingTarget,
  isBenchFull,
  canSeatTargetTable,
  targetStatusOverride,
  targetTableIds,
  targetPreJoinedGroup,
  effectiveCapacity,
  tableShape,
  isReadOnly = false,
  isPaused = false,
  seatingTokenId,
  isSubmittingWalkIn,
  walkInError,
  onClearWalkInError,
  onClose,
  onSeatWaitingToken,
  onRequestExtraChairsForToken,
  onOpenJoinTablesForToken,
  onSubmitWalkIn,
}: SeatTableDrawerProps) {
  const titleId = useId();
  const walkInNameId = useId();
  const walkInPhoneId = useId();
  const customPaxId = useId();

  const resolvedDefaultTab: SeatDrawerTab =
    initialTab === "auto"
      ? waitingTokens.length > 0
        ? "waitlist"
        : "walkin"
      : initialTab;

  const [activeTab, setActiveTab] = useState<SeatDrawerTab>(resolvedDefaultTab);
  const [searchQuery, setSearchQuery] = useState("");
  const [fitFilter, setFitFilter] = useState<"all" | "fits" | "exceeds">("all");

  // Inline Walk-In Form State
  const defaultWalkInPax = Math.max(1, Math.min(2, effectiveCapacity || 2));
  const [partySize, setPartySize] = useState<string>(String(defaultWalkInPax));
  const [showCustomPax, setShowCustomPax] = useState<boolean>(defaultWalkInPax >= 8);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [isJoinWalkIn, setIsJoinWalkIn] = useState(false);
  const [selectedJoinIds, setSelectedJoinIds] = useState<number[]>(targetTableIds);
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    setActiveTab(
      initialTab === "auto"
        ? waitingTokens.length > 0
          ? "waitlist"
          : "walkin"
        : initialTab
    );
    const nextDefault = Math.max(1, Math.min(2, effectiveCapacity || 2));
    setSelectedJoinIds(targetTableIds);
    setIsJoinWalkIn(false);
    setValidationError(null);
    setPartySize(String(nextDefault));
    setShowCustomPax(nextDefault >= 8);
  }, [targetTable.id, initialTab]); // eslint-disable-line react-hooks/exhaustive-deps

  const floorRefs: FloorRef[] = floors;
  const floorFull = resolveFloorFullName(targetTable.section, floorRefs);
  const floorShort = getFloorAbbreviation(targetTable.section, floorRefs);
  const isBooth = !targetPreJoinedGroup && (tableShape ?? targetTable.shape) === "booth";

  const targetLabel = useMemo(() => {
    if (targetPreJoinedGroup && targetPreJoinedGroup.tableIds.length > 1) {
      return targetPreJoinedGroup.tableIds
        .map((id) => tables.find((t) => t.id === id)?.name || `T${id}`)
        .join(" + ");
    }
    if (targetTableIds.length > 1) {
      return targetTableIds
        .map((id) => tables.find((t) => t.id === id)?.name || `T${id}`)
        .join(" + ");
    }
    return targetTable.name || `Table ${targetTable.id}`;
  }, [targetPreJoinedGroup, targetTableIds, tables, targetTable.name, targetTable.id]);

  // Waitlist counts & sorting
  const { fitCount, exceedCount } = useMemo(() => {
    let fits = 0;
    let exceeds = 0;
    for (const t of waitingTokens) {
      if (getTokenPax(t) <= effectiveCapacity) fits += 1;
      else exceeds += 1;
    }
    return { fitCount: fits, exceedCount: exceeds };
  }, [waitingTokens, effectiveCapacity]);

  const effectiveFilter =
    (fitFilter === "exceeds" && exceedCount === 0) ||
    (fitFilter === "fits" && fitCount === 0)
      ? "all"
      : fitFilter;

  const sortedWaiting = useMemo(() => {
    const q = searchQuery.trim().toLowerCase().replace(/^#/, "");
    return waitingTokens
      .filter((token) => {
        const pax = getTokenPax(token);
        if (effectiveFilter === "fits" && pax > effectiveCapacity) return false;
        if (effectiveFilter === "exceeds" && pax <= effectiveCapacity) return false;
        if (q) {
          const nameMatch = token.customer_name?.toLowerCase().includes(q);
          const phoneMatch = formatDisplayPhone(token.customer_phone)?.toLowerCase().includes(q);
          const tokenMatch =
            `${prefix}${token.token_number}`.toLowerCase().includes(q) ||
            String(token.token_number).includes(q);
          if (!nameMatch && !phoneMatch && !tokenMatch) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const paxA = getTokenPax(a);
        const paxB = getTokenPax(b);
        const fitA = paxA <= effectiveCapacity;
        const fitB = paxB <= effectiveCapacity;
        if (fitA !== fitB) return fitA ? -1 : 1;
        if (fitA && fitB) {
          if (paxB !== paxA) return paxB - paxA;
        } else {
          if (paxA !== paxB) return paxA - paxB;
        }
        const tA = new Date(a.created_at || 0).getTime();
        const tB = new Date(b.created_at || 0).getTime();
        return (Number.isFinite(tA) ? tA : 0) - (Number.isFinite(tB) ? tB : 0);
      });
  }, [waitingTokens, searchQuery, effectiveFilter, effectiveCapacity, prefix]);

  const fittingPartyList = useMemo(
    () => sortedWaiting.filter((t) => getTokenPax(t) <= effectiveCapacity),
    [sortedWaiting, effectiveCapacity]
  );
  const exceedingPartyList = useMemo(
    () => sortedWaiting.filter((t) => getTokenPax(t) > effectiveCapacity),
    [sortedWaiting, effectiveCapacity]
  );

  // Neighboring vacant tables for inline Walk-In Join
  const otherVacantNeighbors = useMemo(() => {
    if (isSharingTarget) return [];
    const candidates = vacantTables.filter((vt) => !targetTableIds.includes(vt.id));
    return getSortedNeighborCandidates(targetTable.id, candidates, floors);
  }, [isSharingTarget, vacantTables, targetTableIds, targetTable.id, floors]);

  const hasOtherVacantTable = otherVacantNeighbors.length > 0;

  // Walk-in computed values
  const paxNum = Number(partySize);
  const validPax = Number.isInteger(paxNum) && paxNum >= 1 && paxNum <= 50;
  const overWalkIn = validPax ? Math.max(0, paxNum - effectiveCapacity) : 0;

  const validSelectedJoinIds = useMemo(() => {
    const locked = targetTableIds;
    const extras = selectedJoinIds.filter(
      (id) => !locked.includes(id) && otherVacantNeighbors.some((vt) => vt.id === id)
    );
    return [...locked, ...extras];
  }, [targetTableIds, selectedJoinIds, otherVacantNeighbors]);

  const combinedJoinCapacity = useMemo(() => {
    const extraSeats = validSelectedJoinIds
      .filter((id) => !targetTableIds.includes(id))
      .reduce((sum, id) => sum + (vacantTables.find((t) => t.id === id)?.capacity ?? 0), 0);
    return effectiveCapacity + extraSeats;
  }, [validSelectedJoinIds, targetTableIds, vacantTables, effectiveCapacity]);

  const validateWalkIn = (): string | null => {
    if (!validPax) {
      return "Enter a party size between 1 and 50 guests.";
    }
    const trimmedName = customerName.trim();
    if (trimmedName.length > 0) {
      if (trimmedName.length > 80) {
        return "Guest name must be 80 characters or fewer.";
      }
      if (!/[a-zA-Z0-9\p{L}]/u.test(trimmedName)) {
        return "Guest name cannot contain only symbols.";
      }
    }
    const trimmedPhone = customerPhone.trim();
    if (trimmedPhone.length > 0) {
      if (/[^0-9+\-\s()]/.test(trimmedPhone)) {
        return "Phone number can only contain digits and optional + country code.";
      }
      const digits = trimmedPhone.replace(/\D/g, "");
      if (trimmedPhone.startsWith("+")) {
        if (digits.length < 10 || digits.length > 15) {
          return "International phone numbers must contain 10 to 15 digits.";
        }
      } else if (digits.length !== 10) {
        return "Enter a valid 10-digit mobile number (or leave blank).";
      }
    }
    return null;
  };

  const handleWalkInSubmit = (mode: "seat" | "waitlist") => {
    if (isSubmittingWalkIn || isReadOnly || isPaused) return;
    const err = validateWalkIn();
    if (err) {
      setValidationError(err);
      return;
    }
    if (mode === "seat" && isJoinWalkIn && validSelectedJoinIds.length <= targetTableIds.length) {
      setValidationError("Select at least one additional table to join.");
      return;
    }
    setValidationError(null);

    if (mode === "waitlist") {
      void onSubmitWalkIn({
        pax: paxNum,
        customerName: customerName.trim() || undefined,
        customerPhone: customerPhone.trim() || undefined,
        immediateTableId: null,
      });
      return;
    }

    const idsToSeat = isJoinWalkIn
      ? validSelectedJoinIds
      : targetPreJoinedGroup && targetPreJoinedGroup.tableIds.length > 1
        ? targetPreJoinedGroup.tableIds
        : [targetTable.id];

    void onSubmitWalkIn({
      pax: paxNum,
      customerName: customerName.trim() || undefined,
      customerPhone: customerPhone.trim() || undefined,
      immediateTableId: idsToSeat[0],
      immediateTableIds: idsToSeat.length > 1 ? idsToSeat : undefined,
    });
  };

  const toggleJoinNeighbor = (id: number) => {
    if (targetTableIds.includes(id)) return;
    setValidationError(null);
    onClearWalkInError();
    setSelectedJoinIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const adjustPartySize = (delta: number) => {
    const current = Number.isInteger(paxNum) ? paxNum : 8;
    const next = Math.max(1, Math.min(50, current + delta));
    setPartySize(String(next));
    if (next < 8) setShowCustomPax(false);
    setValidationError(null);
    onClearWalkInError();
  };

  const isBusy = Boolean(seatingTokenId) || isSubmittingWalkIn;
  const actionDisabled = isReadOnly || isPaused || isBusy;
  const displayedWalkInError = validationError || walkInError;
  const isCustomActive = showCustomPax || (validPax && paxNum >= 8);

  const statusPill = (() => {
    if (targetStatusOverride === "blocked") {
      return { label: "Blocked", color: "text-slate-600 dark:text-slate-400" };
    }
    if (targetStatusOverride === "held") {
      return { label: "Held", color: "text-amber-700 dark:text-amber-300" };
    }
    if (isSharingTarget) {
      return { label: "Sharing", color: "text-teal-700 dark:text-teal-300" };
    }
    return { label: "Ready", color: "text-emerald-700 dark:text-emerald-400" };
  })();

  const renderGuestRow = (token: WaitingToken) => {
    const tokenPax = getTokenPax(token);
    const isFit = tokenPax <= effectiveCapacity;
    const overCount = Math.max(0, tokenPax - effectiveCapacity);
    const waitInfo = formatWaitBadge(token.created_at);
    const isBeingSeated = seatingTokenId === token.id;
    const cleanPhone = formatDisplayPhone(token.customer_phone);
    const guestTags = extractGuestTags(token);

    const waitColor =
      waitInfo.severity === "high"
        ? "text-rose-600 dark:text-rose-400 font-semibold"
        : waitInfo.severity === "medium"
          ? "text-amber-600 dark:text-amber-400 font-semibold"
          : "text-slate-500 dark:text-slate-400";

    return (
      <div
        key={token.id}
        className="rounded-xl border border-slate-200/90 bg-white p-3 transition-colors hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700"
      >
        <div className="flex items-center justify-between gap-2.5">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <span className="inline-flex h-8 min-w-[44px] shrink-0 items-center justify-center rounded-lg bg-indigo-50 px-2 font-mono text-xs font-bold text-indigo-700 dark:bg-indigo-950/80 dark:text-indigo-300">
              #{prefix}{token.token_number}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold leading-5 text-slate-900 dark:text-white">
                {token.customer_name || "Guest"}
              </p>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                <span className="font-medium text-slate-700 dark:text-slate-200 tabular-nums">
                  {tokenPax} {tokenPax === 1 ? "guest" : "guests"}
                </span>
                {!isFit && (
                  <span className="rounded bg-amber-50 px-1.5 py-px text-[10.5px] font-semibold text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                    +{overCount}
                  </span>
                )}
                <span aria-hidden="true">·</span>
                <span className={`inline-flex items-center gap-1 tabular-nums ${waitColor}`}>
                  <Clock size={10.5} />
                  {waitInfo.text}
                </span>
                {cleanPhone && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-[11px]">{cleanPhone}</span>
                  </>
                )}
              </div>
              {guestTags.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {guestTags.map((tag, idx) => (
                    <span
                      key={idx}
                      className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${tag.className}`}
                    >
                      {tag.icon}
                      <span className="max-w-[140px] truncate">{tag.label}</span>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          {isFit && (
            <button
              type="button"
              disabled={actionDisabled || !canSeatTargetTable}
              onClick={async () => {
                const seated = await onSeatWaitingToken(token, targetTable.id, targetPreJoinedGroup);
                if (seated) onClose();
              }}
              className={`inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold text-white transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-45 ${
                isSharingTarget
                  ? "bg-teal-600 hover:bg-teal-700"
                  : "bg-indigo-600 hover:bg-indigo-700"
              }`}
            >
              {isBeingSeated ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <>
                  <Check size={13} strokeWidth={2.5} />
                  <span>{isSharingTarget ? "Share" : "Seat"}</span>
                </>
              )}
            </button>
          )}
        </div>

        {!isFit && (
          <div className="mt-2.5 flex items-center gap-2 border-t border-slate-100 pt-2.5 dark:border-slate-800">
            {canSeatTargetTable && !isBenchFull ? (
              <>
                <button
                  type="button"
                  disabled={actionDisabled}
                  onClick={() => {
                    onRequestExtraChairsForToken({
                      token,
                      tableIds: targetTableIds,
                      tableName: targetLabel,
                      baseCapacity: effectiveCapacity,
                      partyPax: tokenPax,
                      isBooth,
                      preJoinedGroup: targetPreJoinedGroup,
                    });
                  }}
                  className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer disabled:opacity-45 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <Plus size={12} />
                  <span>
                    {isBooth
                      ? `Seat (+${overCount} flex)`
                      : `+${overCount} chair${overCount === 1 ? "" : "s"}`}
                  </span>
                </button>
                {hasOtherVacantTable && (
                  <button
                    type="button"
                    disabled={actionDisabled}
                    onClick={() => onOpenJoinTablesForToken(token, targetTableIds)}
                    className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-2.5 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer disabled:opacity-45"
                  >
                    <Link2 size={12} />
                    <span>Join tables</span>
                  </button>
                )}
              </>
            ) : (
              <span className="text-[11px] font-medium text-slate-400">
                Needs {tokenPax} seats ({effectiveCapacity} {isSharingTarget ? "open" : "available"})
              </span>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <ModalPortal>
      <div
        className="fixed inset-0 z-[99999] flex justify-end bg-slate-950/20 transition-opacity animate-in fade-in duration-150 dark:bg-black/50"
        onClick={() => {
          if (!isBusy) onClose();
        }}
      >
        <aside
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          onClick={(e) => e.stopPropagation()}
          className="flex h-dvh w-full sm:w-[390px] flex-col border-l border-slate-200 bg-white shadow-[-12px_0_36px_-10px_rgba(15,23,42,0.14)] animate-in slide-in-from-right duration-200 dark:border-slate-800 dark:bg-slate-900"
        >
          {/* Unified Header + Mode Tabs (single clean divider) */}
          <div className="shrink-0 border-b border-slate-200/80 px-5 pt-4 pb-3.5 dark:border-slate-800">
            <div className="flex items-center gap-3">
              <div
                aria-hidden="true"
                className={`grid size-10 shrink-0 place-items-center rounded-xl border font-semibold tabular-nums ${
                  effectiveCapacity >= 100 ? "text-xs" : "text-base"
                } ${
                  isSharingTarget
                    ? "border-teal-200 bg-teal-50 text-teal-700 dark:border-teal-800 dark:bg-teal-950/70 dark:text-teal-300"
                    : "border-slate-200 bg-slate-50 text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                }`}
              >
                {effectiveCapacity}
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <h2
                    id={titleId}
                    className="truncate text-[15px] font-bold tracking-tight text-slate-900 dark:text-white"
                  >
                    {targetLabel}
                  </h2>
                  <span className={`inline-flex shrink-0 items-center gap-1 text-xs font-medium ${statusPill.color}`}>
                    <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
                    {statusPill.label}
                  </span>
                </div>
                <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                  {floorFull === floorShort ? floorFull : `${floorFull} (${floorShort})`} ·{" "}
                  {isSharingTarget
                    ? `${effectiveCapacity} of ${targetTable.capacity} open`
                    : `${effectiveCapacity} ${effectiveCapacity === 1 ? "seat" : "seats"}`}
                  {isBooth ? " · Booth" : ""}
                </p>
              </div>

              <button
                type="button"
                aria-label="Close"
                disabled={isBusy}
                onClick={onClose}
                className="grid size-8 shrink-0 place-items-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 cursor-pointer disabled:opacity-50 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X size={17} />
              </button>
            </div>

            {/* Segmented Mode Switcher */}
            <div
              role="tablist"
              aria-label="Seating mode"
              className="mt-3.5 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800/90"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "waitlist"}
                onClick={() => setActiveTab("waitlist")}
                className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-all cursor-pointer ${
                  activeTab === "waitlist"
                    ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-white"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                }`}
              >
                <Users size={13} />
                <span>Waitlist</span>
                {waitingTokens.length > 0 && (
                  <span
                    className={`inline-flex min-w-[18px] items-center justify-center rounded-full px-1.5 py-px text-[10.5px] font-bold tabular-nums ${
                      activeTab === "waitlist"
                        ? "bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300"
                        : "bg-slate-200/80 text-slate-600 dark:bg-slate-700 dark:text-slate-300"
                    }`}
                  >
                    {waitingTokens.length}
                  </span>
                )}
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "walkin"}
                onClick={() => setActiveTab("walkin")}
                className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-all cursor-pointer ${
                  activeTab === "walkin"
                    ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-white"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                }`}
              >
                <UserPlus size={13} />
                <span>Walk-In</span>
              </button>
            </div>
          </div>

          {/* TAB 1: WAITLIST */}
          {activeTab === "waitlist" ? (
            <div className="flex min-h-0 flex-1 flex-col">
              {/* Progressive disclosure: only show search/filters when list is long enough to need filtering */}
              {waitingTokens.length >= 4 && (
                <div className="shrink-0 space-y-2 border-b border-slate-100 px-5 py-2.5 dark:border-slate-800/80">
                  <div className="relative">
                    <Search
                      size={14}
                      className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                    />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search name, phone, or #token..."
                      className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50/70 pl-8.5 pr-8 text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800/60 dark:text-white"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        aria-label="Clear search"
                        onClick={() => setSearchQuery("")}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-slate-400 hover:text-slate-700 cursor-pointer dark:hover:text-slate-200"
                      >
                        <X size={13} />
                      </button>
                    )}
                  </div>

                  {fitCount > 0 && exceedCount > 0 && (
                    <div className="flex items-center gap-1.5">
                      {(
                        [
                          { id: "all", label: `All (${waitingTokens.length})` },
                          { id: "fits", label: `Fits ${effectiveCapacity}p (${fitCount})` },
                          { id: "exceeds", label: `Larger (${exceedCount})` },
                        ] as const
                      ).map((chip) => (
                        <button
                          key={chip.id}
                          type="button"
                          onClick={() => setFitFilter(chip.id)}
                          className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                            effectiveFilter === chip.id
                              ? "bg-indigo-600 text-white"
                              : "bg-slate-100 text-slate-600 hover:bg-slate-200/70 dark:bg-slate-800 dark:text-slate-300"
                          }`}
                        >
                          {chip.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-4">
                {waitingTokens.length === 0 ? (
                  <div className="flex h-full min-h-[240px] flex-col items-center justify-center px-4 text-center">
                    <div className="mb-3 grid size-11 place-items-center rounded-xl bg-slate-100 text-slate-400 dark:bg-slate-800">
                      <Users size={20} />
                    </div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">
                      No waiting parties
                    </p>
                    <p className="mt-1 max-w-[230px] text-xs text-slate-500 dark:text-slate-400">
                      Switch to Walk-In to seat guests directly at {targetLabel}.
                    </p>
                    <button
                      type="button"
                      onClick={() => setActiveTab("walkin")}
                      className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-xl bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer"
                    >
                      <UserPlus size={14} />
                      <span>Seat Walk-In</span>
                    </button>
                  </div>
                ) : sortedWaiting.length === 0 ? (
                  <div className="flex h-full min-h-[200px] flex-col items-center justify-center px-4 text-center">
                    <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      No matching guests
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery("");
                        setFitFilter("all");
                      }}
                      className="mt-2 text-xs font-semibold text-indigo-600 hover:text-indigo-700 cursor-pointer dark:text-indigo-400"
                    >
                      Clear search
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3.5">
                    {fittingPartyList.length > 0 && (
                      <section className="space-y-2">
                        {exceedingPartyList.length > 0 && (
                          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                            Fits Table ({fittingPartyList.length})
                          </h3>
                        )}
                        {fittingPartyList.map((token) => renderGuestRow(token))}
                      </section>
                    )}

                    {exceedingPartyList.length > 0 && (
                      <section className="space-y-2">
                        {fittingPartyList.length > 0 && (
                          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                            Larger Parties ({exceedingPartyList.length})
                          </h3>
                        )}
                        {exceedingPartyList.map((token) => renderGuestRow(token))}
                      </section>
                    )}
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* TAB 2: STREAMLINED WALK-IN (3 fast fields + 1 clean button) */
            <form
              className="flex min-h-0 flex-1 flex-col"
              onSubmit={(e) => {
                e.preventDefault();
                handleWalkInSubmit(canSeatTargetTable ? "seat" : "waitlist");
              }}
            >
              <div className="flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-4">
                {displayedWalkInError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300"
                  >
                    <AlertCircle size={14} className="mt-0.5 shrink-0" />
                    <span>{displayedWalkInError}</span>
                  </div>
                )}

                {!canSeatTargetTable && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2.5 text-xs text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
                    {targetLabel} is unavailable right now. Submitting will add this party to the waitlist.
                  </div>
                )}

                {/* 1. Guests: 1..7 + 8+ (custom stepper only opens when 8+ is selected) */}
                <fieldset disabled={actionDisabled}>
                  <legend className="mb-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Guests
                  </legend>

                  <div className="grid grid-cols-4 gap-2">
                    {PRESET_SIZES.map((size) => {
                      const isSelected = !showCustomPax && partySize === String(size);
                      return (
                        <button
                          key={size}
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => {
                            setShowCustomPax(false);
                            setPartySize(String(size));
                            setValidationError(null);
                            onClearWalkInError();
                          }}
                          className={`h-10 rounded-xl border text-sm font-semibold tabular-nums transition-colors cursor-pointer ${
                            isSelected
                              ? "border-indigo-600 bg-indigo-600 text-white"
                              : "border-slate-200 bg-white text-slate-800 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
                          }`}
                        >
                          {size}
                        </button>
                      );
                    })}

                    {/* 8th slot: 8+ toggle */}
                    <button
                      type="button"
                      aria-pressed={isCustomActive}
                      onClick={() => {
                        setShowCustomPax(true);
                        if (!validPax || paxNum < 8) {
                          setPartySize("8");
                        }
                        setValidationError(null);
                        onClearWalkInError();
                      }}
                      className={`h-10 rounded-xl border text-sm font-semibold tabular-nums transition-colors cursor-pointer ${
                        isCustomActive
                          ? "border-indigo-600 bg-indigo-600 text-white"
                          : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                      }`}
                    >
                      {validPax && paxNum >= 8 ? `${paxNum}` : "8+"}
                    </button>
                  </div>

                  {/* Stepper only shown when 8+ is active */}
                  {isCustomActive && (
                    <div className="mt-2 flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 dark:border-slate-800 dark:bg-slate-800/50">
                      <label
                        htmlFor={customPaxId}
                        className="text-xs font-medium text-slate-600 dark:text-slate-300"
                      >
                        Large party size
                      </label>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          aria-label="Decrease guests"
                          onClick={() => adjustPartySize(-1)}
                          disabled={validPax && paxNum <= 1}
                          className="grid size-7 place-items-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 cursor-pointer disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                        >
                          <Minus size={12} />
                        </button>
                        <input
                          id={customPaxId}
                          type="number"
                          inputMode="numeric"
                          min={1}
                          max={50}
                          value={partySize}
                          onChange={(e) => {
                            setPartySize(e.target.value);
                            setValidationError(null);
                            onClearWalkInError();
                          }}
                          className="h-7 w-14 rounded-lg border border-slate-200 bg-white px-2 text-center text-xs font-semibold tabular-nums text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                        />
                        <button
                          type="button"
                          aria-label="Increase guests"
                          onClick={() => adjustPartySize(1)}
                          disabled={validPax && paxNum >= 50}
                          className="grid size-7 place-items-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 cursor-pointer disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                        >
                          <Plus size={12} />
                        </button>
                      </div>
                    </div>
                  )}
                </fieldset>

                {/* Only show extra-space box when party exceeds table capacity */}
                {validPax && canSeatTargetTable && (overWalkIn > 0 || isJoinWalkIn) && (
                  <div className="space-y-2 rounded-xl border border-amber-200/80 bg-amber-50/50 p-3 dark:border-amber-800/50 dark:bg-amber-950/25">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                        {isJoinWalkIn
                          ? `Combined: ${combinedJoinCapacity} seats`
                          : isBooth
                            ? `+${overWalkIn} flex bench seat${overWalkIn === 1 ? "" : "s"}`
                            : `+${overWalkIn} extra chair${overWalkIn === 1 ? "" : "s"} needed`}
                      </span>
                      {hasOtherVacantTable && (
                        <button
                          type="button"
                          onClick={() => {
                            setIsJoinWalkIn((prev) => {
                              const next = !prev;
                              if (
                                next &&
                                validSelectedJoinIds.length === targetTableIds.length &&
                                otherVacantNeighbors[0]
                              ) {
                                setSelectedJoinIds([...targetTableIds, otherVacantNeighbors[0].id]);
                              } else if (!next) {
                                setSelectedJoinIds(targetTableIds);
                              }
                              return next;
                            });
                            setValidationError(null);
                            onClearWalkInError();
                          }}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-700 cursor-pointer dark:text-indigo-400"
                        >
                          <Link2 size={12} />
                          <span>{isJoinWalkIn ? "Single table" : "Join table"}</span>
                        </button>
                      )}
                    </div>

                    {isJoinWalkIn && (
                      <div className="max-h-40 space-y-1.5 overflow-y-auto pt-0.5">
                        <div className="flex items-center justify-between rounded-lg border border-indigo-200 bg-white px-2.5 py-1.5 text-xs dark:border-indigo-800/70 dark:bg-slate-900">
                          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900 dark:text-white">
                            <Lock size={11} className="text-indigo-600 dark:text-indigo-400" />
                            {targetLabel}
                          </span>
                          <span className="text-slate-500 tabular-nums">{effectiveCapacity}p</span>
                        </div>
                        {otherVacantNeighbors.map((vt) => {
                          const checked = validSelectedJoinIds.includes(vt.id);
                          return (
                            <label
                              key={vt.id}
                              className={`flex cursor-pointer items-center justify-between rounded-lg border px-2.5 py-1.5 text-xs transition-colors ${
                                checked
                                  ? "border-indigo-500 bg-indigo-50 text-indigo-950 dark:bg-indigo-950/60 dark:text-indigo-100"
                                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleJoinNeighbor(vt.id)}
                                className="sr-only"
                              />
                              <span className="inline-flex min-w-0 items-center gap-2">
                                <span
                                  className={`grid size-4 shrink-0 place-items-center rounded border ${
                                    checked
                                      ? "border-indigo-600 bg-indigo-600 text-white"
                                      : "border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-900"
                                  }`}
                                >
                                  {checked && <Check size={10} strokeWidth={3} />}
                                </span>
                                <span className="truncate font-medium">
                                  {vt.name || `Table ${vt.id}`}
                                </span>
                              </span>
                              <span className="shrink-0 text-slate-500 tabular-nums">
                                +{vt.capacity}p
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* 2. Guest Name & Phone (Clean, minimal labels) */}
                <div className="space-y-3">
                  <div>
                    <label
                      htmlFor={walkInNameId}
                      className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200"
                    >
                      Guest name <span className="font-normal text-slate-400">(optional)</span>
                    </label>
                    <input
                      id={walkInNameId}
                      type="text"
                      autoComplete="name"
                      disabled={actionDisabled}
                      value={customerName}
                      onChange={(e) => {
                        setCustomerName(e.target.value);
                        setValidationError(null);
                        onClearWalkInError();
                      }}
                      placeholder="Walk-in Guest"
                      className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor={walkInPhoneId}
                      className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200"
                    >
                      Phone <span className="font-normal text-slate-400">(optional)</span>
                    </label>
                    <input
                      id={walkInPhoneId}
                      type="tel"
                      autoComplete="tel"
                      disabled={actionDisabled}
                      value={customerPhone}
                      onChange={(e) => {
                        setCustomerPhone(e.target.value);
                        setValidationError(null);
                        onClearWalkInError();
                      }}
                      placeholder="10-digit mobile number"
                      className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    />
                  </div>
                </div>
              </div>

              {/* Single Uncluttered Primary Action Footer */}
              <footer className="shrink-0 border-t border-slate-200/80 bg-white px-5 py-3.5 dark:border-slate-800 dark:bg-slate-900">
                <button
                  type="submit"
                  disabled={
                    actionDisabled ||
                    !validPax ||
                    (canSeatTargetTable && isJoinWalkIn && validSelectedJoinIds.length <= targetTableIds.length)
                  }
                  className={`inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold text-white transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-45 ${
                    !canSeatTargetTable
                      ? "bg-indigo-600 hover:bg-indigo-700"
                      : isSharingTarget
                        ? "bg-teal-600 hover:bg-teal-700"
                        : "bg-indigo-600 hover:bg-indigo-700"
                  }`}
                >
                  {isSubmittingWalkIn ? (
                    <>
                      <Loader2 size={15} className="animate-spin" />
                      <span>Seating...</span>
                    </>
                  ) : !canSeatTargetTable ? (
                    <span>Add to Waitlist</span>
                  ) : isJoinWalkIn ? (
                    <>
                      <Link2 size={15} />
                      <span className="truncate">
                        Join &amp; Seat {validPax ? `${paxNum} ${paxNum === 1 ? "Guest" : "Guests"}` : ""}
                      </span>
                    </>
                  ) : overWalkIn > 0 ? (
                    <>
                      <Check size={15} strokeWidth={2.5} />
                      <span className="truncate">
                        {isBooth
                          ? `Seat ${paxNum} Guests (+${overWalkIn} Flex)`
                          : `Seat ${paxNum} Guests (+${overWalkIn} Chair${overWalkIn === 1 ? "" : "s"})`}
                      </span>
                    </>
                  ) : (
                    <>
                      <Check size={15} strokeWidth={2.5} />
                      <span className="truncate">
                        {isSharingTarget
                          ? `Share Table (${validPax ? `${paxNum} ${paxNum === 1 ? "Guest" : "Guests"}` : ""})`
                          : `Seat ${validPax ? `${paxNum} ${paxNum === 1 ? "Guest" : "Guests"}` : "Walk-In"}`}
                      </span>
                    </>
                  )}
                </button>
              </footer>
            </form>
          )}
        </aside>
      </div>
    </ModalPortal>
  );
}
