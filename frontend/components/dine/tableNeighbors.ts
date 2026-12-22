import { ServingToken, TableConfig } from "@/types/api";
import { FloorLayout, FloorTable } from "./hooks/useFloorLayout";
import { getTableDimensions } from "./tableDimensions";

export interface JoinedTableGroup {
  groupId: string;
  tableIds: number[];
  tables: FloorTable[];
  totalCapacity: number;
  floorId: string;
}

/**
 * Euclidean center distance between two tables on the floor.
 */
export function tableCenterDistance(a: Pick<FloorTable, "x" | "z">, b: Pick<FloorTable, "x" | "z">): number {
  return Math.hypot((a.x ?? 0) - (b.x ?? 0), (a.z ?? 0) - (b.z ?? 0));
}

/**
 * Determines whether two tables on the same floor are spatial neighbors
 * (adjacent horizontally, vertically, or diagonally with walking clearance).
 */
export function areTablesNeighbors(a: FloorTable, b: FloorTable): boolean {
  if (a.id === b.id) return false;
  const dimsA = getTableDimensions(a.capacity, a.shape ?? "square", a.width, a.depth);
  const dimsB = getTableDimensions(b.capacity, b.shape ?? "square", b.width, b.depth);

  const rotatedExtents = (w: number, d: number, deg = 0) => {
    const rad = (deg * Math.PI) / 180;
    const c = Math.abs(Math.cos(rad));
    const s = Math.abs(Math.sin(rad));
    return { w: w * c + d * s, d: w * s + d * c };
  };
  const extA = rotatedExtents(dimsA.tableW, dimsA.tableD, a.rotation);
  const extB = rotatedExtents(dimsB.tableW, dimsB.tableD, b.rotation);

  const dx = Math.abs((a.x ?? 0) - (b.x ?? 0));
  const dz = Math.abs((a.z ?? 0) - (b.z ?? 0));

  const reachX = (extA.w + extB.w) / 2 + 3.4;
  const reachZ = (extA.d + extB.d) / 2 + 3.4;

  // Same row or column neighbors or close diagonal neighbors
  return dx <= reachX && dz <= reachZ;
}

/**
 * Returns candidate tables sorted by physical proximity to `anchor` on the same floor,
 * prioritizing spatial neighbors first.
 */
export function getSortedNeighborCandidates<T extends TableConfig>(
  anchorId: number,
  candidates: T[],
  floors: FloorLayout[] = []
): Array<T & { isNeighbor: boolean; distance: number }> {
  const flatFloorTables = floors.flatMap((f) => f.tables.map((t) => ({ floorId: f.id, table: t })));
  const anchorEntry = flatFloorTables.find((entry) => entry.table.id === anchorId);
  const anchorCandidate = candidates.find((c) => c.id === anchorId);
  const normalizeSec = (s?: string | null) => {
    const cleaned = (s ?? "").trim().toLowerCase();
    if (!cleaned || cleaned === "ground" || cleaned === "main dining" || cleaned === "ground floor") {
      return "ground";
    }
    return cleaned;
  };

  const results: Array<T & { isNeighbor: boolean; distance: number }> = [];
  for (const candidate of candidates) {
    if (candidate.id === anchorId) continue;
    if (floors.length > 0 && anchorEntry) {
      const candEntry = flatFloorTables.find((entry) => entry.table.id === candidate.id);
      if (!candEntry || anchorEntry.floorId !== candEntry.floorId) continue;
      results.push({
        ...candidate,
        isNeighbor: areTablesNeighbors(anchorEntry.table, candEntry.table),
        distance: tableCenterDistance(anchorEntry.table, candEntry.table),
      });
    } else if (floors.length > 0 && !anchorEntry) {
      // Fail closed when anchor isn't found on any known floor to prevent cross-floor leakage
      continue;
    } else if (!anchorCandidate) {
      continue;
    } else if (normalizeSec(anchorCandidate.section) !== normalizeSec(candidate.section)) {
      continue;
    } else {
      results.push({
        ...candidate,
        isNeighbor: false,
        distance: Number.MAX_SAFE_INTEGER,
      });
    }
  }

  return results.sort((a, b) => {
    if (a.isNeighbor !== b.isNeighbor) return a.isNeighbor ? -1 : 1;
    return a.distance - b.distance;
  });
}

