"use client";

import React, { useEffect, useState } from "react";
import { FloorLayout, FloorTable, DecorationItem, WallSegment } from "./hooks/useFloorLayout";
import { TableConfig } from "@/types/api";
import { getTableDimensions } from "./tableDimensions";
import { resolveFloorFullName } from "./floorLabels";
import {
  Plus,
  Trash2,
  RotateCw,
  Move,
  Square,
  Circle,
  Minus,
  DoorOpen,
  Split,
  Layers,
  Sparkles,
  Sliders,
  X,
  Check,
  ArrowLeft,
  ChevronRight,
  PanelRightClose,
  PanelRightOpen,
} from "lucide-react";
import { toast } from "sonner";

interface Props {
  floor: FloorLayout;
  allFloors?: FloorLayout[];
  activeFloorId?: string;
  onSwitchFloor?: (floorId: string) => void;
  allTables: TableConfig[];
  onUpdateTable: (tableId: number, updates: Partial<FloorTable>) => void;
  onDeleteTable?: (tableId: number) => void;
  onAddTable?: (floorId: string, custom?: Partial<FloorTable>) => FloorTable | void | undefined | null;
  onMoveTableToFloor?: (tableId: number, toFloorId: string) => void;
  onSplitTables?: (fromFloorId: string, toFloorId: string, count: number) => void;
  onAddFloor?: (name?: string) => void;
  onRemoveFloor?: (floorId: string) => void;
  onAddDecoration: (item: DecorationItem) => void;
  onRemoveDecoration: (index: number) => void;
  onUpdateDecoration: (index: number, updates: Partial<DecorationItem>) => void;
  onAddWall: (wall: WallSegment) => void;
  onRemoveWall: (index: number) => void;
  onUpdateWall: (index: number, updates: Partial<WallSegment>) => void;
  onUpdateFloorMeta: (updates: Partial<Pick<FloorLayout, "name" | "theme" | "room_width" | "room_depth" | "hasEntranceCounter">>) => void;
  onMakeSquarePlot?: (size?: number) => void;
  onPackTablesInside?: () => void;
  viewMode?: "single_block" | "avenue";
  onToggleViewMode?: () => void;
  onAutoFitRoom?: () => void;
  onAutoOrganizeFloor?: () => void;
  isReadOnly: boolean;
  selectedTableId?: number | null;
  onSelectTable?: (tableId: number | null) => void;
}

const DECORATION_OPTIONS: Array<{
  type: DecorationItem["type"];
  label: string;
}> = [
  { type: "snake_plant", label: "Snake Plant" },
  { type: "potted_palm", label: "Palm Tree" },
  { type: "sofa_lounge", label: "Lounge Sofa" },
  { type: "counter", label: "Bar Counter" },
  { type: "flower_pot", label: "Flower Pot" },
];

const TABLE_SHAPES: Array<{
  shape: FloorTable["shape"];
  label: string;
  icon: React.ReactNode;
}> = [
  { shape: "square", label: "Standard", icon: <Square size={12} /> },
  { shape: "booth", label: "Booth", icon: <Minus size={12} /> },
  { shape: "round", label: "Round", icon: <Circle size={12} /> },
];

const THEME_OPTIONS = [
  { value: "city_daylight", label: "City Daylight" },
  { value: "dark_modern", label: "Dark Hall" },
  { value: "warm_bistro", label: "Warm Bistro" },
  { value: "outdoor_patio", label: "Outdoor Terrace" },
] as const;

