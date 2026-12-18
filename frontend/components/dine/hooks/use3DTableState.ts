"use client";

import { useMemo } from "react";
import { ServingToken, WaitingToken, TableConfig } from "@/types/api";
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
    const tA = a.served_at ? new Date(a.served_at).getTime() : 0;
    const tB = b.served_at ? new Date(b.served_at).getTime() : 0;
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
  const diffMs = Date.now() - new Date(isoString).getTime();
  return Math.max(0, Math.floor(diffMs / 60000));
}

export function getTokenPax(token: WaitingToken | ServingToken): number {
  if (token.pax_count && token.pax_count > 0) return token.pax_count;
  const cd = "custom_data" in token ? token.custom_data : undefined;
  if (cd && typeof cd === "object") {
    const val = cd.pax ?? cd.pax_count ?? cd.no_of_pax ?? cd.number_of_pax;
    if (val !== undefined && val !== null) {
      const parsed = parseInt(String(val), 10);
      if (!isNaN(parsed) && parsed > 0) return parsed;
    }
  }
  return 1;
}

export function resolveJoinedGroupStats(
  tableId: number,
  capacity: number,
  tables: TableConfig[],
  tableTokensMap: Map<number, ServingToken[]>,
  preJoinedGroups: JoinedTableGroup[] = []
) {
  const groupIds = new Set<number>([tableId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const grp of preJoinedGroups) {
      if (grp.tableIds.some((id) => groupIds.has(id))) {
        for (const id of grp.tableIds) {
          if (!groupIds.has(id)) {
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
          !groupIds.has(tok.assigned_line)
        ) {
          groupIds.add(tok.assigned_line);
          changed = true;
        }
        for (const sl of tok.shared_lines ?? []) {
          if (!completed.includes(sl) && !groupIds.has(sl)) {
            groupIds.add(sl);
            changed = true;
          }
        }
      }
    }
  }

  const groupTableIds = Array.from(groupIds).sort((a, b) => a - b);
  const isJoinedGroup = groupTableIds.length > 1;
  const groupCapacity = isJoinedGroup
    ? groupTableIds.reduce((sum, id) => {
        const found = tables.find((t) => t.id === id);
        return sum + (found ? found.capacity : id === tableId ? capacity : 0);
      }, 0)
    : capacity;

  const seenTokenKeys = new Set<string>();
  const tokens: ServingToken[] = [];
  for (const gid of groupTableIds) {
    for (const tok of tableTokensMap.get(gid) || []) {
      const key = String(tok.id || tok.token_number);
      if (!seenTokenKeys.has(key)) {
        seenTokenKeys.add(key);
        tokens.push(tok);
      }
    }
  }

  const getCap = (id: number) => {
    const found = tables.find((t) => t.id === id);
    return found ? found.capacity : id === tableId ? capacity : 0;
  };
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
  const tableSeatedPax = Math.min(cap, allocated.get(tableId) ?? 0);
  const seatColors = (allocatedColors.get(tableId) ?? []).slice(0, tableSeatedPax);
  const spareSeats = Math.max(0, groupCapacity - seatedPax);
  const isVacant = tokens.length === 0;
  const isFull = seatedPax >= groupCapacity;
  const isPartiallyOccupied = seatedPax > 0 && spareSeats > 0;
  const isShared = tokens.length > 1;

  return {
    tokens,
    seatedPax,
    tableSeatedPax,
    seatColors,
    tokenColors,
    spareSeats,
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
  preJoinedGroups: JoinedTableGroup[] = []
) {
  // Build tableTokensMap (same logic as DineTableGrid)
  const tableTokensMap = useMemo(() => {
    const map = new Map<number, ServingToken[]>();
    for (const t of allServingTokens) {
      const completed = t.completed_lines ?? [];
      if (
        t.assigned_line !== null &&
        t.assigned_line !== undefined &&
        !completed.includes(t.assigned_line)
      ) {
        const list = map.get(t.assigned_line) || [];
        list.push(t);
        map.set(t.assigned_line, list);
      }
      for (const sl of t.shared_lines ?? []) {
        if (!completed.includes(sl)) {
          const list = map.get(sl) || [];
          if (!list.some((x) => x.token_number === t.token_number)) {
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
      preJoinedGroups
    );
    const primaryToken = stats.tokens[0] ?? null;
    const elapsedMins = primaryToken
      ? getElapsedMinutes(primaryToken.served_at)
      : 0;
    const isLingering = !stats.isVacant && elapsedMins >= 60;
    const isExtended = !stats.isVacant && elapsedMins >= 45 && elapsedMins < 60;

    // Token's active tables (assigned + shared minus completed)
    const tokenTables: number[] = (() => {
      if (stats.groupTableIds.length > 1) return stats.groupTableIds;
      if (!primaryToken) return [tableId];
      const completed = primaryToken.completed_lines ?? [];
      const list: number[] = [];
      if (
        primaryToken.assigned_line !== null &&
        primaryToken.assigned_line !== undefined &&
        !completed.includes(primaryToken.assigned_line)
      ) {
        list.push(primaryToken.assigned_line);
      }
      for (const sl of primaryToken.shared_lines ?? []) {
        if (!completed.includes(sl) && !list.includes(sl)) {
          list.push(sl);
        }
      }
      return list;
    })();

    const isMerged = tokenTables.length > 1;

    return {
      ...stats,
      isMerged,
      primaryToken,
      elapsedMins,
      isLingering,
      isExtended,
      tokenTables,
      paymentStatus: primaryToken?.payment_status ?? "pending",
    };
  };

  const vacantTables = useMemo(
    () => tables.filter((t) => (tableTokensMap.get(t.id)?.length ?? 0) === 0),
    [tables, tableTokensMap]
  );

  return {
    tableTokensMap,
    getOccupancy,
    vacantTables,
  };
}
