"use client";

import { useMemo } from "react";
import { ServingToken, WaitingToken, TableConfig } from "@/types/api";
import { EXTENDED_THRESHOLD_MINS, LINGERING_THRESHOLD_MINS } from "@/types/dine";
import type { JoinedTableGroup } from "../tableNeighbors";

export const PARTY_GROUP_COLORS = [
  "#f97316", // 0: Vivid Orange
  "#06b6d4", // 1: Vivid Cyan
  "#eab308", // 2: Bright Gold
  "#22c55e", // 3: Bright Green
  "#d946ef", // 4: Vivid Magenta
  "#38bdf8", // 5: Sky Blue
  "#a3e635", // 6: Bright Lime
  "#f472b6", // 7: Light Pink
] as const;

export function getTokenKey(token: Pick<ServingToken, "id" | "token_number">): string {
  return String(token.id || token.token_number);
}

/**
 * Deterministically assigns distinct high-contrast colors to each seated party
 * in a table or joined-table group so separate groups never share a color.
 */
export function assignGroupColors(tokens: ServingToken[]): Record<string, string> {
  const sorted = [...tokens].sort((a, b) => {
    const rawA = a.served_at ? new Date(a.served_at).getTime() : 0;
    const rawB = b.served_at ? new Date(b.served_at).getTime() : 0;
    const tA = Number.isFinite(rawA) ? rawA : 0;
    const tB = Number.isFinite(rawB) ? rawB : 0;
    if (tA !== tB) return tA - tB;
    const numDiff = (a.token_number ?? 0) - (b.token_number ?? 0);
    if (numDiff !== 0) return numDiff;
    return getTokenKey(a).localeCompare(getTokenKey(b));
  });

  const usedIndices = new Set<number>();
  const colorMap: Record<string, string> = {};
  for (const tok of sorted) {
    const key = getTokenKey(tok);
    const rawNum = Number.isFinite(tok.token_number) ? Math.abs(Math.floor(tok.token_number)) : 0;
    let colorIdx = rawNum % PARTY_GROUP_COLORS.length;
    if (usedIndices.size < PARTY_GROUP_COLORS.length) {
      while (usedIndices.has(colorIdx)) {
        colorIdx = (colorIdx + 1) % PARTY_GROUP_COLORS.length;
      }
    }
    usedIndices.add(colorIdx);
    colorMap[key] = PARTY_GROUP_COLORS[colorIdx];
  }
  return colorMap;
}

export interface TableOccupancy {
  tokens: ServingToken[];
  seatedPax: number;
  tableSeatedPax: number;
  seatColors: string[];
  tokenColors: Record<string, string>;
  spareSeats: number;
  extraChairs: number;
  tableExtraChairs: number;
  isBenchFull: boolean;
  groupCapacity: number;
  groupTableIds: number[];
  isVacant: boolean;
  isFull: boolean;
  isPartiallyOccupied: boolean;
  isShared: boolean;
  isMerged: boolean;
  primaryToken: ServingToken | null;
  elapsedMins: number;
  isLingering: boolean;
  isExtended: boolean;
  tokenTables: number[];
  paymentStatus?: "pending" | "unpaid" | "paid";
}

function getElapsedMinutes(isoString?: string | null): number {
  if (!isoString) return 0;
  const ts = new Date(isoString).getTime();
  if (!Number.isFinite(ts)) return 0;
  const diffMs = Date.now() - ts;
  return Math.max(0, Math.floor(diffMs / 60000));
}

export function getTokenPax(token: WaitingToken | ServingToken): number {
  if (token.pax_count && Number.isFinite(token.pax_count) && token.pax_count > 0) {
    return Math.floor(token.pax_count);
  }
  const cd = "custom_data" in token ? token.custom_data : undefined;
  if (cd && typeof cd === "object") {
    for (const val of [cd.pax, cd.pax_count, cd.no_of_pax, cd.number_of_pax, cd.group_size, cd.party_size, cd.guests]) {
      if (val !== undefined && val !== null) {
        const parsed = parseInt(String(val), 10);
        if (!isNaN(parsed) && parsed > 0) return parsed;
      }
    }
  }
  return 1;
}

