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

  const dx = Math.abs((a.x ?? 0) - (b.x ?? 0));
  const dz = Math.abs((a.z ?? 0) - (b.z ?? 0));

  const reachX = (dimsA.tableW + dimsB.tableW) / 2 + 3.4;
  const reachZ = (dimsA.tableD + dimsB.tableD) / 2 + 3.4;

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

  return candidates
    .filter((c) => c.id !== anchorId)
    .map((candidate) => {
      const candEntry = flatFloorTables.find((entry) => entry.table.id === candidate.id);
      if (!anchorEntry || !candEntry || anchorEntry.floorId !== candEntry.floorId) {
        return {
          ...candidate,
          isNeighbor: false,
          distance: Number.MAX_SAFE_INTEGER,
        };
      }
      const distance = tableCenterDistance(anchorEntry.table, candEntry.table);
      const isNeighbor = areTablesNeighbors(anchorEntry.table, candEntry.table);
      return {
        ...candidate,
        isNeighbor,
        distance,
      };
    })
    .sort((a, b) => {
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

  const sorted = getSortedNeighborCandidates(anchor.id, vacantTables, floors).filter((c) => {
    if (sameFloorTableIds) return sameFloorTableIds.has(c.id);
    if (anchor.section && c.section) {
      return anchor.section.trim().toLowerCase() === c.section.trim().toLowerCase();
    }
    return true;
  });

  if (sorted.length === 0) return null;

  const shortfall = neededPax - anchor.capacity;
  // Prefer a single closest neighbor that immediately satisfies the shortfall (e.g. T13 4p + T14 4p for 6p)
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

  // Adjacency map built from joinedWith + joinedGroupId across both layout and plainTables
  const adjacency = new Map<number, Set<number>>();
  const ensure = (id: number) => {
    if (!adjacency.has(id)) adjacency.set(id, new Set());
    return adjacency.get(id)!;
  };

  const groupBuckets = new Map<string, number[]>();
  const allSources: TableConfig[] = [
    ...plainTables,
    ...floors.flatMap((f) => f.tables),
  ];

  for (const tbl of allSources) {
    if (Array.isArray(tbl.joinedWith) && tbl.joinedWith.length > 0) {
      for (const peerId of tbl.joinedWith) {
        if (peerId !== tbl.id) {
          ensure(tbl.id).add(peerId);
          ensure(peerId).add(tbl.id);
        }
      }
    }
    if (tbl.joinedGroupId) {
      const list = groupBuckets.get(tbl.joinedGroupId) || [];
      if (!list.includes(tbl.id)) list.push(tbl.id);
      groupBuckets.set(tbl.joinedGroupId, list);
    }
  }

  for (const ids of groupBuckets.values()) {
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        ensure(ids[i]).add(ids[j]);
        ensure(ids[j]).add(ids[i]);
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
          if (entry) return entry.table;
          const plain = plainTables.find((t) => t.id === id);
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
        const floorId = floorByTableId.get(component[0])?.floorId || groupTables[0].section || "ground";
        groups.push({
          groupId: groupTables[0].joinedGroupId || `joined_${component.join("_")}`,
          tableIds: component,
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
  },
  preJoinedGroups: JoinedTableGroup[]
): Array<{ a: FloorTable; b: FloorTable; isOccupied: boolean; totalSeats: number }> {
  const edgeMap = new Map<string, { a: FloorTable; b: FloorTable; isOccupied: boolean; totalSeats: number }>();
  const tableById = new Map(floorTables.map((t) => [t.id, t]));

  const addEdge = (a: FloorTable, b: FloorTable, isOccupied: boolean, totalSeats: number) => {
    const key = a.id < b.id ? `${a.id}-${b.id}` : `${b.id}-${a.id}`;
    const existing = edgeMap.get(key);
    edgeMap.set(key, {
      a: a.id < b.id ? a : b,
      b: a.id < b.id ? b : a,
      isOccupied: Boolean(existing?.isOccupied || isOccupied),
      totalSeats: Math.max(existing?.totalSeats ?? 0, totalSeats),
    });
  };

  // 1. Pre-joined table groups stored on the floor
  for (const grp of preJoinedGroups) {
    const onThisFloor = grp.tableIds
      .map((id) => tableById.get(id))
      .filter((t): t is FloorTable => Boolean(t));
    if (onThisFloor.length < 2) continue;
    const isOccupied = onThisFloor.some((t) => !getOccupancy(t.id, t.capacity).isVacant);
    const totalSeats = onThisFloor.reduce((sum, t) => sum + (t.capacity || 0), 0);
    for (const [a, b] of buildJoinedEdges(onThisFloor)) {
      addEdge(a, b, isOccupied, totalSeats);
    }
  }

  // 2. Actively merged serving tokens (assigned_line + shared_lines)
  const seenTokens = new Set<number>();
  for (const tbl of floorTables) {
    const occ = getOccupancy(tbl.id, tbl.capacity);
    if (occ.isMerged && occ.primaryToken && !seenTokens.has(occ.primaryToken.token_number)) {
      seenTokens.add(occ.primaryToken.token_number);
      const linked = occ.tokenTables
        .map((id) => tableById.get(id))
        .filter((t): t is FloorTable => Boolean(t));
      if (linked.length >= 2) {
        const totalSeats = linked.reduce((sum, t) => sum + (t.capacity || 0), 0);
        for (const [a, b] of buildJoinedEdges(linked)) {
          addEdge(a, b, true, totalSeats);
        }
      }
    }
  }

  return Array.from(edgeMap.values());
}
