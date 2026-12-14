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
  return Math.hypot(dims.tableW, dims.tableD) / 2 + 0.85;
}

function placeTable(floor: FloorLayout, table: FloorTable): FloorLayout {
  const radius = clearance(table);
  const margin = radius + 1.4;
  const width = Math.max(floor.room_width, margin * 2 + 1);
  let depth = Math.max(floor.room_depth, margin * 2 + 3.8);
  for (;;) {
    for (let z = margin; z <= depth - radius - 3.8; z += 0.8) {
      for (let x = margin; x <= width - margin; x += 0.8) {
        if (floor.tables.every(other => Math.hypot(other.x-x, other.z-z) >= radius + clearance(other)) &&
            floor.decorations.every(item => Math.hypot(item.x-x,item.z-z) >= radius + 1.2)) {
          return { ...floor, room_width: width, room_depth: depth, tables: [...floor.tables, { ...table, x, z }] };
        }
      }
    }
    depth += Math.max(4.6, radius * 2);
  }
}

export function computeAutoLayout(tables: TableConfig[]) {
  const count = tables.length;
  const cols = Math.ceil(Math.sqrt(Math.max(count, 1)));
  const rows = Math.max(1, Math.ceil(count / cols));
  const spacing = Math.max(4.6, ...tables.map(table => 2 * clearance(table)));
  const roomWidth = Math.max(10, 9 + (cols - 1) * spacing);
  const roomDepth = Math.max(10.8, 11 + (rows - 1) * spacing);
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
        t.shape ??
        (t.capacity >= 8
          ? "banquet"
          : t.capacity >= 6
            ? "booth"
            : t.capacity <= 2
              ? "round"
              : "square"),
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
    // Partition tables into distinct floors if section is defined
    const sectionGroups = new Map<string, TableConfig[]>();
    for (const t of tableArr) {
      const secKey = (t.section && t.section.trim()) || "ground";
      if (!sectionGroups.has(secKey)) {
        sectionGroups.set(secKey, []);
      }
      sectionGroups.get(secKey)!.push(t);
    }

    if (sectionGroups.size > 1) {
      floorsToProcess = Array.from(sectionGroups.entries()).map(([secKey, secTables], idx) => {
        const { roomWidth, roomDepth, laidOutTables } = computeAutoLayout(secTables);
        const isGround = idx === 0 || secKey === "ground" || secKey.toLowerCase().includes("ground") || secKey.toLowerCase().includes("down");
        const resolvedName = resolveFloorFullName(secKey, [], idx + 1);

        return {
          id: secKey,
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
          tables: laidOutTables,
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

  const processedFloors = floorsToProcess.map((f, fi) => {
    // Only attach unassigned tables from plainTables to their designated section or first floor
    const existingTableMap = new Map((f.tables || []).map((t) => [t.id, t]));
    for (const pt of plainTables) {
      const isAssignedElsewhere = allAssignedTableIds.has(pt.id) && !existingTableMap.has(pt.id);
      if (isAssignedElsewhere) continue;

      const matchesThisFloor =
        pt.section === f.id ||
        pt.section === f.name ||
        (!pt.section && fi === 0 && !allAssignedTableIds.has(pt.id));

      if (!existingTableMap.has(pt.id) && matchesThisFloor) {
        allAssignedTableIds.add(pt.id);
        existingTableMap.set(pt.id, {
          ...pt,
          section: f.id,
          x: pt.x ?? 4.0,
          z: pt.z ?? 4.0,
          rotation: pt.rotation ?? 0,
          shape: pt.shape ?? (pt.capacity <= 2 ? "round" : pt.capacity >= 8 ? "banquet" : "square"),
        });
      }
    }
    const allTables = Array.from(existingTableMap.values());
    return { ...f, tables: allTables };
  });

  return {
    viewMode: rawTableConfig?.viewMode || "single_block",
    floors: processedFloors,
  };
}

// ─── Hook ─────────────────────────────────────────────────────────────────────

export function reconcileTables(saved: RestaurantLayout, currentTables: TableConfig[]): RestaurantLayout {
    const configs = new Map(currentTables.map((table) => [table.id, table]));
    const floors: FloorLayout[] = saved.floors.map(compactLegacyFloor).map((floor) => ({
      ...floor,
      theme: floor.theme ?? "dark_modern",
      tables: floor.tables.flatMap((table) => {
        const config = configs.get(table.id);
        if (!config) return [];
        const desiredSection = (config.section || "Main Dining").toLowerCase();
        const originalSection = (table.section || (floor.id === "ground" ? "Main Dining" : floor.id)).toLowerCase();
        if (desiredSection !== originalSection && desiredSection !== floor.id.toLowerCase()) return [];
        configs.delete(table.id);
        return [{
          ...table,
          ...(table.capacity !== config.capacity ? { width: undefined, depth: undefined } : {}),
          name: config.name,
          capacity: config.capacity,
          section: config.section,
          joinedWith: config.joinedWith ?? table.joinedWith,
          joinedGroupId: config.joinedGroupId !== undefined ? config.joinedGroupId : table.joinedGroupId,
        }];
      }),
    }));
    for (const table of configs.values()) {
      const section = table.section?.trim() || "Main Dining";
      let floor = floors.find((entry) => entry.id.toLowerCase() === section.toLowerCase());
      if (!floor && section !== "Main Dining") {
        floor = createEmptyFloor(section, resolveFloorFullName(section, floors, floors.length + 1));
        floors.push(floor);
      }
      floor ??= floors[0];
      const generated = computeAutoLayout([...floor.tables, table]).laidOutTables.at(-1)!;
      Object.assign(floor, placeTable(floor, generated));
    }
    return { ...saved, floors };
}

export function useFloorLayout(queueId: string, plainTables: TableConfig[], sharedLayout?: RestaurantLayout | null) {
  const [layout, setLayout] = useState<RestaurantLayout>(() =>
    sharedLayout ?? parseLayout(null, plainTables)
  );
  const [activeFloorId, setActiveFloorId] = useState<string>("ground");
  const [isEditorMode, setEditorMode] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const deletedTableIdsRef = useRef<Set<number>>(new Set());

  // Snapshot objects can be recreated on every token event. Compare their layout data.
  const savedFromSnapshot = useRef<string | null>(null);
  const snapshot = JSON.stringify(sharedLayout ?? null);
  const tableSnapshot = JSON.stringify(plainTables);
  useEffect(() => {
    if (isDirty) return;
    const currentTables = JSON.parse(tableSnapshot) as TableConfig[];
    let saved = JSON.parse(snapshot) as RestaurantLayout | null;
    if (savedFromSnapshot.current === snapshot + tableSnapshot) return;
    savedFromSnapshot.current = null;
    if (saved) { try { localStorage.removeItem(`floor_layout_${queueId}`); } catch {} }
    saved ??= readLegacyFloorLayout(queueId);
    if (!saved?.floors?.length) {
      // Sync the editor with the latest queue configuration.
      setLayout(parseLayout(null, currentTables));
      return;
    }

    setLayout(reconcileTables(saved, currentTables));
  }, [queueId, snapshot, tableSnapshot, isDirty]);

  // Save layout back to backend (uses existing api.updateQueue)
  const saveLayout = useCallback(
    async (nextLayout: RestaurantLayout) => {
      setIsSaving(true);
      try {
        // Build a flat table_config array for backward compat with backend
        const flatTables: TableConfig[] = nextLayout.floors.flatMap((f) =>
          f.tables.map((t) => ({
            ...t,
            section: f.id === "ground" ? (t.section || "Main Dining") : f.id,
          }))
        );

        const configs = new Map(flatTables.map((table) => [table.id, table]));
        const layoutToSave = {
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
        savedFromSnapshot.current = snapshot + tableSnapshot;
        setLayout(layoutToSave);
        deletedTableIdsRef.current.clear();
        setIsDirty(false);
      } finally {
        setIsSaving(false);
      }
    },
    [queueId, snapshot, tableSnapshot]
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
    setLayout((prev) => {
      const floorName = name?.trim() || `Floor ${prev.floors.length + 1}`;
      const id = generateFloorId(floorName, prev.floors.map((f) => f.id));
      setActiveFloorId(id);
      return {
        ...prev,
        floors: [...prev.floors, createEmptyFloor(id, floorName)],
      };
    });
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

        const roomW = toFloor.room_width || 28;
        const roomD = toFloor.room_depth || 28;

        const transferred = tablesToMove.map((t) => ({
          ...t,
          section: toFloorId,
          x: Math.max(3.0, Math.min(roomW - 3.0, t.x)),
          z: Math.max(3.0, Math.min(roomD - 4.5, t.z)),
        }));

        return {
          ...prev,
          floors: prev.floors.map((f) => {
            if (f.id === fromFloorId) return { ...f, tables: remainingTables };
            if (f.id === toFloorId) return { ...f, tables: [...f.tables, ...transferred] };
            return f;
          }),
        };
      });
      setIsDirty(true);
    },
    []
  );

  const removeFloor = useCallback((floorId: string) => {
    setLayout((prev) => {
      const remaining = prev.floors.filter((f) => f.id !== floorId);
      return { ...prev, floors: remaining.length ? remaining : prev.floors };
    });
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
        const targetSide = customSize || idealSquare;

        const cols = sideCount;
        const rows = Math.ceil((count || 1) / cols);
        const usableW = targetSide - 7.0;
        const usableD = targetSide - 9.5;
        const stepX = cols > 1 ? usableW / (cols - 1) : 0;
        const stepZ = rows > 1 ? usableD / (rows - 1) : 0;

        const regriddedTables = f.tables.map((t, idx) => {
          const c = idx % cols;
          const r = Math.floor(idx / cols);
          return {
            ...t,
            x: cols > 1 ? Math.round((3.5 + c * stepX) * 2) / 2 : targetSide / 2,
            z: rows > 1 ? Math.round((3.5 + r * stepZ) * 2) / 2 : targetSide / 2 - 1.0,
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
    deletedTableIdsRef.current.add(tableId);
    setLayout((prev) => ({
      ...prev,
      floors: prev.floors.map((f) =>
        f.id !== floorId
          ? f
          : {
              ...f,
              tables: f.tables.filter((t) => t.id !== tableId),
            }
      ),
    }));
    setIsDirty(true);
  }, []);

  const addTable = useCallback(
    (floorId: string, custom?: Partial<FloorTable>): FloorTable | undefined => {
      let createdTable: FloorTable | undefined = undefined;
      setLayout((prev) => {
        const targetFloor = prev.floors.find((f) => f.id === floorId) ?? prev.floors[0];
        if (!targetFloor) return prev;

        const allIds = prev.floors.flatMap((f) => f.tables.map((t) => t.id));
        const nextId = allIds.length > 0 ? Math.max(...allIds) + 1 : 1;

        const capacity = custom?.capacity ?? 4;
        const shape =
          custom?.shape ??
          (capacity <= 2 ? "round" : capacity >= 8 ? "banquet" : "square");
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

        createdTable = newTable;

        return {
          ...prev,
          floors: prev.floors.map((f) =>
            f.id === targetFloor.id
              ? placeTable(f, newTable)
              : f
          ),
        };
      });
      setIsDirty(true);
      return createdTable;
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

        const targetFloor = prev.floors.find((f) => f.id === toFloorId);
        const roomW = targetFloor?.room_width ?? 24;
        const roomD = targetFloor?.room_depth ?? 18;

        const transferred: FloorTable = {
          ...movedTable,
          section: toFloorId,
          x: Math.max(2.0, Math.min(roomW - 2.0, movedTable.x)),
          z: Math.max(2.0, Math.min(roomD - 2.0, movedTable.z)),
        };

        return {
          ...prev,
          floors: updated.map((f) =>
            f.id === toFloorId
              ? placeTable(f, transferred)
              : f
          ),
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
        const maxX = Math.max(...f.tables.map((t) => t.x + (t.width ?? 2.0) / 2));
        const maxZ = Math.max(...f.tables.map((t) => t.z + (t.depth ?? 1.5) / 2));
        return {
          ...f, room_width: Math.ceil(maxX + 3.5), room_depth: Math.ceil(maxZ + 4.8),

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

  const [viewMode, setViewModeState] = useState<"single_block" | "avenue">(
    () => layout.viewMode || "single_block"
  );

  const setViewMode = useCallback((mode: "single_block" | "avenue") => {
    setViewModeState(mode);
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