export default function DineFloorEditor({
  floor,
  allFloors,
  activeFloorId,
  onSwitchFloor,
  allTables,
  onUpdateTable,
  onDeleteTable,
  onAddTable,
  onMoveTableToFloor,
  onSplitTables,
  onAddFloor,
  onRemoveFloor,
  onAddDecoration,
  onRemoveDecoration,
  onUpdateDecoration,
  onAddWall,
  onRemoveWall,
  onUpdateWall,
  onUpdateFloorMeta,
  onMakeSquarePlot,
  onPackTablesInside,
  viewMode,
  onToggleViewMode,
  onAutoFitRoom,
  onAutoOrganizeFloor,
  isReadOnly,
  selectedTableId: externalSelectedTableId,
  onSelectTable,
}: Props) {
  const [internalSelectedTableId, setInternalSelectedTableId] = useState<number | null>(null);
  const selectedTableId = externalSelectedTableId !== undefined ? externalSelectedTableId : internalSelectedTableId;
  const setSelectedTableId = (id: number | null) => {
    setInternalSelectedTableId(id);
    onSelectTable?.(id);
  };

  const [wallSelection, setWallSelection] = useState<{ floorId: string; index: number } | null>(null);
  const selectedWallIndex = wallSelection?.floorId === floor.id ? wallSelection.index : null;
  const setSelectedWallIndex = (index: number | null) => {
    setWallSelection(index === null ? null : { floorId: floor.id, index });
  };
  const [activeTab, setActiveTab] = useState<"tables" | "walls" | "decor" | "room">("tables");
  const [isMinimized, setIsMinimized] = useState(false);


  // New Table adder state
  const [isAddingTable, setIsAddingTable] = useState(false);
  const [newTableName, setNewTableName] = useState("");
  const [newTableCapacity, setNewTableCapacity] = useState(4);
  const [newTableShape, setNewTableShape] = useState<FloorTable["shape"]>("square");
  const [newTableFloorId, setNewTableFloorId] = useState(floor.id);

  useEffect(() => {
    setNewTableFloorId(floor.id);
  }, [floor.id]);

  // Delete confirmation state
  const [confirmDeleteTableId, setConfirmDeleteTableId] = useState<number | null>(null);

  if (isReadOnly) return null;

  const selectedTable = selectedTableId
    ? floor.tables.find((t) => t.id === selectedTableId)
    : null;

  const selectedWall = selectedWallIndex !== null
    ? floor.walls[selectedWallIndex]
    : null;

  // Handlers for tables
  const handleRotateTable = (tableId: number, current: number) => {
    const next = (current + 45) % 360;
    onUpdateTable(tableId, { rotation: next });
  };

  const handleShapeChange = (tableId: number, shape: FloorTable["shape"]) => {
    onUpdateTable(tableId, { shape });
  };

  const handleCapacityChange = (tableId: number, currentCap: number, delta: number) => {
    const nextCap = Math.max(1, Math.min(24, currentCap + delta));
    onUpdateTable(tableId, { capacity: nextCap });
  };

  // Direct dimension setter (from input or slider)
  const handleSetDimension = (
    tableId: number,
    axis: "width" | "depth",
    val: number
  ) => {
    const minVal = 0.6;
    const maxVal = axis === "width" ? 10.0 : 8.0;
    const clamped = Math.round(Math.max(minVal, Math.min(maxVal, val)) * 10) / 10;
    onUpdateTable(tableId, { [axis]: clamped });
  };

  // Stepper increment/decrement
  const handleDimensionChange = (
    tableId: number,
    axis: "width" | "depth",
    delta: number
  ) => {
    const tbl = floor.tables.find((t) => t.id === tableId);
    if (!tbl) return;
    const baseDims = getTableDimensions(tbl.capacity, tbl.shape);
    const curVal =
      axis === "width"
        ? (tbl.width ?? baseDims.tableW)
        : (tbl.depth ?? baseDims.tableD);
    const minVal = 0.6;
    const maxVal = axis === "width" ? 10.0 : 8.0;
    const nextVal = Math.round(Math.max(minVal, Math.min(maxVal, curVal + delta)) * 10) / 10;
    onUpdateTable(tableId, { [axis]: nextVal });
  };

  const handleApplyPresetDimensions = (tableId: number, width: number, depth: number) => {
    onUpdateTable(tableId, { width, depth });
    toast.success(`Set dimensions to ${width}m × ${depth}m`);
  };

  const handleResetDimensions = (tableId: number) => {
    onUpdateTable(tableId, { width: undefined, depth: undefined });
    toast.success("Table dimensions reset to default");
  };

  const handleDeleteTable = (tableId: number, tableName: string) => {
    if (confirmDeleteTableId === tableId) {
      onDeleteTable?.(tableId);
      if (selectedTableId === tableId) {
        setSelectedTableId(null);
      }
      setConfirmDeleteTableId(null);
      toast.success(`Table "${tableName}" deleted`);
    } else {
      setConfirmDeleteTableId(tableId);
      toast.warning(`Click delete again to confirm deleting "${tableName}"`);
      setTimeout(() => {
        setConfirmDeleteTableId((prev) => (prev === tableId ? null : prev));
      }, 4000);
    }
  };

  const handleMoveToFloor = (tableId: number, targetFloorId: string) => {
    if (targetFloorId === floor.id) return;
    onMoveTableToFloor?.(tableId, targetFloorId);
    const targetFloor = allFloors?.find((f) => f.id === targetFloorId);
    toast.success(`Moved table to ${resolveFloorFullName(targetFloor?.name || targetFloorId, allFloors ?? [])}`);
    onSwitchFloor?.(targetFloorId);
  };

  const handleAddNewTable = () => {
    const created = onAddTable?.(newTableFloorId, {
      name: newTableName.trim() || undefined,
      capacity: newTableCapacity,
      shape: newTableShape,
    });
    if (created) {
      if (newTableFloorId !== floor.id) {
        onSwitchFloor?.(newTableFloorId);
      }
      setSelectedTableId(created.id);
      toast.success(`Added ${created.name} (${created.capacity} Pax) to layout!`);
    } else {
      toast.success(`Added table to layout!`);
    }
    setIsAddingTable(false);
    setNewTableName("");
  };

  const handleMoveTable = (tableId: number, dir: "left" | "right" | "up" | "down") => {
    const tbl = floor.tables.find((t) => t.id === tableId);
    if (!tbl) return;
    const step = 0.5;
    const updates: Partial<FloorTable> = {};
    if (dir === "left") updates.x = Math.max(1.2, tbl.x - step);
    if (dir === "right") updates.x = Math.min(floor.room_width - 1.2, tbl.x + step);
    if (dir === "up") updates.z = Math.max(1.2, tbl.z - step);
    if (dir === "down") updates.z = Math.min(floor.room_depth - 1.2, tbl.z + step);
    onUpdateTable(tableId, updates);
  };

  // Handlers for walls
  const handleAddWallPreset = (style: "solid" | "doorway" | "glass" | "half_wall") => {
    const cx = Math.round(floor.room_width / 2);
    const cz = Math.round(floor.room_depth / 2);
    const defaultLength = 5.0;

    const newWall: WallSegment = {
      from: [cx - defaultLength / 2, cz],
      to: [cx + defaultLength / 2, cz],
      style: style === "doorway" ? "solid" : style,
      door: style === "doorway" ? { at: 1.5, width: 2.0 } : undefined,
    };

    onAddWall(newWall);
    setSelectedWallIndex(floor.walls.length);
    toast.success(`Added ${style.replace("_", " ")} to floor`);
  };

  const handleRotateWall = (index: number) => {
    const w = floor.walls[index];
    if (!w) return;
    const dx = w.to[0] - w.from[0];
    const dz = w.to[1] - w.from[1];
    const len = Math.sqrt(dx * dx + dz * dz);
    const cx = (w.from[0] + w.to[0]) / 2;
    const cz = (w.from[1] + w.to[1]) / 2;

    // Toggle between horizontal and vertical
    const isHorizontal = Math.abs(dx) >= Math.abs(dz);
    let newFrom: [number, number];
    let newTo: [number, number];

    if (isHorizontal) {
      newFrom = [cx, Math.max(0, cz - len / 2)];
      newTo = [cx, Math.min(floor.room_depth, cz + len / 2)];
    } else {
      newFrom = [Math.max(0, cx - len / 2), cz];
      newTo = [Math.min(floor.room_width, cx + len / 2), cz];
    }

    onUpdateWall(index, { from: newFrom, to: newTo });
  };

  const handleMoveWall = (index: number, dir: "left" | "right" | "up" | "down") => {
    const w = floor.walls[index];
    if (!w) return;
    const step = 0.5;
    let dx = 0;
    let dz = 0;
    if (dir === "left") dx = -step;
    if (dir === "right") dx = step;
    if (dir === "up") dz = -step;
    if (dir === "down") dz = step;

    onUpdateWall(index, {
      from: [w.from[0] + dx, w.from[1] + dz],
      to: [w.to[0] + dx, w.to[1] + dz],
    });
  };

  // Handlers for decor
  const handleAddDecor = (type: DecorationItem["type"]) => {
    onAddDecoration({
      type,
      x: Math.round((2.0 + Math.random() * (floor.room_width - 4)) * 2) / 2,
      z: Math.round((2.0 + Math.random() * (floor.room_depth - 4)) * 2) / 2,
      rotation: 0,
    });
    toast.success(`Added ${type.replace("_", " ")} to layout`);
  };

  if (isMinimized) {
    return (
      <button
        type="button"
        onClick={() => setIsMinimized(false)}
        className="absolute top-14 right-3 z-30 flex items-center gap-2 rounded-md border border-white/15 bg-[#181a1f] px-3 py-2 text-xs font-medium text-zinc-100 shadow-md hover:bg-white/10"
      >
        <PanelRightOpen size={15} />
        Show layout panel
      </button>
    );
  }

  return (
    <aside data-floor-editor aria-label="Layout editor" className="absolute inset-y-0 top-11 right-0 z-30 flex w-full max-w-[22rem] flex-col overflow-hidden border-l border-white/10 bg-[#181a1f] text-zinc-100">
      <header className="flex shrink-0 items-center justify-between gap-3 px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-zinc-100">Layout editor</h2>
          <p className="mt-0.5 truncate text-xs text-zinc-400">{resolveFloorFullName(floor.name || floor.id, allFloors ?? [])}</p>
        </div>
        <button
          type="button"
          onClick={() => setIsMinimized(true)}
          aria-label="Hide layout panel"
          title="Hide layout panel"
          className="grid size-8 shrink-0 place-items-center rounded-md text-zinc-400 hover:bg-white/10 hover:text-white"
        >
          <PanelRightClose size={16} />
        </button>
      </header>

      <div role="group" aria-label="Layout editing tools" className="flex shrink-0 gap-1 border-b border-white/10 px-3">
        {([
          ["tables", "Tables"], ["walls", "Walls"], ["decor", "Decor"], ["room", "Room"],
        ] as const).map(([tab, label]) => (
          <button
            key={tab}
            type="button"
            aria-pressed={activeTab === tab}
            onClick={() => setActiveTab(tab)}
            className="flex-1 border-b-2 border-transparent px-2 pb-2.5 pt-2 text-center text-xs font-medium text-zinc-400 hover:text-white aria-pressed:border-indigo-400 aria-pressed:text-white"
          >
            {label}
          </button>
        ))}
      </div>

      <div key={activeTab === "tables" ? selectedTable?.id ?? "tables" : activeTab}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {/* ── TABLES TAB ─────────────────────────────────────── */}
        {activeTab === "tables" && (
          <div className="p-3 flex flex-col gap-3">
            {!selectedTable && <>
              {/* Add Table to Floor Button & Inline Creator */}
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => setIsAddingTable((v) => !v)}
                  className="flex w-fit items-center gap-2 rounded-md border border-white/15 px-3 py-2 text-xs font-medium text-zinc-100 hover:bg-white/10"
                >
                  {isAddingTable ? (
                    <>
                      <X size={13} />
                      <span>Cancel</span>
                    </>
                  ) : (
                    <>
                      <Plus size={13} />
                      <span>Add table</span>
                    </>
                  )}
                </button>

                {isAddingTable && (
                  <div className="border-y border-white/10 py-3 flex flex-col gap-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-indigo-400 flex items-center gap-1">
                        <Sparkles size={12} />
                        <span>New Table Setup</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setIsAddingTable(false)}
                        className="text-zinc-400 hover:text-white cursor-pointer"
                      >
                        <X size={12} />
                      </button>
                    </div>

                    {/* Floor / Section selector */}
                    {allFloors && allFloors.length > 1 && (
                      <div>
                        <label className="text-xs text-zinc-400 font-semibold block mb-1">
                          Floor / Section
                        </label>
                        <select
                          value={newTableFloorId}
                          onChange={(e) => setNewTableFloorId(e.target.value)}
                          className="w-full bg-[#202228] border border-white/10 rounded-lg px-2 py-1.5 text-xs text-white focus:outline-none focus:border-indigo-500 cursor-pointer"
                        >
                          {allFloors.map((fl) => (
                            <option key={fl.id} value={fl.id}>
                              {resolveFloorFullName(fl.name || fl.id, allFloors)}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {/* Table Name */}
                    <div>
                      <label className="text-xs text-zinc-400 font-semibold block mb-1">
                        Table Name
                      </label>
                      <input
                        type="text"
                        placeholder={`e.g. T-${floor.tables.length + 1}`}
                        value={newTableName}
                        onChange={(e) => setNewTableName(e.target.value)}
                        className="w-full bg-[#202228] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                      />
                    </div>

                    {/* Pax Capacity */}
                    <div>
                      <label className="text-xs text-zinc-400 font-semibold block mb-1">
                        Capacity (Pax)
                      </label>
                      <div className="flex items-center gap-1.5">
                        {[2, 4, 6, 8, 10].map((cap) => (
                          <button
                            key={cap}
                            type="button"
                            onClick={() => setNewTableCapacity(cap)}
                            className={`flex-1 py-1 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                              newTableCapacity === cap
                                ? "bg-indigo-600 text-white font-semibold shadow-xs"
                                : "bg-white/10 hover:bg-white/15 text-zinc-300"
                            }`}
                          >
                            {cap}p
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Shape */}
                    <div>
                      <label className="text-xs text-zinc-400 font-semibold block mb-1">
                        Table Shape
                      </label>
                      <div className="grid grid-cols-3 gap-1">
                        {TABLE_SHAPES.map(({ shape, label, icon }) => (
                          <button
                            key={shape}
                            type="button"
                            onClick={() => setNewTableShape(shape)}
                            className={`flex items-center justify-center gap-1 py-1 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                              newTableShape === shape || (shape === "square" && newTableShape === "banquet")
                                ? "bg-indigo-600 text-white font-semibold shadow-xs"
                                : "bg-white/10 hover:bg-white/15 text-zinc-300"
                            }`}
                          >
                            {icon}
                            <span>{label}</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleAddNewTable}
                      className="w-full py-2 rounded-md bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer shadow-lg mt-1 transition-colors"
                    >
                      <Plus size={14} />
                      <span>Place Table on Floor</span>
                    </button>
                  </div>
                )}
              </div>



              <div>
                <div className="flex items-center justify-between gap-2 px-1 pb-2">
                  <h3 className="text-xs font-medium text-zinc-400">
                    {floor.tables.length} {floor.tables.length === 1 ? "table" : "tables"}
                  </h3>
                  {onAutoFitRoom && (
                    <button type="button" onClick={() => {
                      onAutoFitRoom();
                      toast.success("Room fitted to placed tables");
                    }} className="rounded px-1 text-xs text-zinc-400 hover:text-white">
                      Fit room
                    </button>
                  )}
                </div>
                {floor.tables.length === 0 && <p className="px-1 py-3 text-xs text-zinc-400">No tables on this floor.</p>}
                <ul className="divide-y divide-white/10 border-y border-white/10">
                  {floor.tables.map((table) => (
                    <li key={table.id}>
                      <button type="button" onClick={() => {
                        setConfirmDeleteTableId(null);
                        setIsAddingTable(false);
                        setSelectedTableId(table.id);
                      }} className="flex min-h-11 w-full items-center gap-2 px-2 py-2 text-left hover:bg-white/5 focus-visible:bg-white/10">
                        <span className="min-w-0 flex-1 truncate text-sm font-medium text-zinc-100">{table.name}</span>
                        <span className="shrink-0 text-xs tabular-nums text-zinc-400">{table.capacity} seats</span>
                        <ChevronRight size={15} className="shrink-0 text-zinc-500" />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            </>}

            {selectedTable && (
              <div className="flex flex-col gap-4">
                <div>
                  <button type="button" onClick={() => {
                    setConfirmDeleteTableId(null);
                    setSelectedTableId(null);
                  }} className="mb-2 inline-flex items-center gap-1.5 rounded py-1 pr-2 text-xs text-zinc-400 hover:text-white">
                    <ArrowLeft size={14} /> All tables
                  </button>
                  <h3 className="truncate text-base font-semibold text-zinc-100">{selectedTable.name}</h3>
                  <p className="mt-0.5 text-xs tabular-nums text-zinc-400">
                    {selectedTable.capacity} seats · {selectedTable.x.toFixed(1)} m, {selectedTable.z.toFixed(1)} m
                  </p>
                </div>

                {/* Table Name (Editable) */}
                <div className="border-t border-white/10 pt-3">
                  <label htmlFor="layout-table-name" className="mb-1 block text-xs font-medium text-zinc-300">Table name</label>
                  <input
                    type="text"
                    id="layout-table-name"
                    value={selectedTable.name}
                    onChange={(e) => onUpdateTable(selectedTable.id, { name: e.target.value })}
                    className="w-full bg-[#202228] border border-white/10 rounded-lg px-2.5 py-1 text-xs text-white font-bold focus:outline-none focus:border-indigo-500"
                  />
                </div>

                {/* Move to Floor / Section */}
                {allFloors && allFloors.length > 1 && (
                  <div className="border-t border-white/10 pt-3">
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-xs font-bold text-zinc-300 flex items-center gap-1">
                        <Layers size={11} className="text-indigo-400" />
                        <span>Move to Floor / Section</span>
                      </span>
                    </div>
                    <select
                      value={floor.id}
                      onChange={(e) => handleMoveToFloor(selectedTable.id, e.target.value)}
                      className="w-full bg-[#202228] border border-white/10 rounded-lg px-2 py-1.5 text-xs text-white font-bold focus:outline-none focus:border-indigo-500 cursor-pointer"
                    >
                      {allFloors.map((fl) => (
                        <option key={fl.id} value={fl.id}>
                          {resolveFloorFullName(fl.name || fl.id, allFloors)} {fl.id === floor.id ? "(Current Floor)" : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Pax Capacity Changer */}
                <div className="border-t border-white/10 pt-3">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-xs font-bold text-zinc-300">
                      Pax Capacity
                    </span>
                    <span className="text-xs font-mono text-zinc-400 font-semibold">
                      {selectedTable.capacity} Guests
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleCapacityChange(selectedTable.id, selectedTable.capacity, -1)}
                      className="w-8 h-7 rounded-lg bg-white/10 hover:bg-white/20 text-white font-semibold text-xs flex items-center justify-center cursor-pointer"
                    >
                      -
                    </button>
                    <div className="flex-1 text-center font-semibold text-[14px] text-white">
                      {selectedTable.capacity} Guests
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCapacityChange(selectedTable.id, selectedTable.capacity, 1)}
                      className="w-8 h-7 rounded-lg bg-white/10 hover:bg-white/20 text-white font-semibold text-xs flex items-center justify-center cursor-pointer"
                    >
                      +
                    </button>
                  </div>
                </div>

                {/* ── Extend Table Sides & Dimensions Controls ── */}
                {(() => {
                  const baseDims = getTableDimensions(selectedTable.capacity, selectedTable.shape);
                  const currentW = Math.round((selectedTable.width ?? baseDims.tableW) * 10) / 10;
                  const currentD = Math.round((selectedTable.depth ?? baseDims.tableD) * 10) / 10;
                  const isCustomDims = selectedTable.width !== undefined || selectedTable.depth !== undefined;

                  return (
                    <div className="border-t border-white/10 pt-3 flex flex-col gap-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-indigo-400 flex items-center gap-1">
                          <Sliders size={12} />
                          <span>Extend Table Sides</span>
                        </span>
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-mono text-emerald-400 font-bold">
                            {currentW.toFixed(1)}m × {currentD.toFixed(1)}m
                          </span>
                          {isCustomDims && (
                            <button
                              type="button"
                              onClick={() => handleResetDimensions(selectedTable.id)}
                              className="text-xs text-indigo-400 hover:text-indigo-300 underline cursor-pointer"
                            >
                              Reset
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Length / Width (X-axis) Side Controls */}
                      <div className="bg-white/5 p-2 rounded-lg flex flex-col gap-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-zinc-300 font-bold">Length (X-axis / Width)</span>
                          <div className="flex items-center gap-1">
                            <input
                              type="number"
                              step="0.1"
                              min="0.6"
                              max="10.0"
                              value={currentW}
                              onChange={(e) =>
                                handleSetDimension(
                                  selectedTable.id,
                                  "width",
                                  parseFloat(e.target.value) || baseDims.tableW
                                )
                              }
                              className="w-14 bg-[#202228] border border-white/10 rounded px-1.5 py-0.5 text-xs font-mono text-white text-right focus:outline-none focus:border-indigo-500"
                            />
                            <span className="text-zinc-400 text-xs">m</span>
                          </div>
                        </div>
                        {/* Range Slider */}
                        <input
                          type="range"
                          min="0.6"
                          max="10.0"
                          step="0.1"
                          value={currentW}
                          onChange={(e) =>
                            handleSetDimension(selectedTable.id, "width", parseFloat(e.target.value))
                          }
                          className="w-full accent-indigo-500 cursor-pointer h-1.5 rounded-lg bg-slate-800"
                        />
                        {/* Stepper buttons */}
                        <div className="flex items-center justify-between gap-1 pt-0.5">
                          <button
                            type="button"
                            onClick={() => handleDimensionChange(selectedTable.id, "width", -0.5)}
                            className="flex-1 py-1 rounded bg-white/10 hover:bg-white/20 text-white font-bold text-xs cursor-pointer"
                            title="Shrink length by 0.5m"
                          >
                            -0.5m
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDimensionChange(selectedTable.id, "width", -0.1)}
                            className="flex-1 py-1 rounded bg-white/10 hover:bg-white/20 text-white font-bold text-xs cursor-pointer"
                            title="Fine shrink by 0.1m"
                          >
                            -0.1m
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDimensionChange(selectedTable.id, "width", 0.1)}
                            className="flex-1 py-1 rounded bg-white/10 hover:bg-white/20 text-white font-bold text-xs cursor-pointer"
                            title="Fine extend by 0.1m"
                          >
                            +0.1m
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDimensionChange(selectedTable.id, "width", 0.5)}
                            className="flex-1 py-1 rounded bg-white/10 hover:bg-white/20 text-white font-bold text-xs cursor-pointer"
                            title="Extend length by 0.5m"
                          >
                            +0.5m
                          </button>
                        </div>
                      </div>

                      {/* Depth / Breadth (Z-axis) Side Controls */}
                      {selectedTable.shape !== "round" && (
                        <div className="bg-white/5 p-2 rounded-lg flex flex-col gap-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-zinc-300 font-bold">Depth (Z-axis / Breadth)</span>
                            <div className="flex items-center gap-1">
                              <input
                                type="number"
                                step="0.1"
                                min="0.6"
                                max="8.0"
                                value={currentD}
                                onChange={(e) =>
                                  handleSetDimension(
                                    selectedTable.id,
                                    "depth",
                                    parseFloat(e.target.value) || baseDims.tableD
                                  )
                                }
                                className="w-14 bg-[#202228] border border-white/10 rounded px-1.5 py-0.5 text-xs font-mono text-white text-right focus:outline-none focus:border-indigo-500"
                              />
                              <span className="text-zinc-400 text-xs">m</span>
                            </div>
                          </div>
                          {/* Range Slider */}
                          <input
                            type="range"
                            min="0.6"
                            max="8.0"
                            step="0.1"
                            value={currentD}
                            onChange={(e) =>
                              handleSetDimension(selectedTable.id, "depth", parseFloat(e.target.value))
                            }
                            className="w-full accent-indigo-500 cursor-pointer h-1.5 rounded-lg bg-slate-800"
                          />
                          {/* Stepper buttons */}
                          <div className="flex items-center justify-between gap-1 pt-0.5">
                            <button
                              type="button"
                              onClick={() => handleDimensionChange(selectedTable.id, "depth", -0.5)}
                              className="flex-1 py-1 rounded bg-white/10 hover:bg-white/20 text-white font-bold text-xs cursor-pointer"
                              title="Shrink depth by 0.5m"
                            >
                              -0.5m
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDimensionChange(selectedTable.id, "depth", -0.1)}
                              className="flex-1 py-1 rounded bg-white/10 hover:bg-white/20 text-white font-bold text-xs cursor-pointer"
                              title="Fine shrink by 0.1m"
                            >
                              -0.1m
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDimensionChange(selectedTable.id, "depth", 0.1)}
                              className="flex-1 py-1 rounded bg-white/10 hover:bg-white/20 text-white font-bold text-xs cursor-pointer"
                              title="Fine extend by 0.1m"
                            >
                              +0.1m
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDimensionChange(selectedTable.id, "depth", 0.5)}
                              className="flex-1 py-1 rounded bg-white/10 hover:bg-white/20 text-white font-bold text-xs cursor-pointer"
                              title="Extend depth by 0.5m"
                            >
                              +0.5m
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Quick Dimension Presets */}
                      <div>
                        <span className="text-xs font-bold text-zinc-400 block mb-1">
                          Quick Sizing Presets
                        </span>
                        <div className="grid grid-cols-2 gap-1 text-xs">
                          <button
                            type="button"
                            onClick={() => handleApplyPresetDimensions(selectedTable.id, 1.4, 1.1)}
                            className="py-1 px-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/5 text-zinc-300 font-semibold cursor-pointer text-center"
                          >
                            Compact (1.4×1.1m)
                          </button>
                          <button
                            type="button"
                            onClick={() => handleApplyPresetDimensions(selectedTable.id, 2.0, 1.35)}
                            className="py-1 px-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/5 text-zinc-300 font-semibold cursor-pointer text-center"
                          >
                            Standard (2.0×1.35m)
                          </button>
                          <button
                            type="button"
                            onClick={() => handleApplyPresetDimensions(selectedTable.id, 2.8, 1.45)}
                            className="py-1 px-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/5 text-zinc-300 font-semibold cursor-pointer text-center"
                          >
                            Family (2.8×1.45m)
                          </button>
                          <button
                            type="button"
                            onClick={() => handleApplyPresetDimensions(selectedTable.id, 4.0, 1.55)}
                            className="py-1 px-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/5 text-zinc-300 font-semibold cursor-pointer text-center"
                          >
                            Large (4.0×1.55m)
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {/* Shape Selector */}
                <div>
                  <div className="text-xs text-zinc-400 font-semibold mb-1">Table Shape</div>
                  <div className="grid grid-cols-3 gap-1">
                    {TABLE_SHAPES.map(({ shape, label, icon }) => (
                      <button
                        key={shape}
                        type="button"
                        onClick={() => handleShapeChange(selectedTable.id, shape)}
                        className={`flex items-center justify-center gap-1 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                          selectedTable.shape === shape || (shape === "square" && selectedTable.shape === "banquet")
                            ? "bg-indigo-600 text-white font-semibold shadow-xs"
                            : "bg-white/10 hover:bg-white/15 text-zinc-300"
                        }`}
                      >
                        {icon}
                        <span>{label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Keypad Move Controls */}
                <div>
                  <div className="text-xs text-zinc-400 font-semibold mb-1">Grid Nudge (0.5m)</div>
                  <div className="grid grid-cols-3 gap-1">
                    <div />
                    <button
                      type="button"
                      onClick={() => handleMoveTable(selectedTable.id, "up")}
                      className="py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-zinc-300 text-xs font-bold text-center cursor-pointer"
                    >
                      ▲
                    </button>
                    <div />
                    <button
                      type="button"
                      onClick={() => handleMoveTable(selectedTable.id, "left")}
                      className="py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-zinc-300 text-xs font-bold text-center cursor-pointer"
                    >
                      ◀
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRotateTable(selectedTable.id, selectedTable.rotation)}
                      className="py-1.5 rounded-lg bg-indigo-500/20 text-indigo-300 hover:bg-indigo-500/30 text-xs font-bold text-center cursor-pointer flex items-center justify-center gap-1"
                    >
                      <RotateCw size={10} />
                      {selectedTable.rotation}°
                    </button>
                    <button
                      type="button"
                      onClick={() => handleMoveTable(selectedTable.id, "right")}
                      className="py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-zinc-300 text-xs font-bold text-center cursor-pointer"
                    >
                      ▶
                    </button>
                    <div />
                    <button
                      type="button"
                      onClick={() => handleMoveTable(selectedTable.id, "down")}
                      className="py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-zinc-300 text-xs font-bold text-center cursor-pointer"
                    >
                      ▼
                    </button>
                    <div />
                  </div>
                </div>

                {/* ── Delete Table Button ── */}
                <div className="pt-1 border-t border-white/5">
                  <button
                    type="button"
                    onClick={() => handleDeleteTable(selectedTable.id, selectedTable.name)}
                    className={`w-full py-2 px-3 rounded-md border font-bold text-xs flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                      confirmDeleteTableId === selectedTable.id
                        ? "bg-red-600 border-red-500 text-white animate-pulse"
                        : "bg-red-500/15 hover:bg-red-500/25 border-red-500/30 text-red-300"
                    }`}
                  >
                    <Trash2 size={13} />
                    <span>
                      {confirmDeleteTableId === selectedTable.id
                        ? "Confirm delete"
                        : `Delete ${selectedTable.name}`}
                    </span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ── WALLS & DOORS TAB ──────────────────────────────── */}
        {activeTab === "walls" && (
          <div className="p-3 flex flex-col gap-3">
            {/* Wall Presets */}
            <div className="flex flex-col gap-1.5">
              <div className="text-xs font-bold text-zinc-400">
                Add Architecture / Partitions
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => handleAddWallPreset("solid")}
                  className="flex flex-col items-center gap-1 p-2 rounded-md bg-white/5 hover:bg-white/10 border border-white/5 text-zinc-300 text-xs font-bold transition-colors cursor-pointer"
                >
                  <Square size={14} />
                  <span>Solid Wall</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleAddWallPreset("doorway")}
                  className="flex flex-col items-center gap-1 p-2 rounded-md bg-white/5 hover:bg-white/10 border border-white/5 text-zinc-300 text-xs font-bold transition-colors cursor-pointer"
                >
                  <DoorOpen size={16} className="text-indigo-400" />
                  <span>Doorway Wall</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleAddWallPreset("glass")}
                  className="flex flex-col items-center gap-1 p-2 rounded-md bg-white/5 hover:bg-white/10 border border-white/5 text-zinc-300 text-xs font-bold transition-colors cursor-pointer"
                >
                  <Layers size={14} />
                  <span>Glass Partition</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleAddWallPreset("half_wall")}
                  className="flex flex-col items-center gap-1 p-2 rounded-md bg-white/5 hover:bg-white/10 border border-white/5 text-zinc-300 text-xs font-bold transition-colors cursor-pointer"
                >
                  <Split size={16} className="text-emerald-400" />
                  <span>Half Divider</span>
                </button>
              </div>
            </div>

            {/* Custom Placed Walls List */}
            {floor.walls.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <div className="text-xs font-bold text-zinc-400">
                  Placed Walls ({floor.walls.length})
                </div>
                <div className="flex flex-col gap-1.5 max-h-48 overflow-y-auto pr-1">
                  {floor.walls.map((w, i) => {
                    const dx = w.to[0] - w.from[0];
                    const dz = w.to[1] - w.from[1];
                    const len = Math.sqrt(dx * dx + dz * dz).toFixed(1);
                    const isSel = selectedWallIndex === i;

                    return (
                      <div
                        key={i}
                        onClick={() => setSelectedWallIndex(isSel ? null : i)}
                        className={`p-2.5 rounded-md border cursor-pointer transition-colors ${
                          isSel
                            ? "bg-indigo-500/20 border-indigo-500/40 text-white shadow-sm"
                            : "bg-white/5 border-white/5 text-zinc-300 hover:bg-white/10"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <div>
                            <div className="text-xs font-bold flex items-center gap-1.5">
                              <span>Wall #{i + 1}</span>
                              <span className="text-xs px-1 rounded bg-white/10 text-zinc-400 capitalize">
                                {w.style || "solid"}
                              </span>
                            </div>
                            <div className="text-xs text-zinc-400">
                              Length: {len}m {w.door ? `· Door (${w.door.width}m)` : ""}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onRemoveWall(i);
                              setWallSelection((prev) => {
                                if (!prev || prev.floorId !== floor.id) return prev;
                                if (prev.index === i) return null;
                                if (prev.index > i) return { floorId: prev.floorId, index: prev.index - 1 };
                                return prev;
                              });
                            }}
                            className="text-slate-600 hover:text-red-400 transition-colors p-1 cursor-pointer"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Selected Wall Controls */}
            {selectedWall && selectedWallIndex !== null && (
              <div className="border-t border-white/10 pt-3 flex flex-col gap-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-indigo-400">
                    Wall #{selectedWallIndex + 1} Controls
                  </span>
                  <button
                    type="button"
                    onClick={() => handleRotateWall(selectedWallIndex)}
                    className="flex items-center gap-1 px-2 py-1 rounded bg-white/10 hover:bg-white/20 text-slate-200 text-xs font-bold cursor-pointer"
                  >
                    <RotateCw size={10} />
                    <span>Flip 90°</span>
                  </button>
                </div>

                {/* Move Wall Nudge */}
                <div>
                  <div className="text-xs text-zinc-400 font-semibold mb-1">Position (0.5m)</div>
                  <div className="grid grid-cols-3 gap-1">
                    <div />
                    <button
                      type="button"
                      onClick={() => handleMoveWall(selectedWallIndex, "up")}
                      className="py-1 rounded bg-white/10 hover:bg-white/15 text-zinc-300 text-xs font-bold text-center cursor-pointer"
                    >
                      ▲
                    </button>
                    <div />
                    <button
                      type="button"
                      onClick={() => handleMoveWall(selectedWallIndex, "left")}
                      className="py-1 rounded bg-white/10 hover:bg-white/15 text-zinc-300 text-xs font-bold text-center cursor-pointer"
                    >
                      ◀
                    </button>
                    <div className="text-center text-xs text-zinc-400 flex items-center justify-center">
                      Wall
                    </div>
                    <button
                      type="button"
                      onClick={() => handleMoveWall(selectedWallIndex, "right")}
                      className="py-1 rounded bg-white/10 hover:bg-white/15 text-zinc-300 text-xs font-bold text-center cursor-pointer"
                    >
                      ▶
                    </button>
                    <div />
                    <button
                      type="button"
                      onClick={() => handleMoveWall(selectedWallIndex, "down")}
                      className="py-1 rounded bg-white/10 hover:bg-white/15 text-zinc-300 text-xs font-bold text-center cursor-pointer"
                    >
                      ▼
                    </button>
                    <div />
                  </div>
                </div>

                {/* Doorway Cutout Settings */}
                <div className="border-t border-white/5 pt-2">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-xs font-bold text-zinc-300">Door Cutout</span>
                    <button
                      type="button"
                      onClick={() => {
                        const hasDoor = !!selectedWall.door;
                        const wLen = Math.hypot(
                          selectedWall.to[0] - selectedWall.from[0],
                          selectedWall.to[1] - selectedWall.from[1]
                        );
                        const doorWidth = Math.max(0.6, Math.min(2.0, Math.round(wLen * 0.6 * 10) / 10));
                        const at = Math.max(0, Math.round(((wLen - doorWidth) / 2) * 10) / 10);
                        onUpdateWall(selectedWallIndex, {
                          door: hasDoor ? undefined : { at, width: doorWidth },
                        });
                      }}
                      className={`text-xs font-bold px-2 py-0.5 rounded-full transition-colors cursor-pointer ${
                        selectedWall.door
                          ? "bg-indigo-600 text-white font-bold"
                          : "bg-white/10 text-zinc-400"
                      }`}
                    >
                      {selectedWall.door ? "Door Enabled" : "+ Add Door"}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ── DECOR TAB ──────────────────────────────────────── */}
        {activeTab === "decor" && (
          <div className="p-3 flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <div className="text-xs font-bold text-zinc-400">
                Add Decorations
              </div>
              {DECORATION_OPTIONS.map(({ type, label }) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => handleAddDecor(type)}
                  className="flex items-center gap-2.5 px-3 py-2 rounded-md bg-white/5 hover:bg-white/10 border border-white/5 text-zinc-300 text-xs font-semibold transition-colors cursor-pointer"
                >
                  <span>{label}</span>
                  <Plus size={12} className="ml-auto text-zinc-400" />
                </button>
              ))}
            </div>

            {floor.decorations.length > 0 && (
              <div>
                <div className="text-xs font-bold text-zinc-400 mb-1.5">
                  Placed Items ({floor.decorations.length})
                </div>
                <div className="flex flex-col gap-1 max-h-40 overflow-y-auto pr-1">
                  {floor.decorations.map((d, i) => (
                    <div
                      key={i}
                      className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-white/5 border border-white/5"
                    >
                      <span className="text-xs text-zinc-400 capitalize">
                        {d.type.replace("_", " ")} ({d.x.toFixed(1)}, {d.z.toFixed(1)})
                      </span>
                      <button
                        type="button"
                        onClick={() => onRemoveDecoration(i)}
                        className="text-slate-600 hover:text-red-400 transition-colors cursor-pointer p-1"
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ── ROOM TAB ───────────────────────────────────────── */}
        {activeTab === "room" && (
          <div className="p-3 flex flex-col gap-3">
            {/* Section / Area Name */}
            <div>
              <label className="text-xs font-bold text-zinc-400 block mb-1.5">
                Section Name
              </label>
              <input
                type="text"
                value={floor.name}
                onChange={(e) => onUpdateFloorMeta({ name: e.target.value })}
                className="w-full bg-white/5 border border-white/10 rounded-md px-2.5 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 transition-colors"
                placeholder="e.g. Ground Floor, 1st Floor, Terrace"
              />
            </div>

            {/* Theme / Atmosphere (Minimal Icons) */}
            <div>
              <label className="text-xs font-bold text-zinc-400 block mb-1.5">
                Theme / Atmosphere
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                {THEME_OPTIONS.map(({ value, label }) => {
                  const isSelected = (floor.theme || "dark_modern") === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      title={label}
                      onClick={() => onUpdateFloorMeta({ theme: value })}
                      className={`min-h-9 rounded-md px-2 text-xs font-medium transition-colors cursor-pointer ${
                        isSelected
                          ? "bg-indigo-500/20 border border-indigo-500/40 text-indigo-300 shadow-sm ring-1 ring-indigo-500/30"
                          : "bg-white/5 border border-white/5 text-zinc-400 hover:text-white hover:bg-white/10"
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Entrance & Host / Billing Counter Setup */}
            <div className="bg-slate-800/40 border border-white/5 rounded-lg p-3 flex flex-col gap-2">
              <div className="text-xs font-bold text-zinc-300 flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <Sparkles size={12} className="text-indigo-400" />
                  <span>Entrance & Billing Setup</span>
                </div>
                <span className={`text-xs px-1.5 py-0.5 rounded-full font-bold ${
                  floor.hasEntranceCounter !== false
                    ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                    : "bg-slate-700/50 text-zinc-400"
                }`}>
                  {floor.hasEntranceCounter !== false ? "Active" : "Hidden"}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  const nextVal = !(floor.hasEntranceCounter !== false);
                  onUpdateFloorMeta({ hasEntranceCounter: nextVal });
                  toast.success(nextVal ? "Entrance & Host Counter enabled!" : "Entrance & Counter hidden!");
                }}
                className={`py-1.5 px-3 rounded-md text-xs font-bold transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
                  floor.hasEntranceCounter !== false
                    ? "bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/30"
                    : "bg-white/10 hover:bg-white/15 text-zinc-300 border border-white/10"
                }`}
              >
                <span>{floor.hasEntranceCounter !== false ? "✓ Entrance & Counter Active" : "+ Add Entrance & Counter"}</span>
              </button>
            </div>

            {/* Smart Auto-Arrange */}
            <div className="bg-slate-800/40 border border-white/5 rounded-lg p-3 flex flex-col gap-2">
              <div className="text-xs font-bold text-zinc-300 flex items-center gap-1.5">
                <Sparkles size={12} className="text-indigo-400" />
                <span>Smart Auto-Arrange</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {onAutoFitRoom && (
                  <button
                    type="button"
                    onClick={() => {
                      onAutoFitRoom();
                      toast.success("Room fitted tightly to placed tables!");
                    }}
                    className="flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-md bg-white/10 hover:bg-white/15 text-white font-bold text-xs transition-colors cursor-pointer text-center"
                  >
                    <Sparkles size={11} className="text-indigo-400" />
                    <span>Auto-Fit Room</span>
                  </button>
                )}
                {onAutoOrganizeFloor && (
                  <button
                    type="button"
                    onClick={() => {
                      onAutoOrganizeFloor();
                      toast.success("Tables auto-arranged in clean columns!");
                    }}
                    className="flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-md bg-white/10 hover:bg-white/15 text-white font-bold text-xs transition-colors cursor-pointer text-center"
                  >
                    <Layers size={11} className="text-indigo-400" />
                    <span>Auto-Grid</span>
                  </button>
                )}
              </div>
            </div>

            {/* Room Dimensions with Steppers */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-bold text-zinc-400 block">
                  Room Dimensions (Scale)
                </label>
                <span className="text-xs font-mono text-indigo-400 font-bold">
                  {floor.room_width}m × {floor.room_depth}m
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="bg-white/5 border border-white/5 rounded-md p-2">
                  <div className="text-xs text-zinc-400 mb-1 flex items-center justify-between">
                    <span>Width (X)</span>
                    <span className="font-mono text-white font-bold">{floor.room_width}m</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onUpdateFloorMeta({ room_width: Math.max(10, floor.room_width - 2) })}
                      className="w-6 h-6 rounded bg-white/10 hover:bg-white/20 text-white font-bold text-xs flex items-center justify-center cursor-pointer"
                    >
                      -
                    </button>
                    <input
                      type="number"
                      min={10}
                      max={80}
                      value={floor.room_width}
                      onChange={(e) => {
                        const n = Number(e.target.value);
                        if (!Number.isFinite(n)) return;
                        onUpdateFloorMeta({ room_width: Math.max(10, Math.min(80, n)) });
                      }}
                      className="flex-1 min-w-0 bg-black/40 border border-white/10 rounded px-1.5 py-1 text-xs text-center text-white focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => onUpdateFloorMeta({ room_width: Math.min(80, floor.room_width + 2) })}
                      className="w-6 h-6 rounded bg-white/10 hover:bg-white/20 text-white font-bold text-xs flex items-center justify-center cursor-pointer"
                    >
                      +
                    </button>
                  </div>
                </div>

                <div className="bg-white/5 border border-white/5 rounded-md p-2">
                  <div className="text-xs text-zinc-400 mb-1 flex items-center justify-between">
                    <span>Depth (Z)</span>
                    <span className="font-mono text-white font-bold">{floor.room_depth}m</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onUpdateFloorMeta({ room_depth: Math.max(10, floor.room_depth - 2) })}
                      className="w-6 h-6 rounded bg-white/10 hover:bg-white/20 text-white font-bold text-xs flex items-center justify-center cursor-pointer"
                    >
                      -
                    </button>
                    <input
                      type="number"
                      min={10}
                      max={80}
                      value={floor.room_depth}
                      onChange={(e) => {
                        const n = Number(e.target.value);
                        if (!Number.isFinite(n)) return;
                        onUpdateFloorMeta({ room_depth: Math.max(10, Math.min(80, n)) });
                      }}
                      className="flex-1 min-w-0 bg-black/40 border border-white/10 rounded px-1.5 py-1 text-xs text-center text-white focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => onUpdateFloorMeta({ room_depth: Math.min(80, floor.room_depth + 2) })}
                      className="w-6 h-6 rounded bg-white/10 hover:bg-white/20 text-white font-bold text-xs flex items-center justify-center cursor-pointer"
                    >
                      +
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
