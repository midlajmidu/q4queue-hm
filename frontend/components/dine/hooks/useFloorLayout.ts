"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { getTableDimensions } from "../tableDimensions";
import { generateFloorId, resolveFloorFullName } from "../floorLabels";
import { api } from "@/lib/api";
import { TableConfig } from "@/types/api";

// ─── Types ───────────────────────────────────────────────────────────────────

export interface WallSegment {
  from: [number, number];
  to: [number, number];
  door?: { at: number; width: number };
  style?: "solid" | "glass" | "half_wall" | "doorway";
}

export interface DecorationItem {
  type:
    | "snake_plant"
    | "sofa_lounge"
    | "counter"
    | "railing"
    | "potted_palm"
    | "flower_pot"
    | "window";
  x: number;
  z: number;
  rotation?: number;
  from?: [number, number];
  to?: [number, number];
}

export interface FloorTable extends TableConfig {
  x: number;
  z: number;
  rotation: number;
  shape: "square" | "round" | "booth" | "banquet";
  joinedWith?: number[];
  joinedGroupId?: string | null;
}

export type FloorTheme = "city_daylight" | "dark_modern" | "warm_bistro" | "outdoor_patio";

export interface FloorLayout {
  id: string;
  name: string;
  theme: FloorTheme;
  room_width: number;
  room_depth: number;
  walls: WallSegment[];
  decorations: DecorationItem[];
  tables: FloorTable[];
  hasEntranceCounter?: boolean;
}

export interface RestaurantLayout {
  floors: FloorLayout[];
  viewMode?: "single_block" | "avenue";
}

export function createEmptyFloor(id: string, name: string): FloorLayout {
  return {
    id, name, theme: "dark_modern", room_width: 14, room_depth: 11,
    hasEntranceCounter: false, walls: [], decorations: [], tables: [],
  };
}

function compactLegacyFloor(floor: FloorLayout): FloorLayout {
  const { tables } = floor;
  const columns = Math.max(3, Math.ceil(Math.sqrt(tables.length)));
  const rows = Math.ceil(tables.length / columns);
  // Recognize the prior centered grid without moving hand-positioned tables.
  const cols = Math.ceil(Math.sqrt(tables.length));
  const oldRows = Math.ceil(tables.length / cols);
  const oldWidth = Math.max(10, 6 + (cols - 1) * 3.9);
  const oldDepth = Math.max(10.8, 7 + (oldRows - 1) * 3.9);
  const originalCompact = tables.length > 0 && !floor.walls.length &&
    floor.room_width === oldWidth && floor.room_depth === oldDepth &&
    tables.every((t, i) => {
      const row = Math.floor(i / cols);
      const rowSize = Math.min(cols, tables.length - row * cols);
      return Math.abs(t.x - (oldWidth / 2 + (i % cols - (rowSize - 1) / 2) * 3.9)) < 0.001 &&
        Math.abs(t.z - (oldDepth / 2 + (row - (oldRows - 1) / 2) * 3.9)) < 0.001;
    });
  if (originalCompact) {
    const packed = computeAutoLayout(tables);
    return { ...floor, room_width: packed.roomWidth, room_depth: packed.roomDepth, tables: packed.laidOutTables,
      decorations: floor.decorations.filter(item => !(item.type === "sofa_lounge" && item.x === 5 && item.z === 2))
        .map(item => ({ ...item, x: item.x > oldWidth / 2 ? item.x + packed.roomWidth - oldWidth : item.x,
          z: item.z > oldDepth / 2 ? item.z + packed.roomDepth - oldDepth : item.z })) };
  }
  if (!tables.length || floor.room_width !== 28 || floor.room_depth !== 28 || floor.walls.length) return floor;
  const original = tables.every((table, i) =>
    table.x === Math.round((3.5 + i % columns * 21 / (columns - 1)) * 2) / 2 &&
    table.z === (rows === 1 ? 13 : Math.round((3.5 + Math.floor(i / columns) * 18.5 / (rows - 1)) * 2) / 2));
  if (!original || floor.decorations.some(item => ![[2.2,2.2],[25.8,2.2],[5,2],[25.8,25.5]].some(([x,z]) => x === item.x && z === item.z))) return floor;
  const packed = computeAutoLayout(tables);
  return { ...floor, room_width: packed.roomWidth, room_depth: packed.roomDepth, tables: packed.laidOutTables,
    decorations: floor.decorations.map(item => ({ ...item, x: item.x > 14 ? packed.roomWidth - (28 - item.x) : item.x, z: item.z > 14 ? packed.roomDepth - (28 - item.z) : item.z })) };
}

export function readLegacyFloorLayout(queueId: string): RestaurantLayout | null {
  try {
    const saved = JSON.parse(localStorage.getItem(`floor_layout_${queueId}`) ?? "null") as RestaurantLayout | null;
    if (Array.isArray(saved?.floors) && saved.floors.length > 0 && saved.floors.every((floor) =>
      floor && Array.isArray(floor.tables) && Array.isArray(floor.walls) && Array.isArray(floor.decorations)
    )) return saved;
  } catch {}
  return null;
}