export function resolveJoinedGroupStats(
  tableId: number,
  capacity: number,
  tables: TableConfig[],
  tableTokensMap: Map<number, ServingToken[]>,
  preJoinedGroups: JoinedTableGroup[] = [],
  benchFullTableIds?: ReadonlySet<number>
) {
  const tableIdSet = new Set(tables.map((t) => t.id));
  const isKnownTable = (id: number) => id === tableId || tableIdSet.has(id);
  const groupIds = new Set<number>([tableId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const grp of preJoinedGroups) {
      if (grp.tableIds.some((id) => groupIds.has(id))) {
        for (const id of grp.tableIds) {
          if (isKnownTable(id) && !groupIds.has(id)) {
            groupIds.add(id);
            changed = true;
          }
        }
      }
    }
    for (const tid of Array.from(groupIds)) {
      const toks = tableTokensMap.get(tid) || [];
      for (const tok of toks) {
        const completed = tok.completed_lines ?? [];
        if (
          tok.assigned_line !== null &&
          tok.assigned_line !== undefined &&
          !completed.includes(tok.assigned_line) &&
          isKnownTable(tok.assigned_line) &&
          !groupIds.has(tok.assigned_line)
        ) {
          groupIds.add(tok.assigned_line);
          changed = true;
        }
        for (const sl of tok.shared_lines ?? []) {
          if (!completed.includes(sl) && isKnownTable(sl) && !groupIds.has(sl)) {
            groupIds.add(sl);
            changed = true;
          }
        }
      }
    }
  }

  const getCap = (id: number) => {
    if (id === tableId) return capacity;
    const found = tables.find((t) => t.id === id);
    return found ? found.capacity : 0;
  };

  const groupTableIds = Array.from(groupIds).sort((a, b) => a - b);
  const isJoinedGroup = groupTableIds.length > 1;
  const groupCapacity = isJoinedGroup
    ? groupTableIds.reduce((sum, id) => sum + getCap(id), 0)
    : capacity;

  const seenTokenKeys = new Set<string>();
  const tokens: ServingToken[] = [];
  for (const gid of groupTableIds) {
    for (const tok of tableTokensMap.get(gid) || []) {
      const key = getTokenKey(tok);
      if (!seenTokenKeys.has(key)) {
        seenTokenKeys.add(key);
        tokens.push(tok);
      }
    }
  }
  const tokenColors = assignGroupColors(tokens);
  const allocated = new Map<number, number>(groupTableIds.map((id) => [id, 0]));
  const allocatedColors = new Map<number, string[]>(groupTableIds.map((id) => [id, []]));
  const getTokActiveLines = (tok: ServingToken): number[] => {
    const comp = new Set(tok.completed_lines ?? []);
    const order: number[] = [];
    if (tok.assigned_line != null && groupIds.has(tok.assigned_line) && !comp.has(tok.assigned_line)) {
      order.push(tok.assigned_line);
    }
    for (const sl of tok.shared_lines ?? []) {
      if (groupIds.has(sl) && !comp.has(sl) && !order.includes(sl)) {
        order.push(sl);
      }
    }
    return order;
  };

  // Allocate single-table parties before multi-table spanning parties so each party sits on its assigned table first
  const tokensBySpecificity = [...tokens].sort((a, b) => {
    const lenA = getTokActiveLines(a).length || 99;
    const lenB = getTokActiveLines(b).length || 99;
    return lenA - lenB;
  });

  for (const tok of tokensBySpecificity) {
    let remaining = getTokenPax(tok);
    const partyColor = tokenColors[getTokenKey(tok)] || PARTY_GROUP_COLORS[0];
    const activeLines = getTokActiveLines(tok);
    const order = [...activeLines, ...groupTableIds.filter((id) => !activeLines.includes(id))];
    for (const tid of order) {
      if (remaining <= 0) break;
      const used = allocated.get(tid) ?? 0;
      const room = Math.max(0, getCap(tid) - used);
      const put = Math.min(remaining, room);
      if (put > 0) {
        allocated.set(tid, used + put);
        const list = allocatedColors.get(tid) ?? [];
        for (let k = 0; k < put; k++) list.push(partyColor);
        allocatedColors.set(tid, list);
        remaining -= put;
      }
    }
    // If a party somehow exceeds nominal physical seats on an unjoined table, cap avatars on primary line
    if (remaining > 0 && order.length > 0) {
      const fallbackId = order[0];
      allocated.set(fallbackId, (allocated.get(fallbackId) ?? 0) + remaining);
      const list = allocatedColors.get(fallbackId) ?? [];
      for (let k = 0; k < remaining; k++) list.push(partyColor);
      allocatedColors.set(fallbackId, list);
    }
  }

  const seatedPax = tokens.reduce((sum, t) => sum + getTokenPax(t), 0);
  const cap = getCap(tableId);
  const rawTableSeatedPax = allocated.get(tableId) ?? 0;
  // Keep actual seated count un-clamped so 3D renders dynamic extra chairs & elastic booth seating
  const tableSeatedPax = rawTableSeatedPax;
  const tableExtraChairs = Math.max(0, rawTableSeatedPax - cap);
  const seatColors = allocatedColors.get(tableId) ?? [];
  const isVacant = tokens.length === 0;
  const extraChairs = !isVacant ? Math.max(0, seatedPax - groupCapacity) : 0;
  const isBenchFull =
    !isVacant &&
    Boolean(benchFullTableIds && groupTableIds.some((id) => benchFullTableIds.has(id)));
  const rawSpareSeats = Math.max(0, groupCapacity - seatedPax);
  const spareSeats = isBenchFull ? 0 : rawSpareSeats;
  const isFull = !isVacant && (isBenchFull || seatedPax >= groupCapacity);
  const isPartiallyOccupied = seatedPax > 0 && spareSeats > 0;
  const isShared = tokens.length > 1;

  return {
    tokens,
    seatedPax,
    tableSeatedPax,
    seatColors,
    tokenColors,
    spareSeats,
    extraChairs,
    tableExtraChairs,
    isBenchFull,
    groupCapacity,
    groupTableIds,
    isVacant,
    isFull,
    isPartiallyOccupied,
    isShared,
  };
}