/**
 * Given an anchor table smaller than `neededPax`, finds the closest combination
 * of vacant same-floor tables (starting with immediate neighbors) whose combined
 * capacity reaches at least `neededPax`.
 */
export function findSuggestedJoinCombo<T extends TableConfig>(
  anchor: T,
  neededPax: number,
  vacantTables: T[],
  floors: FloorLayout[] = []
): { tableIds: number[]; tables: T[]; totalCapacity: number } | null {
  if (neededPax <= anchor.capacity) {
    return { tableIds: [anchor.id], tables: [anchor], totalCapacity: anchor.capacity };
  }
  const sameFloorTableIds = (() => {
    const fl = floors.find((f) => f.tables.some((t) => t.id === anchor.id));
    return fl ? new Set(fl.tables.map((t) => t.id)) : null;
  })();

  const normalizeSec = (s?: string | null) => (s && s.trim() ? s.trim().toLowerCase() : "main dining");
  const sorted = getSortedNeighborCandidates(anchor.id, vacantTables, floors).filter((c) => {
    if (sameFloorTableIds) return sameFloorTableIds.has(c.id);
    return normalizeSec(anchor.section) === normalizeSec(c.section);
  });

  if (sorted.length === 0) return null;

  const shortfall = neededPax - anchor.capacity;
  // Prefer a single closest immediate neighbor that satisfies the shortfall first
  const singleNeighborFit = sorted.find((c) => c.isNeighbor && c.capacity >= shortfall);
  if (singleNeighborFit) {
    return {
      tableIds: [anchor.id, singleNeighborFit.id],
      tables: [anchor, singleNeighborFit],
      totalCapacity: anchor.capacity + singleNeighborFit.capacity,
    };
  }

  // Next check contiguous immediate neighbors before jumping to a distant single table
  const neighborsOnly = sorted.filter((c) => c.isNeighbor);
  if (neighborsOnly.length >= 2) {
    const pickedN: T[] = [];
    let sumN = anchor.capacity;
    for (const cand of neighborsOnly) {
      pickedN.push(cand);
      sumN += cand.capacity;
      if (sumN >= neededPax) {
        return {
          tableIds: [anchor.id, ...pickedN.map((p) => p.id)],
          tables: [anchor, ...pickedN],
          totalCapacity: sumN,
        };
      }
    }
  }

  // Fallback to any single same-floor table satisfying shortfall
  const singleFit = sorted.find((c) => c.capacity >= shortfall);
  if (singleFit) {
    return {
      tableIds: [anchor.id, singleFit.id],
      tables: [anchor, singleFit],
      totalCapacity: anchor.capacity + singleFit.capacity,
    };
  }

  // Otherwise accumulate closest neighbors until reaching neededPax (3+ tables merged)
  const picked: T[] = [];
  let sum = anchor.capacity;
  for (const cand of sorted) {
    picked.push(cand);
    sum += cand.capacity;
    if (sum >= neededPax) {
      return {
        tableIds: [anchor.id, ...picked.map((p) => p.id)],
        tables: [anchor, ...picked],
        totalCapacity: sum,
      };
    }
  }
  return null;
}

/**
 * Extracts all distinct connected pre-joined table groups from floor layout or table configs.
 */