// ─── Proportional Square Auto-Layout Helper ─────────────────────────────────

function clearance(table: TableConfig) {
  const dims = getTableDimensions(table.capacity, table.shape ?? "square", table.width, table.depth);
  return Math.hypot(dims.tableW, dims.tableD) / 2 + 1.35;
}

function placeTable(floor: FloorLayout, table: FloorTable): FloorLayout {
  const radius = clearance(table);
  const margin = radius + 1.8;
  const width = Math.max(floor.room_width, margin * 2 + 1.5);
  let depth = Math.max(floor.room_depth, margin * 2 + 4.2);
  for (;;) {
    for (let z = margin; z <= depth - radius - 4.2; z += 0.9) {
      for (let x = margin; x <= width - margin; x += 0.9) {
        if (floor.tables.every(other => Math.hypot(other.x-x, other.z-z) >= radius + clearance(other)) &&
            floor.decorations.every(item => Math.hypot(item.x-x,item.z-z) >= radius + 1.4)) {
          return { ...floor, room_width: width, room_depth: depth, tables: [...floor.tables, { ...table, x, z }] };
        }
      }
    }
    depth += Math.max(5.8, radius * 2);
  }
}

export function computeAutoLayout(tables: TableConfig[]) {
  const count = tables.length;
  const cols = Math.ceil(Math.sqrt(Math.max(count, 1)));
  const rows = Math.max(1, Math.ceil(count / cols));
  const spacing = Math.max(5.8, ...tables.map(table => 2 * clearance(table)));
  const roomWidth = Math.max(12, 10.5 + (cols - 1) * spacing);
  const roomDepth = Math.max(13, 12.5 + (rows - 1) * spacing);
  const laidOutTables: FloorTable[] = tables.map((t, i) => {
    const row = Math.floor(i / cols);
    const inRow = Math.min(cols, count - row * cols);
    const x = roomWidth / 2 + (i % cols - (inRow - 1) / 2) * spacing;
    const z = roomDepth / 2 - 0.9 + (row - (rows - 1) / 2) * spacing;
    return {
      ...t,
      x,
      z,
      rotation: t.rotation ?? 0,
      shape:
        t.shape === "banquet"
          ? "square"
          : (t.shape ??
            (t.capacity >= 6
              ? "booth"
              : t.capacity <= 2
                ? "round"
                : "square")),
      width: t.width,
      depth: t.depth,
    };
  });

  return { cols, rows, roomWidth, roomDepth, laidOutTables };
}

// ─── Parse raw table_config JSONB into RestaurantLayout ───────────────────────

