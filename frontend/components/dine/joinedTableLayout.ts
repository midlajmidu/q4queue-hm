import type { FloorTable } from "./hooks/useFloorLayout";
import { getTableDimensions } from "./tableDimensions";
import type { JoinedTableGroup } from "./tableNeighbors";

export interface ChairSlot {
  position: [number, number, number];
  rotation: number;
  isExtra?: boolean;
}

export interface NeighborSeamInfo {
  shape: "square" | "round" | "booth";
  /** Full table width along the cluster join axis (local X) */
  width: number;
  /** Full table depth perpendicular to the cluster join axis (local Z) */
  depth: number;
}

export interface JoinedSeamSpec {
  left?: NeighborSeamInfo | null;
  right?: NeighborSeamInfo | null;
}

export interface JoinedTableRenderOverride {
  tableId: number;
  clusterId: string;
  clusterTableIds: number[];
  x: number;
  z: number;
  /** Degrees around Y axis: 0 for horizontal (+X) join, -90 so local +X points along world +Z */
  rotation: number;
  axis: "x" | "z";
  tableW: number;
  tableD: number;
  seam: JoinedSeamSpec;
  isOccupied: boolean;
  isLingering: boolean;
  isSelected: boolean;
  clusterSeatedPax: number;
  clusterCapacity: number;
  clusterExtraChairs: number;
  /** True on the single table segment chosen to display the combined occupancy label */
  showClusterCountLabel: boolean;
}

export interface FloorJoinedOccupancy {
  isVacant: boolean;
  isLingering?: boolean;
  isMerged: boolean;
  tokenTables: number[];
  seatedPax: number;
  tableSeatedPax: number;
  extraChairs: number;
  tableExtraChairs: number;
}

/** Small visual hairline gap so pushed-together tables still read as real distinct tables. */
export const JOIN_SEAM_GAP = 0.025;

const BOOTH_BENCH_HALF_REACH = 1.44; // tableD/2 (0.60) + bench center offset (0.35) + seat/back half (0.21) + chair clearance (0.28)
const CHAIR_RADIUS_CLEARANCE = 0.34;
const ROUND_CHAIR_OFFSET = 0.52;
const STANDARD_SIDE_OFFSET = 0.46;
const STANDARD_END_OFFSET = 0.46;
const BOOTH_SEAT_OFFSET = 0.33;

export function normalizeShape(shape?: FloorTable["shape"]): "square" | "round" | "booth" {
  if (shape === "round") return "round";
  if (shape === "booth") return "booth";
  return "square";
}

/**
 * Computes the angular exclusion half-angle (radians) around a neighbor direction
 * (+/- PI/2) on a round table so NO chair clips into the neighbor table or its benches.
 */
function computeRoundExclusionHalfAngle(
  radius: number,
  neighbor: NeighborSeamInfo
): number {
  const chairR = radius + ROUND_CHAIR_OFFSET;
  const centerGap = radius + (neighbor.shape === "round" ? neighbor.width / 2 : neighbor.width / 2) + JOIN_SEAM_GAP;
  const neighborBlockHalfZ =
    neighbor.shape === "booth"
      ? Math.max(neighbor.depth / 2 + 0.85, BOOTH_BENCH_HALF_REACH)
      : neighbor.shape === "round"
        ? neighbor.width / 2 + CHAIR_RADIUS_CLEARANCE
        : neighbor.depth / 2 + CHAIR_RADIUS_CLEARANCE;

  // Sweep candidate half-angles away from the neighbor axis and pick the smallest safe clearance
  for (let deg = 52; deg <= 118; deg += 2) {
    const rad = (deg * Math.PI) / 180;
    const chairAlong = chairR * Math.cos(rad);
    const chairPerp = chairR * Math.sin(rad);

    if (neighbor.shape === "round") {
      const nR = neighbor.width / 2;
      const distToNeighborCenter = Math.hypot(centerGap - chairAlong, chairPerp);
      // Clear neighbor tabletop AND leave breathing room past neighbor's edge
      if (distToNeighborCenter >= nR + 0.52) {
        return rad;
      }
    } else {
      // Flat edge of neighbor starts at along = radius + JOIN_SEAM_GAP
      const flatEdge = radius + JOIN_SEAM_GAP;
      const clearOfEdge = chairAlong + CHAIR_RADIUS_CLEARANCE <= flatEdge;
      const clearOfWidth = chairPerp >= neighborBlockHalfZ;
      if (clearOfEdge || clearOfWidth) {
        return rad;
      }
    }
  }
  return (118 * Math.PI) / 180;
}