export function getPreJoinedGroups(
  floors: FloorLayout[] = [],
  plainTables: TableConfig[] = []
): JoinedTableGroup[] {
  const floorByTableId = new Map<number, { floorId: string; table: FloorTable }>();
  for (const fl of floors) {
    for (const tbl of fl.tables) {
      floorByTableId.set(tbl.id, { floorId: fl.id, table: tbl });
    }
  }

  // Prefer plainTables as authoritative for join metadata & capacity when provided
  const plainById = new Map(plainTables.map((t) => [t.id, t]));
  const normalizeFallbackSec = (s?: string | null) => {
    const cleaned = (s ?? "").trim().toLowerCase();
    if (!cleaned || cleaned === "ground" || cleaned === "main dining" || cleaned === "ground floor") {
      return "ground";
    }
    return cleaned;
  };
  const hasFloors = floorByTableId.size > 0;
  const sameFloor = (idA: number, idB: number) => {
    if (!hasFloors) {
      const secA = normalizeFallbackSec(plainById.get(idA)?.section);
      const secB = normalizeFallbackSec(plainById.get(idB)?.section);
      return secA === secB;
    }
    const fA = floorByTableId.get(idA)?.floorId;
    const fB = floorByTableId.get(idB)?.floorId;
    return Boolean(fA && fB && fA === fB);
  };
  const validIdSet = plainTables.length > 0
    ? new Set(plainTables.map((t) => t.id))
    : new Set(floorByTableId.keys());

  // Adjacency map built from authoritative source without mixing across floors
  const adjacency = new Map<number, Set<number>>();
  const ensure = (id: number) => {
    if (!adjacency.has(id)) adjacency.set(id, new Set());
    return adjacency.get(id)!;
  };

  const groupBuckets = new Map<string, number[]>();
  const allSources: TableConfig[] = plainTables.length > 0
    ? plainTables
    : floors.flatMap((f) => f.tables);

  for (const tbl of allSources) {
    if (Array.isArray(tbl.joinedWith) && tbl.joinedWith.length > 0) {
      for (const peerId of tbl.joinedWith) {
        if (peerId !== tbl.id && validIdSet.has(peerId) && sameFloor(tbl.id, peerId)) {
          ensure(tbl.id).add(peerId);
          ensure(peerId).add(tbl.id);
        }
      }
    }
    if (tbl.joinedGroupId) {
      const floorKey = hasFloors
        ? (floorByTableId.get(tbl.id)?.floorId ?? "")
        : normalizeFallbackSec(tbl.section);
      if (hasFloors && !floorKey) continue;
      const bucketKey = `${floorKey}::${tbl.joinedGroupId}`;
      const list = groupBuckets.get(bucketKey) || [];
      if (!list.includes(tbl.id)) list.push(tbl.id);
      groupBuckets.set(bucketKey, list);
    }
  }

  for (const ids of groupBuckets.values()) {
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        if (sameFloor(ids[i], ids[j])) {
          ensure(ids[i]).add(ids[j]);
          ensure(ids[j]).add(ids[i]);
        }
      }
    }
  }

  const visited = new Set<number>();
  const groups: JoinedTableGroup[] = [];

  for (const startId of adjacency.keys()) {
    if (visited.has(startId)) continue;
    const queue = [startId];
    const component: number[] = [];
    visited.add(startId);

    while (queue.length > 0) {
      const curr = queue.shift()!;
      component.push(curr);
      for (const next of adjacency.get(curr) ?? []) {
        if (!visited.has(next)) {
          visited.add(next);
          queue.push(next);
        }
      }
    }

    if (component.length >= 2) {
      component.sort((a, b) => a - b);
      const groupTables = component
        .map((id) => {
          const entry = floorByTableId.get(id);
          const plain = plainById.get(id);
          if (entry && plain) {
            return {
              ...entry.table,
              name: plain.name,
              capacity: plain.capacity,
              section: plain.section,
              joinedWith: plain.joinedWith,
              joinedGroupId: plain.joinedGroupId,
            } as FloorTable;
          }
          if (entry && plainTables.length === 0) return entry.table;
          if (!plain) return null;
          return {
            ...plain,
            x: plain.x ?? 0,
            z: plain.z ?? 0,
            rotation: plain.rotation ?? 0,
            shape: plain.shape ?? "square",
          } as FloorTable;
        })
        .filter((t): t is FloorTable => Boolean(t));

      if (groupTables.length >= 2) {
        const validIds = groupTables.map((t) => t.id);
        const floorId = floorByTableId.get(validIds[0])?.floorId || groupTables[0].section || "ground";
        groups.push({
          groupId: groupTables[0].joinedGroupId || `joined_${validIds.join("_")}`,
          tableIds: validIds,
          tables: groupTables,
          totalCapacity: groupTables.reduce((sum, t) => sum + (t.capacity || 0), 0),
          floorId,
        });
      }
    }
  }

  return groups;
}

/**
 * Computes minimum-spanning neighbor edges to render physical 3D bridges
 * without ugly crossing laser beams.
 */