export function parseLayout(
  rawTableConfig: any,
  plainTables: TableConfig[]
): RestaurantLayout {
  let floorsToProcess: FloorLayout[] = [];

  const tableArr = Array.isArray(rawTableConfig) && rawTableConfig.length > 0
    ? rawTableConfig
    : plainTables;

  if (
    rawTableConfig &&
    typeof rawTableConfig === "object" &&
    Array.isArray(rawTableConfig.floors) &&
    rawTableConfig.floors.length > 0
  ) {
    floorsToProcess = rawTableConfig.floors;
  } else {
    // Partition tables into distinct floors if section is defined (case-insensitive)
    const sectionGroups = new Map<string, { label: string; tables: TableConfig[] }>();
    for (const t of tableArr) {
      const rawSec = (t.section && t.section.trim()) || "ground";
      const normKey = rawSec.toLowerCase();
      if (!sectionGroups.has(normKey)) {
        sectionGroups.set(normKey, { label: rawSec, tables: [] });
      }
      sectionGroups.get(normKey)!.tables.push(t);
    }

    if (sectionGroups.size > 1) {
      const usedIds: string[] = [];
      floorsToProcess = Array.from(sectionGroups.values()).map(({ label: secKey, tables: secTables }, idx) => {
        const { roomWidth, roomDepth, laidOutTables } = computeAutoLayout(secTables);
        const isGround = idx === 0 || secKey.toLowerCase() === "ground" || secKey.toLowerCase().includes("ground") || secKey.toLowerCase().includes("down");
        const resolvedName = resolveFloorFullName(secKey, [], idx + 1);
        const floorId = generateFloorId(resolvedName, usedIds);
        usedIds.push(floorId);

        return {
          id: floorId,
          name: resolvedName,
          theme: "dark_modern",
          room_width: roomWidth,
          room_depth: roomDepth,
          hasEntranceCounter: isGround,
          walls: [],
          decorations: [
            { type: "snake_plant", x: 2.2, z: 2.2, rotation: 0 },
            { type: "potted_palm", x: roomWidth - 2.2, z: 2.2, rotation: 0 },
            { type: "snake_plant", x: roomWidth - 2.2, z: roomDepth - 2.5, rotation: 0 },
          ],
          tables: laidOutTables.map((t) => ({ ...t, section: floorId })),
        };
      });
    } else {
      const { roomWidth, roomDepth, laidOutTables } = computeAutoLayout(tableArr);
      floorsToProcess = [
        {
          id: "ground",
          name: "Ground Floor",
          theme: "dark_modern",
          room_width: roomWidth,
          room_depth: roomDepth,
          hasEntranceCounter: true,
          walls: [],
          decorations: [
            { type: "snake_plant", x: 2.2, z: 2.2, rotation: 0 },
            { type: "potted_palm", x: roomWidth - 2.2, z: 2.2, rotation: 0 },
            { type: "snake_plant", x: roomWidth - 2.2, z: roomDepth - 2.5, rotation: 0 },
          ],
          tables: laidOutTables,
        },
      ];
    }
  }

  // Set of all table IDs already assigned to any floor
  const allAssignedTableIds = new Set<number>();
  floorsToProcess.forEach((f) => {
    (f.tables || []).forEach((t) => allAssignedTableIds.add(t.id));
  });

  const normSec = (v?: string | null) => (v && v.trim() ? v.trim().toLowerCase() : "");
  const isGroundAlias = (v: string) => v === "" || v === "ground" || v === "main dining" || v === "ground floor";

  const processedFloors = floorsToProcess.map((f, fi) => {
    const fId = f.id.toLowerCase();
    const fName = f.name.toLowerCase();
    // Only attach unassigned tables from plainTables to their designated section or first floor
    const existingTableMap = new Map((f.tables || []).map((t) => [t.id, t]));
    for (const pt of plainTables) {
      const isAssignedElsewhere = allAssignedTableIds.has(pt.id) && !existingTableMap.has(pt.id);
      if (isAssignedElsewhere) continue;

      const ptSec = normSec(pt.section);
      const matchesThisFloor =
        ptSec === fId ||
        ptSec === fName ||
        ((fi === 0 || fId === "ground") && isGroundAlias(ptSec) && !allAssignedTableIds.has(pt.id));

      if (!existingTableMap.has(pt.id) && matchesThisFloor) {
        allAssignedTableIds.add(pt.id);
        existingTableMap.set(pt.id, {
          ...pt,
          section: f.id,
          x: pt.x ?? 4.0,
          z: pt.z ?? 4.0,
          rotation: pt.rotation ?? 0,
          shape: pt.shape === "banquet" ? "square" : (pt.shape ?? (pt.capacity <= 2 ? "round" : pt.capacity >= 6 ? "booth" : "square")),
        });
      }
    }
    const allTables = Array.from(existingTableMap.values());
    return { ...f, tables: allTables };
  });

  // Fallback: attach any still-unmatched tables to the first floor rather than dropping them
  if (processedFloors.length > 0) {
    for (const pt of plainTables) {
      if (!allAssignedTableIds.has(pt.id)) {
        allAssignedTableIds.add(pt.id);
        const first = processedFloors[0];
        processedFloors[0] = placeTable(first, {
          ...pt,
          section: first.id,
          x: pt.x ?? 4.0,
          z: pt.z ?? 4.0,
          rotation: pt.rotation ?? 0,
          shape: pt.shape === "banquet" ? "square" : (pt.shape ?? (pt.capacity <= 2 ? "round" : pt.capacity >= 6 ? "booth" : "square")),
        });
      }
    }
  }

  return {
    viewMode: rawTableConfig?.viewMode || "single_block",
    floors: processedFloors,
  };
}

// ─── Hook ─────────────────────────────────────────────────────────────────────

function scrubJoinRefs(floors: FloorLayout[], isolatedIds: Set<number>): FloorLayout[] {
  if (isolatedIds.size === 0) return floors;
  // Pass 1: remove isolated IDs from peers' joinedWith lists
  const stripped = floors.map((f) => ({
    ...f,
    tables: f.tables.map((t) => {
      if (!t.joinedWith?.length) return t;
      const nextWith = t.joinedWith.filter((pid) => !isolatedIds.has(pid));
      if (nextWith.length === t.joinedWith.length) return t;
      return {
        ...t,
        joinedWith: nextWith.length > 0 ? nextWith : undefined,
        joinedGroupId: nextWith.length > 0 ? t.joinedGroupId : null,
      };
    }),
  }));
  // Pass 2: clear solo joinedGroupId when fewer than 2 tables on the same floor share it
  const groupCounts = new Map<string, number>();
  for (const f of stripped) {
    for (const t of f.tables) {
      if (t.joinedGroupId) {
        const key = `${f.id}::${t.joinedGroupId}`;
        groupCounts.set(key, (groupCounts.get(key) ?? 0) + 1);
      }
    }
  }
  return stripped.map((f) => ({
    ...f,
    tables: f.tables.map((t) => {
      if (!t.joinedGroupId) return t;
      const count = groupCounts.get(`${f.id}::${t.joinedGroupId}`) ?? 0;
      if (count < 2 && (!t.joinedWith || t.joinedWith.length === 0)) {
        return { ...t, joinedWith: undefined, joinedGroupId: null };
      }
      return t;
    }),
  }));
}