/**
 * Distributes chairs cleanly around the outer free perimeter of a joined table segment,
 * suppressing any seats facing a touching neighbor seam (left = -X, right = +X).
 */
export function getJoinedChairSlots(
  capacity: number,
  rawShape: FloorTable["shape"],
  tableW: number,
  tableD: number,
  seatedCount = 0,
  seam: JoinedSeamSpec = {}
): ChairSlot[] {
  const shape = normalizeShape(rawShape);
  const baseCap = Math.max(0, Math.floor(capacity));
  const totalNeeded = Math.max(baseCap, Math.floor(seatedCount));
  if (totalNeeded <= 0) return [];

  const renderTotal = Math.min(totalNeeded, Math.max(baseCap + 6, 16));
  const hasLeft = Boolean(seam.left);
  const hasRight = Boolean(seam.right);

  // ── Booth: benches live on +/-Z, open ends live on +/-X, so benches never clip seams ──
  if (shape === "booth") {
    const perSideA = Math.ceil(renderTotal / 2);
    const perSideB = Math.floor(renderTotal / 2);
    const spacingA = tableW / (perSideA + 1);
    const spacingB = tableW / (perSideB + 1);
    const slots: ChairSlot[] = [];
    for (let i = 0; i < perSideA; i++) {
      slots.push({
        position: [-tableW / 2 + spacingA * (i + 1), 0, tableD / 2 + BOOTH_SEAT_OFFSET],
        rotation: Math.PI,
        isExtra: false,
      });
    }
    for (let i = 0; i < perSideB; i++) {
      slots.push({
        position: [-tableW / 2 + spacingB * (i + 1), 0, -(tableD / 2 + BOOTH_SEAT_OFFSET)],
        rotation: 0,
        isExtra: false,
      });
    }
    return slots;
  }

  // ── Round: place chairs ONLY around the free outer arc(s) away from touching neighbors ──
  if (shape === "round") {
    const radius = tableW / 2;
    const chairR = radius + ROUND_CHAIR_OFFSET;

    const placeOnArc = (startAngle: number, endAngle: number, count: number): number[] => {
      if (count <= 0) return [];
      const span = endAngle - startAngle;
      if (span <= 0.15) return [];
      return Array.from({ length: count }, (_, i) => startAngle + ((i + 0.5) * span) / count);
    };

    const angles: number[] = [];
    if (hasLeft && hasRight) {
      // Sandwiched middle round table: two symmetric outer arcs around +Z (0) and -Z (PI)
      const leftExcl = computeRoundExclusionHalfAngle(radius, seam.left!);
      const rightExcl = computeRoundExclusionHalfAngle(radius, seam.right!);

      // South arc (+Z = 0): between -PI/2 + leftExcl and +PI/2 - rightExcl
      const southStart = -Math.PI / 2 + leftExcl;
      const southEnd = Math.PI / 2 - rightExcl;
      // North arc (-Z = PI): between +PI/2 + rightExcl and 3*PI/2 - leftExcl
      const northStart = Math.PI / 2 + rightExcl;
      const northEnd = (3 * Math.PI) / 2 - leftExcl;

      const southCount = Math.ceil(renderTotal / 2);
      const northCount = Math.floor(renderTotal / 2);
      const southSafeSpan = Math.max(0.2, southEnd - southStart);
      const northSafeSpan = Math.max(0.2, northEnd - northStart);

      if (southEnd <= southStart || northEnd <= northStart) {
        // Ultra-tight tiny round sandwiched between huge booths: cluster straight on +Z / -Z
        angles.push(...placeOnArc(-0.35, 0.35, southCount));
        angles.push(...placeOnArc(Math.PI - 0.35, Math.PI + 0.35, northCount));
      } else {
        void southSafeSpan;
        void northSafeSpan;
        angles.push(...placeOnArc(southStart, southEnd, southCount));
        angles.push(...placeOnArc(northStart, northEnd, northCount));
      }
    } else if (hasRight) {
      // Neighbor on +X (+PI/2) -> free arc centered at -X (-PI/2 = 3*PI/2)
      const excl = computeRoundExclusionHalfAngle(radius, seam.right!);
      const start = Math.PI / 2 + excl;
      const end = (5 * Math.PI) / 2 - excl;
      angles.push(...placeOnArc(start, end, renderTotal));
    } else if (hasLeft) {
      // Neighbor on -X (-PI/2 = 3*PI/2) -> free arc centered at +X (+PI/2)
      const excl = computeRoundExclusionHalfAngle(radius, seam.left!);
      const start = -Math.PI / 2 + excl;
      const end = (3 * Math.PI) / 2 - excl;
      angles.push(...placeOnArc(start, end, renderTotal));
    } else {
      for (let i = 0; i < renderTotal; i++) {
        angles.push((i / renderTotal) * Math.PI * 2);
      }
    }

    return angles.map((angle, i) => ({
      position: [Math.sin(angle) * chairR, 0, Math.cos(angle) * chairR],
      rotation: angle + Math.PI,
      isExtra: i >= baseCap,
    }));
  }

  // ── Standard / Square: clear blocked inner ends, distribute along +/-Z & outer free end ──
  const sideOffset = tableD / 2 + STANDARD_SIDE_OFFSET;
  const endOffset = tableW / 2 + STANDARD_END_OFFSET;
  const freeEnds: Array<"left" | "right"> = [];
  if (!hasLeft) freeEnds.push("left");
  if (!hasRight) freeEnds.push("right");

  const distributeAlongSide = (count: number): number[] => {
    if (count <= 0) return [];
    if (count === 1) return [0];
    // Keep chairs cleanly inset from seam edges so neighboring segments never clip
    const inset = Math.min(0.32, tableW * 0.22);
    const usable = Math.max(0.1, tableW - inset * 2);
    const leftEdge = -tableW / 2 + inset;
    return Array.from({ length: count }, (_, i) => leftEdge + (usable * i) / (count - 1));
  };

  let sideA = 0;
  let sideB = 0;
  let useLeftEnd = false;
  let useRightEnd = false;
  let extraLeftEnd = false;
  let extraRightEnd = false;

  const baseSlotsCount = Math.min(baseCap, renderTotal);
  const extraCount = Math.max(0, renderTotal - baseSlotsCount);

  if (freeEnds.length === 0) {
    // Middle table sandwiched between left & right neighbors: all chairs go on +/-Z sides
    sideA = Math.ceil(baseSlotsCount / 2);
    sideB = Math.floor(baseSlotsCount / 2);
  } else {
    // Outer end table (1 free end, e.g. T2+T2, T2+T3, T2+T1):
    // Keep even capacities nicely balanced on +/-Z; place odd base seat at the outer end
    sideA = Math.floor(baseSlotsCount / 2);
    sideB = Math.floor(baseSlotsCount / 2);
    const rem = baseSlotsCount - sideA - sideB;
    if (rem >= 1 && freeEnds.includes("right")) useRightEnd = true;
    else if (rem >= 1 && freeEnds.includes("left")) useLeftEnd = true;
  }

  // Pull extra chairs up at open outer end first, then split evenly along +/-Z long sides
  let extraRem = extraCount;
  if (extraRem > 0 && freeEnds.includes("right") && !useRightEnd) {
    useRightEnd = true;
    extraRightEnd = true;
    extraRem -= 1;
  }
  if (extraRem > 0 && freeEnds.includes("left") && !useLeftEnd) {
    useLeftEnd = true;
    extraLeftEnd = true;
    extraRem -= 1;
  }
  const baseSideA = sideA;
  const baseSideB = sideB;
  sideA += Math.ceil(extraRem / 2);
  sideB += Math.floor(extraRem / 2);

  const slots: ChairSlot[] = [];
  const xsA = distributeAlongSide(sideA);
  const xsB = distributeAlongSide(sideB);

  for (let i = 0; i < xsA.length; i++) {
    slots.push({
      position: [xsA[i], 0, sideOffset],
      rotation: Math.PI,
      isExtra: i >= baseSideA,
    });
  }
  for (let i = 0; i < xsB.length; i++) {
    slots.push({
      position: [xsB[i], 0, -sideOffset],
      rotation: 0,
      isExtra: i >= baseSideB,
    });
  }
  if (useRightEnd) {
    slots.push({
      position: [endOffset, 0, 0],
      rotation: -Math.PI / 2,
      isExtra: extraRightEnd,
    });
  }
  if (useLeftEnd) {
    slots.push({
      position: [-endOffset, 0, 0],
      rotation: Math.PI / 2,
      isExtra: extraLeftEnd,
    });
  }

  return slots;
}