export function buildJoinedEdges(groupTables: FloorTable[]): Array<[FloorTable, FloorTable]> {
  if (groupTables.length < 2) return [];
  if (groupTables.length === 2) return [[groupTables[0], groupTables[1]]];

  const remaining = [...groupTables];
  const connected: FloorTable[] = [remaining.shift()!];
  const edges: Array<[FloorTable, FloorTable]> = [];

  while (remaining.length > 0) {
    let bestPair: [FloorTable, FloorTable] | null = null;
    let bestIdx = -1;
    let bestDist = Infinity;

    for (const src of connected) {
      for (let i = 0; i < remaining.length; i++) {
        const dst = remaining[i];
        const dist = tableCenterDistance(src, dst);
        if (dist < bestDist) {
          bestDist = dist;
          bestPair = [src, dst];
          bestIdx = i;
        }
      }
    }

    if (!bestPair || bestIdx < 0) break;
    edges.push(bestPair);
    connected.push(remaining.splice(bestIdx, 1)[0]);
  }

  return edges;
}

/**
 * Helper to derive active merged edges + pre-joined edges on a floor for 3D scene rendering.
 */
export function collectFloorJoinedEdges(
  floorTables: FloorTable[],
  getOccupancy: (tableId: number, capacity: number) => {
    isMerged: boolean;
    primaryToken: ServingToken | null;
    tokenTables: number[];
    isVacant: boolean;
    isLingering?: boolean;
  },
  preJoinedGroups: JoinedTableGroup[]
): Array<{ a: FloorTable; b: FloorTable; isOccupied: boolean; isLingering: boolean; totalSeats: number; showLabel: boolean }> {
  const edgeMap = new Map<string, { a: FloorTable; b: FloorTable; isOccupied: boolean; isLingering: boolean; totalSeats: number; showLabel: boolean }>();
  const tableById = new Map(floorTables.map((t) => [t.id, t]));

  const addEdge = (a: FloorTable, b: FloorTable, isOccupied: boolean, isLingering: boolean, totalSeats: number, showLabel: boolean) => {
    const key = a.id < b.id ? `${a.id}-${b.id}` : `${b.id}-${a.id}`;
    const existing = edgeMap.get(key);
    edgeMap.set(key, {
      a: a.id < b.id ? a : b,
      b: a.id < b.id ? b : a,
      isOccupied: Boolean(existing?.isOccupied || isOccupied),
      isLingering: Boolean(existing?.isLingering || isLingering),
      totalSeats: Math.max(existing?.totalSeats ?? 0, totalSeats),
      showLabel: Boolean(existing?.showLabel || showLabel),
    });
  };

  // 1. Pre-joined table groups stored on the floor
  for (const grp of preJoinedGroups) {
    const onThisFloor = grp.tableIds
      .map((id) => tableById.get(id))
      .filter((t): t is FloorTable => Boolean(t));
    if (onThisFloor.length < 2) continue;
    const isOccupied = onThisFloor.some((t) => !getOccupancy(t.id, t.capacity).isVacant);
    const isLingering = onThisFloor.some((t) => Boolean(getOccupancy(t.id, t.capacity).isLingering));
    const totalSeats = onThisFloor.reduce((sum, t) => sum + (t.capacity || 0), 0);
    const edges = buildJoinedEdges(onThisFloor);
    const labelIdx = Math.floor((edges.length - 1) / 2);
    edges.forEach(([a, b], idx) => {
      addEdge(a, b, isOccupied, isLingering, totalSeats, idx === labelIdx);
    });
  }

  // 2. Actively merged serving tokens (assigned_line + shared_lines)
  const seenTokens = new Set<string>();
  for (const tbl of floorTables) {
    const occ = getOccupancy(tbl.id, tbl.capacity);
    if (occ.isMerged && occ.primaryToken) {
      const tokKey = String(occ.primaryToken.id || occ.primaryToken.token_number);
      if (!seenTokens.has(tokKey)) {
        seenTokens.add(tokKey);
        const linked = occ.tokenTables
          .map((id) => tableById.get(id))
          .filter((t): t is FloorTable => Boolean(t));
        if (linked.length >= 2) {
          const isLingering = linked.some((t) => Boolean(getOccupancy(t.id, t.capacity).isLingering));
          const totalSeats = linked.reduce((sum, t) => sum + (t.capacity || 0), 0);
          const edges = buildJoinedEdges(linked);
          const labelIdx = Math.floor((edges.length - 1) / 2);
          edges.forEach(([a, b], idx) => {
            addEdge(a, b, true, isLingering, totalSeats, idx === labelIdx);
          });
        }
      }
    }
  }

  return Array.from(edgeMap.values());
}