function normalizeTableConfigSnapshot(tables: TableConfig[]): string {
  return JSON.stringify(
    [...tables]
      .sort((a, b) => a.id - b.id)
      .map((t) => ({
        id: t.id,
        name: t.name,
        capacity: t.capacity,
        section: (t.section ?? "").trim(),
        shape: t.shape === "banquet" ? "square" : (t.shape ?? null),
        width: t.width ?? null,
        depth: t.depth ?? null,
        joinedWith: t.joinedWith ? [...t.joinedWith].sort((a, b) => a - b) : [],
        joinedGroupId: t.joinedGroupId ?? null,
      }))
  );
}

function normalizeLayoutSnapshot(layout: RestaurantLayout | null | undefined): string {
  if (!layout || !Array.isArray(layout.floors)) return "null";
  return JSON.stringify({
    viewMode: layout.viewMode || "single_block",
    floors: layout.floors.map((f) => ({
      id: f.id,
      name: f.name,
      theme: f.theme ?? "dark_modern",
      room_width: Math.round((f.room_width ?? 0) * 1000) / 1000,
      room_depth: Math.round((f.room_depth ?? 0) * 1000) / 1000,
      hasEntranceCounter: f.hasEntranceCounter ?? true,
      walls: (f.walls ?? []).map((w) => ({
        from: [Math.round((w.from?.[0] ?? 0) * 1000) / 1000, Math.round((w.from?.[1] ?? 0) * 1000) / 1000],
        to: [Math.round((w.to?.[0] ?? 0) * 1000) / 1000, Math.round((w.to?.[1] ?? 0) * 1000) / 1000],
        door: w.door ? { at: Math.round(w.door.at * 1000) / 1000, width: Math.round(w.door.width * 1000) / 1000 } : null,
        style: w.style ?? null,
      })),
      decorations: (f.decorations ?? []).map((d) => ({
        type: d.type,
        x: Math.round((d.x ?? 0) * 1000) / 1000,
        z: Math.round((d.z ?? 0) * 1000) / 1000,
        rotation: Math.round((d.rotation ?? 0) * 1000) / 1000,
        from: d.from ? [Math.round(d.from[0] * 1000) / 1000, Math.round(d.from[1] * 1000) / 1000] : null,
        to: d.to ? [Math.round(d.to[0] * 1000) / 1000, Math.round(d.to[1] * 1000) / 1000] : null,
      })),
      tables: [...(f.tables ?? [])]
        .sort((a, b) => a.id - b.id)
        .map((t) => ({
          id: t.id,
          name: t.name,
          capacity: t.capacity,
          section: (t.section ?? "").trim(),
          x: Math.round((t.x ?? 0) * 1000) / 1000,
          z: Math.round((t.z ?? 0) * 1000) / 1000,
          rotation: Math.round((t.rotation ?? 0) * 1000) / 1000,
          shape: t.shape === "banquet" ? "square" : (t.shape ?? "square"),
          width: t.width ?? null,
          depth: t.depth ?? null,
          joinedWith: t.joinedWith ? [...t.joinedWith].sort((a, b) => a - b) : [],
          joinedGroupId: t.joinedGroupId ?? null,
        })),
    })),
  });
}

export function reconcileTables(
  saved: RestaurantLayout,
  currentTables: TableConfig[],
  options?: { allowLegacyCompact?: boolean }
): RestaurantLayout {
    const configs = new Map(currentTables.map((table) => [table.id, table]));
    const isGroundAlias = (v: string) => v === "" || v === "ground" || v === "main dining" || v === "ground floor";
    const norm = (v?: string | null) => (v && v.trim() ? v.trim().toLowerCase() : "main dining");
    const savedCoords = new Map<number, Pick<FloorTable, "x" | "z" | "rotation" | "shape" | "width" | "depth">>();

    for (const f of saved.floors) {
      for (const t of f.tables) {
        savedCoords.set(t.id, { x: t.x, z: t.z, rotation: t.rotation, shape: t.shape, width: t.width, depth: t.depth });
      }
    }

    const baseFloors = options?.allowLegacyCompact ? saved.floors.map(compactLegacyFloor) : saved.floors;
    const floors: FloorLayout[] = baseFloors.map((floor) => {
      const fId = floor.id.toLowerCase();
      const fName = floor.name.toLowerCase();
      return {
        ...floor,
        theme: floor.theme ?? "dark_modern",
        tables: floor.tables.flatMap((table) => {
          const config = configs.get(table.id);
          if (!config) return [];
          const desiredSection = norm(config.section);
          const originalSection = norm(table.section || (fId === "ground" ? "Main Dining" : floor.id));
          const sameAsFloor =
            desiredSection === originalSection ||
            desiredSection === fId ||
            desiredSection === fName ||
            (fId === "ground" && isGroundAlias(desiredSection));
          if (!sameAsFloor) return [];
          configs.delete(table.id);
          const resolvedJoinedWith =
            config.joinedWith !== undefined
              ? config.joinedWith
              : config.joinedGroupId === null
              ? undefined
              : table.joinedWith;
          return [{
            ...table,
            ...(table.capacity !== config.capacity ? { width: undefined, depth: undefined } : {}),
            name: config.name,
            capacity: config.capacity,
            section: config.section,
            joinedWith: resolvedJoinedWith && resolvedJoinedWith.length > 0 ? resolvedJoinedWith : undefined,
            joinedGroupId: config.joinedGroupId !== undefined ? config.joinedGroupId : table.joinedGroupId,
          }];
        }),
      };
    });

    if (floors.length === 0) {
      return parseLayout(null, currentTables);
    }

    for (const table of configs.values()) {
      const section = table.section?.trim() || "Main Dining";
      const secLower = section.toLowerCase();
      let floor = floors.find(
        (entry) =>
          entry.id.toLowerCase() === secLower ||
          entry.name.toLowerCase() === secLower ||
          (entry.id.toLowerCase() === "ground" && isGroundAlias(secLower))
      );
      if (!floor && secLower !== "main dining") {
        const newId = generateFloorId(section, floors.map((f) => f.id));
        floor = createEmptyFloor(newId, resolveFloorFullName(section, floors, floors.length + 1));
        floors.push(floor);
      }
      floor ??= floors[0];
      const prior = savedCoords.get(table.id);
      const baseTable: FloorTable = prior
        ? {
            ...table,
            ...prior,
            joinedWith: table.joinedWith && table.joinedWith.length > 0 ? table.joinedWith : undefined,
            joinedGroupId: table.joinedGroupId !== undefined ? table.joinedGroupId : null,
          }
        : computeAutoLayout([...floor.tables, table]).laidOutTables.at(-1)!;
      Object.assign(floor, placeTable(floor, baseTable));
    }
    return { ...saved, floors };
}