/**
 * Union-find connected components for joined table clusters on a single floor,
 * combining pre-joined groups AND active runtime merged serving tokens.
 */
function buildFloorClusters(
  floorTables: FloorTable[],
  getOccupancy: (tableId: number, capacity: number) => FloorJoinedOccupancy,
  preJoinedGroups: JoinedTableGroup[]
): FloorTable[][] {
  const tableById = new Map(floorTables.map((t) => [t.id, t]));
  const parent = new Map<number, number>();
  const find = (id: number): number => {
    let cur = id;
    while (parent.get(cur) !== cur) {
      cur = parent.get(cur)!;
    }
    let p = id;
    while (parent.get(p) !== cur) {
      const next = parent.get(p)!;
      parent.set(p, cur);
      p = next;
    }
    return cur;
  };
  const union = (a: number, b: number) => {
    if (!tableById.has(a) || !tableById.has(b)) return;
    if (!parent.has(a)) parent.set(a, a);
    if (!parent.has(b)) parent.set(b, b);
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(rb, ra);
  };

  for (const t of floorTables) {
    parent.set(t.id, t.id);
  }

  // 1. Pre-joined groups stored in floor_layout / table_config
  for (const grp of preJoinedGroups) {
    const onFloor = grp.tableIds.filter((id) => tableById.has(id));
    if (onFloor.length >= 2) {
      for (let i = 1; i < onFloor.length; i++) {
        union(onFloor[0], onFloor[i]);
      }
    }
  }

  // 2. Active runtime merged serving tokens (assigned_line + shared_lines)
  for (const tbl of floorTables) {
    const occ = getOccupancy(tbl.id, tbl.capacity);
    if (occ.isMerged && occ.tokenTables.length >= 2) {
      const onFloor = occ.tokenTables.filter((id) => tableById.has(id));
      if (onFloor.length >= 2) {
        for (let i = 1; i < onFloor.length; i++) {
          union(onFloor[0], onFloor[i]);
        }
      }
    }
  }

  const components = new Map<number, FloorTable[]>();
  for (const t of floorTables) {
    const root = find(t.id);
    const list = components.get(root) ?? [];
    list.push(t);
    components.set(root, list);
  }

  return Array.from(components.values()).filter((list) => list.length >= 2);
}