export function use3DTableState(
  tables: TableConfig[],
  allServingTokens: ServingToken[],
  preJoinedGroups: JoinedTableGroup[] = [],
  benchFullTableIds?: ReadonlySet<number>
) {
  // Build tableTokensMap (deduplicated by getTokenKey across assigned & shared lines)
  const tableTokensMap = useMemo(() => {
    const map = new Map<number, ServingToken[]>();
    for (const t of allServingTokens) {
      const completed = t.completed_lines ?? [];
      const key = getTokenKey(t);
      if (
        t.assigned_line !== null &&
        t.assigned_line !== undefined &&
        !completed.includes(t.assigned_line)
      ) {
        const list = map.get(t.assigned_line) || [];
        if (!list.some((x) => getTokenKey(x) === key)) {
          list.push(t);
        }
        map.set(t.assigned_line, list);
      }
      for (const sl of t.shared_lines ?? []) {
        if (!completed.includes(sl)) {
          const list = map.get(sl) || [];
          if (!list.some((x) => getTokenKey(x) === key)) {
            list.push(t);
          }
          map.set(sl, list);
        }
      }
    }
    return map;
  }, [allServingTokens]);

  // Compute occupancy for a single table or its joined table group
  const getOccupancy = (tableId: number, capacity: number): TableOccupancy => {
    const stats = resolveJoinedGroupStats(
      tableId,
      capacity,
      tables,
      tableTokensMap,
      preJoinedGroups,
      benchFullTableIds
    );
    const primaryToken = stats.tokens[0] ?? null;
    const elapsedMins = stats.tokens.reduce(
      (max, tok) => Math.max(max, getElapsedMinutes(tok.served_at)),
      0
    );
    const isLingering = !stats.isVacant && elapsedMins >= LINGERING_THRESHOLD_MINS;
    const isExtended = !stats.isVacant && elapsedMins >= EXTENDED_THRESHOLD_MINS && elapsedMins < LINGERING_THRESHOLD_MINS;

    // Token's active tables (assigned + shared minus completed, excluding removed tables)
    const tokenTables: number[] = (() => {
      if (stats.groupTableIds.length > 1) return stats.groupTableIds;
      if (!primaryToken) return [tableId];
      const knownTableIds = new Set(tables.map((t) => t.id));
      knownTableIds.add(tableId);
      const completed = primaryToken.completed_lines ?? [];
      const list: number[] = [];
      if (
        primaryToken.assigned_line !== null &&
        primaryToken.assigned_line !== undefined &&
        !completed.includes(primaryToken.assigned_line) &&
        knownTableIds.has(primaryToken.assigned_line)
      ) {
        list.push(primaryToken.assigned_line);
      }
      for (const sl of primaryToken.shared_lines ?? []) {
        if (!completed.includes(sl) && !list.includes(sl) && knownTableIds.has(sl)) {
          list.push(sl);
        }
      }
      return list.length > 0 ? list : [tableId];
    })();

    const isMerged = !stats.isVacant && tokenTables.length > 1;
    const paymentStatus: "pending" | "unpaid" | "paid" = stats.tokens.some(
      (t) => t.payment_status === "unpaid"
    )
      ? "unpaid"
      : stats.tokens.length > 0 && stats.tokens.every((t) => t.payment_status === "paid")
      ? "paid"
      : "pending";

    return {
      ...stats,
      isMerged,
      primaryToken,
      elapsedMins,
      isLingering,
      isExtended,
      tokenTables,
      paymentStatus,
    };
  };

  const vacantTables = useMemo(
    () =>
      tables.filter(
        (t) =>
          resolveJoinedGroupStats(t.id, t.capacity, tables, tableTokensMap, preJoinedGroups, benchFullTableIds).isVacant
      ),
    [tables, tableTokensMap, preJoinedGroups, benchFullTableIds]
  );

  return {
    tableTokensMap,
    getOccupancy,
    vacantTables,
  };
}