export function useFloorLayout(queueId: string, plainTables: TableConfig[], sharedLayout?: RestaurantLayout | null) {
  const [layout, setLayout] = useState<RestaurantLayout>(() =>
    sharedLayout ?? parseLayout(null, plainTables)
  );
  const layoutRef = useRef<RestaurantLayout>(layout);
  layoutRef.current = layout;

  const [activeFloorId, setActiveFloorId] = useState<string>(() =>
    (sharedLayout?.floors?.[0]?.id ?? layout.floors[0]?.id ?? "ground")
  );
  const [isEditorMode, setEditorMode] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isDirty, setIsDirty] = useState(false);

  // Snapshot objects can be recreated on every token event. Compare only layout-relevant data.
  const savedFromSnapshot = useRef<string | null>(null);
  const preSaveSnapshot = useRef<string | null>(null);
  const lastQueueIdRef = useRef<string>(queueId);
  const layoutSnapshot = normalizeLayoutSnapshot(sharedLayout);
  const tableSnapshot = normalizeTableConfigSnapshot(plainTables);
  const snapshotPayload = JSON.stringify(sharedLayout ?? null);
  const tablePayload = JSON.stringify(plainTables);
  useEffect(() => {
    if (lastQueueIdRef.current !== queueId) {
      lastQueueIdRef.current = queueId;
      savedFromSnapshot.current = null;
      preSaveSnapshot.current = null;
    }
    if (isDirty) return;
    const incomingSig = `${layoutSnapshot}::${tableSnapshot}`;
    if (savedFromSnapshot.current === incomingSig) {
      preSaveSnapshot.current = null;
      return;
    }
    // Ignore stale pre-save props arriving before onUpdate() completes
    if (preSaveSnapshot.current && incomingSig === preSaveSnapshot.current) {
      return;
    }
    preSaveSnapshot.current = null;

    const currentTables = JSON.parse(tablePayload) as TableConfig[];
    const backendSaved = JSON.parse(snapshotPayload) as RestaurantLayout | null;
    let saved = backendSaved;
    let isLegacyLocal = false;
    if (saved) {
      savedFromSnapshot.current = incomingSig;
      try { localStorage.removeItem(`floor_layout_${queueId}`); } catch {}
    } else {
      saved = readLegacyFloorLayout(queueId);
      isLegacyLocal = Boolean(saved);
    }
    if (!saved?.floors?.length) {
      // Sync the editor with the latest queue configuration.
      setLayout(parseLayout(null, currentTables));
      return;
    }

    const reconciled = reconcileTables(saved, currentTables, { allowLegacyCompact: isLegacyLocal });
    layoutRef.current = reconciled;
    setLayout(reconciled);
  }, [queueId, layoutSnapshot, tableSnapshot, snapshotPayload, tablePayload, isDirty]);

  // Save layout back to backend (uses existing api.updateQueue)
  const saveLayout = useCallback(
    async (nextLayout: RestaurantLayout) => {
      setIsSaving(true);
      try {
        const isGroundAlias = (v: string) =>
          v === "" || v === "ground" || v === "main dining" || v === "ground floor";
        // Build a flat table_config array for backward compat with backend
        const flatTables: TableConfig[] = nextLayout.floors.flatMap((f) =>
          f.tables.map((t) => {
            const rawSec = t.section?.trim() ?? "";
            const section =
              f.id === "ground"
                ? (isGroundAlias(rawSec.toLowerCase()) ? (rawSec || "Main Dining") : "Main Dining")
                : f.id;
            return {
              ...t,
              section,
            };
          })
        );

        const configs = new Map(flatTables.map((table) => [table.id, table]));
        const layoutToSave: RestaurantLayout = {
          ...nextLayout,
          floors: nextLayout.floors.map((floor) => ({
            ...floor,
            tables: floor.tables.map((table) => ({ ...table, section: configs.get(table.id)?.section })),
          })),
        };
        await api.updateQueue(queueId, {
          table_config: flatTables,
          floor_layout: layoutToSave,
        });

        try { localStorage.removeItem(`floor_layout_${queueId}`); } catch {}
        preSaveSnapshot.current = `${layoutSnapshot}::${tableSnapshot}`;
        savedFromSnapshot.current = `${normalizeLayoutSnapshot(layoutToSave)}::${normalizeTableConfigSnapshot(flatTables)}`;
        layoutRef.current = layoutToSave;
        setLayout(layoutToSave);
        setIsDirty(false);
      } finally {
        setIsSaving(false);
      }
    },
    [queueId, layoutSnapshot, tableSnapshot]
  );

  const updateTable = useCallback(
    (floorId: string, tableId: number, updates: Partial<FloorTable>) => {
      setLayout((prev) => ({
        ...prev,
        floors: prev.floors.map((f) =>
          f.id !== floorId
            ? f
            : {
                ...f,
                tables: f.tables.map((t) =>
                  t.id !== tableId ? t : { ...t, ...(updates.capacity !== undefined || updates.shape !== undefined ? { width: undefined, depth: undefined } : {}), ...updates }
                ),
              }
        ),
      }));
      setIsDirty(true);
    },
    []
  );

  const addFloor = useCallback((name?: string) => {
    const prev = layoutRef.current;
    const floorName = name?.trim() || `Floor ${prev.floors.length + 1}`;
    const id = generateFloorId(floorName, prev.floors.map((f) => f.id));
    const nextLayout: RestaurantLayout = {
      ...prev,
      floors: [...prev.floors, createEmptyFloor(id, floorName)],
    };
    layoutRef.current = nextLayout;
    setLayout(nextLayout);
    setActiveFloorId(id);
    setIsDirty(true);
  }, []);

  const splitTables = useCallback(
    (fromFloorId: string, toFloorId: string, count: number) => {
      if (fromFloorId === toFloorId || count <= 0) return;
      setLayout((prev) => {
        const fromFloor = prev.floors.find((f) => f.id === fromFloorId);
        const toFloor = prev.floors.find((f) => f.id === toFloorId);
        if (!fromFloor || !toFloor || fromFloor.tables.length === 0) return prev;

        const countToMove = Math.min(count, fromFloor.tables.length);
        const tablesToMove = fromFloor.tables.slice(-countToMove);
        const remainingTables = fromFloor.tables.slice(0, fromFloor.tables.length - countToMove);
        const movedIds = new Set(tablesToMove.map((t) => t.id));

        let updatedTo = toFloor;
        for (const t of tablesToMove) {
          updatedTo = placeTable(updatedTo, {
            ...t,
            section: toFloorId,
            joinedWith: undefined,
            joinedGroupId: null,
          });
        }

        const nextFloors = prev.floors.map((f) => {
          if (f.id === fromFloorId) return { ...f, tables: remainingTables };
          if (f.id === toFloorId) return updatedTo;
          return f;
        });

        return {
          ...prev,
          floors: scrubJoinRefs(nextFloors, movedIds),
        };
      });
      setIsDirty(true);
    },
    []
  );

  const removeFloor = useCallback((floorId: string) => {
    const prev = layoutRef.current;
    const remaining = prev.floors.filter((f) => f.id !== floorId);
    if (remaining.length === 0 || remaining.length === prev.floors.length) return;
    const removed = prev.floors.find((f) => f.id === floorId);
    let targetFloor = remaining[0];
    if (removed && removed.tables.length > 0) {
      for (const tbl of removed.tables) {
        targetFloor = placeTable(targetFloor, {
          ...tbl,
          section: targetFloor.id,
          joinedWith: undefined,
          joinedGroupId: null,
        });
      }
    }
    const movedIds = new Set(removed?.tables.map((t) => t.id) ?? []);
    const nextFloors = scrubJoinRefs(
      [targetFloor, ...remaining.slice(1)],
      movedIds
    );
    const nextLayout: RestaurantLayout = { ...prev, floors: nextFloors };
    layoutRef.current = nextLayout;
    setLayout(nextLayout);
    setActiveFloorId((cur) => (cur === floorId ? nextFloors[0].id : cur));
    setIsDirty(true);
  }, []);

  const addDecoration = useCallback(
    (floorId: string, item: DecorationItem) => {
      setLayout((prev) => ({
        ...prev,
        floors: prev.floors.map((f) =>
          f.id !== floorId
            ? f
            : { ...f, decorations: [...f.decorations, item] }
        ),
      }));
      setIsDirty(true);
    },
    []
  );

  const removeDecoration = useCallback((floorId: string, index: number) => {
    setLayout((prev) => ({
      ...prev,
      floors: prev.floors.map((f) =>
        f.id !== floorId
          ? f
          : {
              ...f,
              decorations: f.decorations.filter((_, i) => i !== index),
            }
      ),
    }));
    setIsDirty(true);
  }, []);

  const addWall = useCallback((floorId: string, wall: WallSegment) => {
    setLayout((prev) => ({
      ...prev,
      floors: prev.floors.map((f) =>
        f.id !== floorId ? f : { ...f, walls: [...f.walls, wall] }
      ),
    }));
    setIsDirty(true);
  }, []);

  const removeWall = useCallback((floorId: string, index: number) => {
    setLayout((prev) => ({
      ...prev,
      floors: prev.floors.map((f) =>
        f.id !== floorId
          ? f
          : { ...f, walls: f.walls.filter((_, i) => i !== index) }
      ),
    }));
    setIsDirty(true);
  }, []);

  const updateWall = useCallback(
    (floorId: string, index: number, updates: Partial<WallSegment>) => {
      setLayout((prev) => ({
        ...prev,
        floors: prev.floors.map((f) =>
          f.id !== floorId
            ? f
            : {
                ...f,
                walls: f.walls.map((w, i) =>
                  i !== index ? w : { ...w, ...updates }
                ),
              }
        ),
      }));
      setIsDirty(true);
    },
    []
  );

  const updateDecoration = useCallback(
    (floorId: string, index: number, updates: Partial<DecorationItem>) => {
      setLayout((prev) => ({
        ...prev,
        floors: prev.floors.map((f) =>
          f.id !== floorId
            ? f
            : {
                ...f,
                decorations: f.decorations.map((d, i) =>
                  i !== index ? d : { ...d, ...updates }
                ),
              }
        ),
      }));
      setIsDirty(true);
    },
    []
  );

  const updateFloorMeta = useCallback(
    (
      floorId: string,
      updates: Partial<Pick<FloorLayout, "name" | "theme" | "room_width" | "room_depth" | "hasEntranceCounter">>
    ) => {
      setLayout((prev) => ({
        ...prev,
        floors: prev.floors.map((f) =>
          f.id !== floorId ? f : { ...f, ...updates }
        ),
      }));
      setIsDirty(true);
    },
    []
  );

  const makeSquarePlot = useCallback((floorId: string, customSize?: number) => {
    setLayout((prev) => ({
      ...prev,
      floors: prev.floors.map((f) => {
        if (f.id !== floorId) return f;
        const count = f.tables.length;
        const sideCount = Math.max(3, Math.ceil(Math.sqrt(count || 1)));
        const idealSquare = Math.max(computeAutoLayout(f.tables).roomWidth, computeAutoLayout(f.tables).roomDepth);
        const targetSide = Math.max(12, customSize || idealSquare);

        const cols = sideCount;
        const rows = Math.ceil((count || 1) / cols);
        const usableW = Math.max(2, targetSide - 8.5);
        const usableD = Math.max(2, targetSide - 10.5);
        const stepX = cols > 1 ? usableW / (cols - 1) : 0;
        const stepZ = rows > 1 ? usableD / (rows - 1) : 0;

        const regriddedTables = f.tables.map((t, idx) => {
          const c = idx % cols;
          const r = Math.floor(idx / cols);
          return {
            ...t,
            x: cols > 1 ? Math.round((4.25 + c * stepX) * 2) / 2 : targetSide / 2,
            z: rows > 1 ? Math.round((4.0 + r * stepZ) * 2) / 2 : targetSide / 2 - 1.0,
          };
        });

        return {
          ...f,
          room_width: targetSide,
          room_depth: targetSide,
          walls: [],
          decorations: [
            { type: "snake_plant", x: 2.2, z: 2.2, rotation: 0 },
            { type: "potted_palm", x: targetSide - 2.2, z: 2.2, rotation: 0 },
            { type: "snake_plant", x: targetSide - 2.2, z: targetSide - 2.5, rotation: 0 },
          ],
          tables: regriddedTables,
        };
      }),
    }));
    setIsDirty(true);
  }, []);

  const deleteTable = useCallback((floorId: string, tableId: number) => {
    setLayout((prev) => {
      const nextFloors = prev.floors.map((f) =>
        f.id !== floorId
          ? f
          : {
              ...f,
              tables: f.tables.filter((t) => t.id !== tableId),
            }
      );
      return {
        ...prev,
        floors: scrubJoinRefs(nextFloors, new Set([tableId])),
      };
    });
    setIsDirty(true);
  }, []);

  const addTable = useCallback(
    (floorId: string, custom?: Partial<FloorTable>): FloorTable | undefined => {
      const prev = layoutRef.current;
      const targetFloor = prev.floors.find((f) => f.id === floorId) ?? prev.floors[0];
      if (!targetFloor) return undefined;

      const allIds = prev.floors.flatMap((f) => f.tables.map((t) => t.id));
      const nextId = allIds.length > 0 ? Math.max(...allIds) + 1 : 1;

      const capacity = custom?.capacity ?? 4;
      const shape =
        custom?.shape ??
        (capacity <= 2 ? "round" : capacity >= 6 ? "booth" : "square");
      const name = custom?.name?.trim() || `T-${nextId}`;

      const newTable: FloorTable = {
        id: nextId,
        name,
        capacity,
        shape,
        section: targetFloor.id,
        x: 0,
        z: 0,
        rotation: custom?.rotation ?? 0,
        width: custom?.width,
        depth: custom?.depth,
      };

      const nextLayout: RestaurantLayout = {
        ...prev,
        floors: prev.floors.map((f) =>
          f.id === targetFloor.id ? placeTable(f, newTable) : f
        ),
      };
      layoutRef.current = nextLayout;
      setLayout(nextLayout);
      setIsDirty(true);
      return newTable;
    },
    []
  );

  const moveTableToFloor = useCallback(
    (tableId: number, fromFloorId: string, toFloorId: string) => {
      if (fromFloorId === toFloorId) return;
      setLayout((prev) => {
        let movedTable: FloorTable | undefined;
        const updated = prev.floors.map((f) => {
          if (f.id === fromFloorId) {
            movedTable = f.tables.find((t) => t.id === tableId);
            return { ...f, tables: f.tables.filter((t) => t.id !== tableId) };
          }
          return f;
        });
        if (!movedTable) return prev;

        const transferred: FloorTable = {
          ...movedTable,
          section: toFloorId,
          joinedWith: undefined,
          joinedGroupId: null,
        };

        const placed = updated.map((f) =>
          f.id === toFloorId ? placeTable(f, transferred) : f
        );
        return {
          ...prev,
          floors: scrubJoinRefs(placed, new Set([tableId])),
        };
      });
      setIsDirty(true);
    },
    []
  );

  const autoFitRoom = useCallback((floorId: string) => {
    setLayout((prev) => ({
      ...prev,
      floors: prev.floors.map((f) => {
        if (f.id !== floorId || f.tables.length === 0) return f;
        const getHalf = (t: FloorTable) => {
          const dims = getTableDimensions(t.capacity, t.shape ?? "square", t.width, t.depth);
          const rad = ((t.rotation ?? 0) * Math.PI) / 180;
          const c = Math.abs(Math.cos(rad));
          const s = Math.abs(Math.sin(rad));
          return {
            hx: (dims.tableW * c + dims.tableD * s) / 2,
            hz: (dims.tableW * s + dims.tableD * c) / 2,
          };
        };
        const maxX = Math.max(...f.tables.map((t) => t.x + getHalf(t).hx));
        const maxZ = Math.max(...f.tables.map((t) => t.z + getHalf(t).hz));
        return {
          ...f,
          room_width: Math.max(10, Math.ceil(maxX + 3.5)),
          room_depth: Math.max(10.8, Math.ceil(maxZ + 4.8)),
        };
      }),
    }));
    setIsDirty(true);
  }, []);

  const autoOrganizeFloor = useCallback((floorId: string) => {
    setLayout((prev) => ({
      ...prev,
      floors: prev.floors.map((f) => {
        if (f.id !== floorId || f.tables.length === 0) return f;
        const { roomWidth, roomDepth, laidOutTables } = computeAutoLayout(f.tables);
        return {
          ...f,
          room_width: roomWidth,
          room_depth: roomDepth,
          walls: [],
          tables: laidOutTables,
        };
      }),
    }));
    setIsDirty(true);
  }, []);

  const packTablesInside = useCallback((floorId: string) => {
    setLayout((prev) => ({
      ...prev,
      floors: prev.floors.map((f) => {
        if (f.id !== floorId || f.tables.length === 0) return f;
        const packed = computeAutoLayout(f.tables);
        return { ...f, room_width: packed.roomWidth, room_depth: packed.roomDepth, tables: packed.laidOutTables };
      }),
    }));
    setIsDirty(true);
  }, []);

  const viewMode: "single_block" | "avenue" = layout.viewMode || "single_block";

  const setViewMode = useCallback((mode: "single_block" | "avenue") => {
    setLayout((prev) => ({ ...prev, viewMode: mode }));
    setIsDirty(true);
  }, []);

  return {
    layout,
    setLayout,
    activeFloorId,
    setActiveFloorId,
    isEditorMode,
    setEditorMode,
    isSaving,
    isDirty,
    saveLayout,
    updateTable,
    addTable,
    deleteTable,
    addFloor,
    removeFloor,
    addDecoration,
    removeDecoration,
    updateDecoration,
    addWall,
    removeWall,
    updateWall,
    updateFloorMeta,
    makeSquarePlot,
    packTablesInside,
    autoFitRoom,
    autoOrganizeFloor,
    moveTableToFloor,
    splitTables,
    viewMode,
    setViewMode,
  };
}