/**
 * Resolves render-time physically pushed-together positions, orientations, seams,
 * and shared color states for every joined cluster on a floor WITHOUT mutating
 * saved floor_layout coordinates.
 */
export function resolveFloorJoinedClusters(
  floorTables: FloorTable[],
  roomWidth: number,
  roomDepth: number,
  getOccupancy: (tableId: number, capacity: number) => FloorJoinedOccupancy,
  preJoinedGroups: JoinedTableGroup[],
  selectedTableId: number | null = null
): {
  overridesByTableId: Map<number, JoinedTableRenderOverride>;
  clusters: JoinedTableRenderOverride[][];
} {
  const overridesByTableId = new Map<number, JoinedTableRenderOverride>();
  const clusters: JoinedTableRenderOverride[][] = [];
  const rawClusters = buildFloorClusters(floorTables, getOccupancy, preJoinedGroups);

  for (const rawGroup of rawClusters) {
    const booths = rawGroup.filter((t) => normalizeShape(t.shape) === "booth");
    const xs = rawGroup.map((t) => t.x ?? 0);
    const zs = rawGroup.map((t) => t.z ?? 0);
    const spanX = Math.max(...xs) - Math.min(...xs);
    const spanZ = Math.max(...zs) - Math.min(...zs);

    // Choose straight axis: if any booth is present, align along booth open-end axis;
    // otherwise pick dominant spread axis (no ugly diagonal slanted joins).
    let axis: "x" | "z" = spanX >= spanZ ? "x" : "z";
    if (booths.length > 0) {
      let horizVotes = 0;
      let vertVotes = 0;
      for (const b of booths) {
        const deg = (((b.rotation ?? 0) % 180) + 180) % 180;
        if (deg >= 45 && deg <= 135) vertVotes += 1;
        else horizVotes += 1;
      }
      axis = vertVotes > horizVotes ? "z" : "x";
    }

    // Order tables naturally along the chosen axis (stable tie-break by id)
    const ordered = [...rawGroup].sort((a, b) => {
      const diff = axis === "x" ? (a.x ?? 0) - (b.x ?? 0) : (a.z ?? 0) - (b.z ?? 0);
      if (Math.abs(diff) > 0.05) return diff;
      return a.id - b.id;
    });

    const dimsList = ordered.map((t) => {
      const shape = normalizeShape(t.shape);
      const dims = getTableDimensions(t.capacity, shape, t.width, t.depth);
      return { shape, tableW: dims.tableW, tableD: dims.tableD };
    });

    const totalLength =
      dimsList.reduce((sum, d) => sum + d.tableW, 0) +
      JOIN_SEAM_GAP * Math.max(0, ordered.length - 1);
    const maxPerpHalf = Math.max(
      ...dimsList.map((d) =>
        d.shape === "booth"
          ? d.tableD / 2 + 1.15
          : d.shape === "round"
            ? d.tableW / 2 + ROUND_CHAIR_OFFSET + 0.35
            : d.tableD / 2 + STANDARD_SIDE_OFFSET + 0.35
      )
    );
    const outerEndPad = Math.max(
      dimsList[0].shape === "round" ? ROUND_CHAIR_OFFSET + 0.35 : STANDARD_END_OFFSET + 0.35,
      dimsList[dimsList.length - 1].shape === "round" ? ROUND_CHAIR_OFFSET + 0.35 : STANDARD_END_OFFSET + 0.35
    );

    const avgX = xs.reduce((s, v) => s + v, 0) / xs.length;
    const avgZ = zs.reduce((s, v) => s + v, 0) / zs.length;

    // Clamp centroid safely inside room walls
    let centerX = avgX;
    let centerZ = avgZ;
    if (axis === "x") {
      const minCX = totalLength / 2 + outerEndPad + 0.6;
      const maxCX = Math.max(minCX, roomWidth - (totalLength / 2 + outerEndPad + 0.6));
      centerX = Math.max(minCX, Math.min(maxCX, avgX));
      const minCZ = maxPerpHalf + 0.8;
      const maxCZ = Math.max(minCZ, roomDepth - (maxPerpHalf + 1.1));
      centerZ = Math.max(minCZ, Math.min(maxCZ, avgZ));
    } else {
      const minCX = maxPerpHalf + 0.8;
      const maxCX = Math.max(minCX, roomWidth - (maxPerpHalf + 0.8));
      centerX = Math.max(minCX, Math.min(maxCX, avgX));
      const minCZ = totalLength / 2 + outerEndPad + 0.8;
      const maxCZ = Math.max(minCZ, roomDepth - (totalLength / 2 + outerEndPad + 1.2));
      centerZ = Math.max(minCZ, Math.min(maxCZ, avgZ));
    }

    const occs = ordered.map((t) => getOccupancy(t.id, t.capacity));
    const isOccupied = occs.some((o) => !o.isVacant);
    const isLingering = occs.some((o) => Boolean(o.isLingering));
    const isSelected = selectedTableId !== null && ordered.some((t) => t.id === selectedTableId);
    const clusterCapacity = ordered.reduce((sum, t) => sum + (t.capacity || 0), 0);
    // Avoid double-counting shared tokens across tables: occ.seatedPax on a joined group already reports total group pax
    const clusterSeatedPax = occs.reduce((max, o) => Math.max(max, o.seatedPax || 0), 0);
    const clusterExtraChairs = Math.max(0, clusterSeatedPax - clusterCapacity);
    const clusterTableIds = ordered.map((t) => t.id);
    const clusterId = `cluster_${[...clusterTableIds].sort((a, b) => a - b).join("_")}`;
    const labelIndex = Math.floor((ordered.length - 1) / 2);

    // Three.js rotation: 0 keeps local +X along world +X; -90 maps local +X to world +Z
    const rotation = axis === "x" ? 0 : -90;
    let cursor = -totalLength / 2;
    const placedGroup: JoinedTableRenderOverride[] = [];

    for (let i = 0; i < ordered.length; i++) {
      const t = ordered[i];
      const d = dimsList[i];
      const offsetAlong = cursor + d.tableW / 2;
      cursor += d.tableW + JOIN_SEAM_GAP;

      const leftInfo: NeighborSeamInfo | null =
        i > 0
          ? { shape: dimsList[i - 1].shape, width: dimsList[i - 1].tableW, depth: dimsList[i - 1].tableD }
          : null;
      const rightInfo: NeighborSeamInfo | null =
        i < ordered.length - 1
          ? { shape: dimsList[i + 1].shape, width: dimsList[i + 1].tableW, depth: dimsList[i + 1].tableD }
          : null;

      const override: JoinedTableRenderOverride = {
        tableId: t.id,
        clusterId,
        clusterTableIds,
        x: axis === "x" ? centerX + offsetAlong : centerX,
        z: axis === "x" ? centerZ : centerZ + offsetAlong,
        rotation,
        axis,
        tableW: d.tableW,
        tableD: d.tableD,
        seam: { left: leftInfo, right: rightInfo },
        isOccupied,
        isLingering,
        isSelected,
        clusterSeatedPax,
        clusterCapacity,
        clusterExtraChairs,
        showClusterCountLabel: i === labelIndex,
      };

      overridesByTableId.set(t.id, override);
      placedGroup.push(override);
    }

    clusters.push(placedGroup);
  }

  return { overridesByTableId, clusters };
}
