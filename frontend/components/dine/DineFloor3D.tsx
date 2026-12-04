"use client";

import type { RestaurantLayout } from "./hooks/useFloorLayout";

import React, { useState, useCallback, useEffect, useId, useRef } from "react";
import { ServingToken, WaitingToken, TableConfig } from "@/types/api";
import { use3DTableState } from "./hooks/use3DTableState";
import { useFloorLayout } from "./hooks/useFloorLayout";
import DineFloorTabs from "./DineFloorTabs";
import DineTableHUD from "./DineTableHUD";
import DineFloorEditor from "./DineFloorEditor";
import { Eye } from "lucide-react";

// Lazy-load the 3D Canvas container only in browser (avoids SSR issues)
import dynamic from "next/dynamic";
const DineFloorCanvas = dynamic(() => import("./DineFloorCanvas"), {
  ssr: false,
  loading: () => (
    <div className="flex items-center justify-center h-full bg-slate-950">
      <div className="flex flex-col items-center gap-3">
        <div className="w-10 h-10 rounded-full border-2 border-indigo-500 border-t-transparent animate-spin" />
        <span className="text-slate-400 text-sm font-medium">Loading 3D Floor…</span>
      </div>
    </div>
  ),
});

// ─── Props ───────────────────────────────────────────────────────────────────

interface Props {
  queueId: string;
  sharedLayout?: RestaurantLayout | null;
  selectedSection: string;
  onSelectSection: (section: string) => void;
  canEditLayout: boolean;
  onFallback: () => void;
  onAssignTable: (table: TableConfig) => void;
  onWalkIn: (tableId: number) => void;
  recommendedTableIds: ReadonlySet<number>;
  blockedTableIds: ReadonlySet<number>;
  skippedTokens: WaitingToken[];
  onRecall: (tokenNumber: number) => void;
  tables: TableConfig[];
  allServingTokens: ServingToken[];
  prefix: string;
  onUpdate: () => void;
  isPaused: boolean;
  isReadOnly: boolean;
  waitingTokens: WaitingToken[];
  // All action handlers from DineTableGrid (reuse existing logic)
  onFreeTable: (tableId: number, tableName: string) => void;
  onFreeSingleParty: (token: ServingToken, tableId: number, tableName: string) => void;
  onSkipTable: (tableId: number) => void;
  onSeatNext: (tableId: number, capacity: number) => void;
  onOpenAssignModal: (token: WaitingToken) => void;
  onJoinTable: (
    token: ServingToken,
    currentTableId: number,
    currentTableName: string
  ) => void;
  onOpenCapacityEdit: (tbl: TableConfig, e: React.MouseEvent) => void;
  onUpdatePaymentStatus?: (tokenId: string, nextStatus: "pending" | "unpaid" | "paid") => void | Promise<void>;
}

// ─── WebGL support check ─────────────────────────────────────────────────────

function hasWebGL(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const canvas = document.createElement("canvas");
    return !!(
      canvas.getContext("webgl2")
    );
  } catch {
    return false;
  }
}

// ─── Main component ──────────────────────────────────────────────────────────

export default function DineFloor3D({
  queueId, sharedLayout, selectedSection, onSelectSection, canEditLayout, onFallback, onAssignTable, onWalkIn, recommendedTableIds, blockedTableIds, skippedTokens, onRecall,
  tables,
  allServingTokens,
  prefix,
  onUpdate,
  isPaused,
  isReadOnly,
  waitingTokens,
  onFreeTable,
  onFreeSingleParty,
  onSkipTable,
  onSeatNext,
  onOpenAssignModal,
  onJoinTable,
  onOpenCapacityEdit,
  onUpdatePaymentStatus,
}: Props) {
  const [webGLSupported, setWebGLSupported] = useState(true);
  const [hoveredTableId, setHoveredTableId] = useState<number | null>(null);
  const [selectedTableId, setSelectedTableId] = useState<number | null>(null);
  const [hoverPoint, setHoverPoint] = useState<{ x: number; y: number } | null>(null);
  const [cameraPreset, setCameraPreset] = useState<"isometric" | "top_down" | "front">("isometric");
  const [focusTable, setFocusTable] = useState(false);
  const tableFocusHintId = useId();
  const [saveError, setSaveError] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const [, setClockTick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setClockTick((tick) => tick + 1), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  // Check WebGL on mount
  useEffect(() => {
    // WebGL capability is only available after hydration.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setWebGLSupported(hasWebGL());
  }, []);

  // Toggle fullscreen handler supporting native requestFullscreen and fallback fixed viewport
  const toggleFullscreen = useCallback(() => {
    if (isFullscreen && !document.fullscreenElement) {
      setIsFullscreen(false);
    } else if (!document.fullscreenElement) {
      if (containerRef.current?.requestFullscreen) {
        containerRef.current.requestFullscreen().catch(() => {
          setIsFullscreen((prev) => !prev);
        });
      } else {
        setIsFullscreen((prev) => !prev);
      }
    } else {
      if (document.exitFullscreen) {
        document.exitFullscreen().catch(() => {
          setIsFullscreen(false);
        });
      } else {
        setIsFullscreen(false);
      }
    }
  }, [isFullscreen]);

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        (e.key === "f" || e.key === "F") &&
        containerRef.current?.contains(document.activeElement) &&
        !["INPUT", "TEXTAREA", "SELECT"].includes((e.target as HTMLElement)?.tagName)
      ) {
        e.preventDefault();
        toggleFullscreen();
      } else if (e.key === "Escape" && isFullscreen) {
        setIsFullscreen(false);
      }
    };

    document.addEventListener("fullscreenchange", handleFullscreenChange);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isFullscreen, toggleFullscreen]);

  // Floor layout state
  const {
    layout,
    activeFloorId,
    setActiveFloorId,
    isEditorMode: editing,
    setEditorMode,
    isSaving,
    isDirty,
    saveLayout,
    updateTable,
    addTable,
    deleteTable,
    addFloor,
    removeFloor,
    splitTables,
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
    viewMode,
    setViewMode,
  } = useFloorLayout(queueId, tables, sharedLayout);
  const isEditorMode = canEditLayout && editing;

  // Table occupancy state (re-uses same logic as DineTableGrid)
  const { getOccupancy, vacantTables } = use3DTableState(
    tables,
    allServingTokens
  );

  const floors = layout.floors;
  const sectionKey = selectedSection.toLowerCase();
  const sectionFloor = floors.find((floor) =>
    floor.id.toLowerCase() === sectionKey || floor.name.toLowerCase() === sectionKey ||
    floor.tables.some((table) => (table.section || "Main Dining").toLowerCase() === sectionKey)
  );
  const activeFloor = (isEditorMode ? floors.find((floor) => floor.id === activeFloorId) : sectionFloor) ?? floors[0];
  const allTables = floors.flatMap((floor) => floor.tables);
  const selected = allTables.find((table) => table.id === selectedTableId);
  const hovered = allTables.find((table) => table.id === hoveredTableId);
  const visibleTables = selectedSection === "all" ? allTables : allTables.filter((table) =>
    (table.section || "Main Dining").toLowerCase() === sectionKey || sectionFloor?.tables.some((item) => item.id === table.id)
  );
  const vacantCount = visibleTables.filter((table) => getOccupancy(table.id, table.capacity).isVacant && !blockedTableIds.has(table.id)).length;

  useEffect(() => {
    // Reset selection when the operational section or editor mode changes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSelectedTableId(null);
    setHoveredTableId(null);
    setFocusTable(false);
  }, [selectedSection, isEditorMode]);

  const openOperation = (action: () => void) => {
    if (document.fullscreenElement === containerRef.current) {
      void document.exitFullscreen().then(action, action);
    } else {
      setIsFullscreen(false);
      action();
    }
  };

  const handleWebGLFailure = useCallback(() => setWebGLSupported(false), []);

  const handleHudClose = () => {
    setSelectedTableId(null);
    setFocusTable(false);
  };

  const handleSave = async () => {
    setSaveError(false);
    try {
      await saveLayout(layout);
      onUpdate();
    } catch {
      setSaveError(true);
    }
  };

  // If WebGL not supported, show fallback message
  if (!webGLSupported) {
    return (
      <div className="w-full rounded-2xl border border-slate-800 bg-slate-900 flex flex-col items-center justify-center gap-3 p-10 text-center">
        <Eye size={32} className="text-slate-600" />
        <div className="text-slate-400 text-sm font-medium">
          3D Floor View requires WebGL support.
        </div>
        <div className="text-slate-600 text-xs">
          <button type="button" onClick={onFallback} className="rounded-lg bg-slate-700 px-4 py-2 text-white">Return to 2D Map</button>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="relative flex min-h-10 flex-wrap items-center justify-start gap-x-3 bg-slate-950/95 px-2 py-1 text-[10px] text-slate-200">
        {(["Available", "Smart Fit", "Selected", "Occupied", "Alert"] as const).map((label, index) => (
          <span key={label} className="flex items-center gap-1"><span className={["bg-emerald-400", "bg-amber-400", "bg-rose-400", "bg-slate-400", "bg-red-500"][index] + " size-2 rounded-full"} />{label}</span>
        ))}
        <span className="ml-auto font-semibold">{vacantCount} of {visibleTables.length} tables available</span>
      </div>
    <div
      ref={containerRef}
      tabIndex={0}
      aria-label="Interactive dining floor"
      className={`group/floor-stage relative w-full overflow-hidden transition-all duration-300 ${isFullscreen
          ? "fixed inset-0 z-[100] w-screen h-screen rounded-none border-none bg-slate-950 shadow-none"
          : "rounded-2xl border border-slate-700/60 bg-slate-900 shadow-2xl h-[clamp(360px,65dvh,540px)] lg:h-[clamp(420px,calc(100dvh-19rem),680px)]"
        }`}
      style={
        isFullscreen
          ? { height: "100vh", width: "100vw", minHeight: "100vh" }
          : undefined
      }
    >
      {isEditorMode ? <DineFloorTabs
        floors={floors} activeFloorId={activeFloor.id} onSwitch={setActiveFloorId}
        viewMode={viewMode} onToggleViewMode={() => setViewMode(viewMode === "avenue" ? "single_block" : "avenue")}
        isReadOnly={!canEditLayout} isEditorMode={isEditorMode}
        onToggleEditor={() => setEditorMode(false)} isDirty={isDirty}
        isSaving={isSaving} onSave={handleSave} onAddFloor={addFloor}
        isFullscreen={isFullscreen} onToggleFullscreen={toggleFullscreen}
      /> : <div className="absolute inset-x-0 top-0 z-20 flex flex-wrap items-center justify-between gap-2 bg-slate-950/85 p-2 text-xs text-slate-100">
        <div role="group" aria-label="Camera focus" className="flex gap-1 rounded-full bg-white/10 p-1 backdrop-blur-md">
          <span className="group/table-focus relative">
            <button
              type="button"
              aria-disabled={!selected}
              aria-describedby={selected ? undefined : tableFocusHintId}
              aria-pressed={focusTable && !!selected}
              onClick={() => { if (selected) setFocusTable(true); }}
              className="rounded-full px-3 py-1.5 font-semibold aria-pressed:bg-white aria-pressed:text-slate-950 aria-pressed:shadow aria-disabled:cursor-help aria-disabled:opacity-45"
            >
              Table
            </button>
            {!selected && (
              <span id={tableFocusHintId} role="tooltip"
                className="pointer-events-none absolute left-0 top-full z-10 mt-2 hidden w-max rounded-md border border-white/15 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100 shadow-md group-hover/table-focus:block group-focus-within/table-focus:block">
                Select a table to focus
              </span>
            )}
          </span>
          <button type="button" aria-pressed={!focusTable || !selected} onClick={() => setFocusTable(false)}
            className="rounded-full px-3 py-1.5 font-semibold aria-pressed:bg-white aria-pressed:text-slate-950 aria-pressed:shadow">Hall</button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label="Hall angle" value={cameraPreset} onChange={(event) => {
            setCameraPreset(event.target.value as typeof cameraPreset);
            setFocusTable(false);
          }} className="rounded-md bg-slate-800 p-1.5">
            <option value="isometric">¾ Isometric</option><option value="top_down">Top-Down</option>
            <option value="front">Front</option>
          </select>
          {canEditLayout && <button type="button" className="p-1.5" onClick={() => {
            setActiveFloorId(activeFloor.id);
            setEditorMode(true);
          }}>Edit Layout</button>}
          <button type="button" className="p-1.5" onClick={toggleFullscreen} aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}>
            {isFullscreen ? "Exit fullscreen" : "Fullscreen"}
          </button>
        </div>
      </div>}
      {saveError && <p role="alert" className="absolute top-16 left-3 z-40 rounded bg-rose-950 p-2 text-sm text-white">Layout could not be saved. Try again.</p>}
      {isFullscreen && <p className="absolute top-20 right-3 z-30 rounded bg-slate-950/90 p-2 text-xs text-white">Press Esc to exit full screen</p>}

      {/* ── 3D Canvas ──────────────────────────────────────────── */}
      <div className={`absolute inset-x-0 overflow-hidden ${isEditorMode ? "top-11 bottom-0 lg:group-has-[[data-floor-editor]]/floor-stage:right-[22rem]" : "top-20 bottom-10 sm:top-12"}`}>
        {activeFloor && (
          <DineFloorCanvas
            floors={layout.floors}
            activeFloorId={activeFloor.id}
            onSwitchFloor={(id) => isEditorMode ? setActiveFloorId(id) : onSelectSection(id)}
            viewMode={isEditorMode ? viewMode : "avenue"}
            cameraPreset={cameraPreset}
            focusTableId={focusTable ? selected?.id : undefined}
            sectionFloorId={sectionFloor?.id}
            recommendedTableIds={recommendedTableIds}
            blockedTableIds={blockedTableIds}
            onContextLost={handleWebGLFailure}
            floor={activeFloor}
            getOccupancy={getOccupancy}
            prefix={prefix}
            hoveredTableId={hoveredTableId}
            selectedTableId={selectedTableId}
            isEditorMode={isEditorMode}
            onTableClick={(id) => {
              setSelectedTableId(id);
              const floor = floors.find((entry) => entry.tables.some((table) => table.id === id));
              if (isEditorMode && floor) setActiveFloorId(floor.id);
            }}
            onTableHover={(id, x, y) => {
              setHoveredTableId(id);
              setHoverPoint(x !== undefined && y !== undefined ? { x, y } : null);
            }}
            onTableDrag={(tblId, nx, nz) =>
              updateTable(activeFloor.id, tblId, { x: nx, z: nz })
            }
            onDecorDrag={(idx, nx, nz) =>
              updateDecoration(activeFloor.id, idx, { x: nx, z: nz })
            }
            onWallDrag={(idx, newFrom, newTo) =>
              updateWall(activeFloor.id, idx, { from: newFrom, to: newTo })
            }
            onWallRotate={(idx) => {
              const w = activeFloor?.walls?.[idx];
              if (!w) return;
              const dx = w.to[0] - w.from[0];
              const dz = w.to[1] - w.from[1];
              const len = Math.sqrt(dx * dx + dz * dz);
              const cx = (w.from[0] + w.to[0]) / 2;
              const cz = (w.from[1] + w.to[1]) / 2;
              const isHorizontal = Math.abs(dx) > Math.abs(dz);
              const newFrom: [number, number] = isHorizontal
                ? [Math.round(cx * 2) / 2, Math.round((cz - len / 2) * 2) / 2]
                : [Math.round((cx - len / 2) * 2) / 2, Math.round(cz * 2) / 2];
              const newTo: [number, number] = isHorizontal
                ? [Math.round(cx * 2) / 2, Math.round((cz + len / 2) * 2) / 2]
                : [Math.round((cx + len / 2) * 2) / 2, Math.round(cz * 2) / 2];
              updateWall(activeFloor.id, idx, { from: newFrom, to: newTo });
            }}
            onDeleteWall={(idx) => removeWall(activeFloor.id, idx)}
            onUpdateTable={(tblId, updates) =>
              updateTable(activeFloor.id, tblId, updates)
            }
            onDeleteTable={(tblId) => deleteTable(activeFloor.id, tblId)}
          />
        )}
      </div>

      {/* ── HUD Overlay (Guest seating & ops - active outside editor mode) ── */}
      {!isEditorMode && selected && (
        <div data-table-details className="pointer-events-none absolute inset-x-2 bottom-3 top-24 z-30 flex min-h-0 items-end justify-end sm:inset-x-3 sm:top-16">
          <DineTableHUD
            tableId={selected.id}
            tables={allTables}
            getOccupancy={getOccupancy}
            waitingTokens={waitingTokens}
            prefix={prefix}
            skippedToken={skippedTokens.find((token) => token.assigned_line === selected.id)}
            onRecall={(tokenNumber) => openOperation(() => onRecall(tokenNumber))}
            onAssignTable={(table) => openOperation(() => onAssignTable(table))}
            onWalkIn={(id) => openOperation(() => onWalkIn(id))}
            isReadOnly={isReadOnly}
            isPaused={isPaused}
            onFreeTable={(id, name) => openOperation(() => onFreeTable(id, name))}
            onFreeSingleParty={(token, id, name) => openOperation(() => onFreeSingleParty(token, id, name))}
            onSkipTable={onSkipTable}
            onSeatNext={onSeatNext}
            onOpenAssignModal={(token) => openOperation(() => onOpenAssignModal(token))}
            onJoinTable={(token, id, name) => openOperation(() => onJoinTable(token, id, name))}
            onOpenCapacityEdit={(table, event) => openOperation(() => onOpenCapacityEdit(table, event))}
            onUpdatePaymentStatus={onUpdatePaymentStatus}
            vacantTables={vacantTables.filter((table) => !blockedTableIds.has(table.id))}
            isBlocked={blockedTableIds.has(selected.id)}
            canEditLayout={canEditLayout}
            sectionName={floors.find((floor) => floor.tables.some((table) => table.id === selected.id))?.name}
            onClose={handleHudClose}
          />
        </div>
      )}

      {/* ── Editor Side Panel ──────────────────────────────────── */}
      {isEditorMode && activeFloor && (
        <DineFloorEditor
          floor={activeFloor}
          allFloors={layout.floors}
          activeFloorId={activeFloor.id}
          onSwitchFloor={setActiveFloorId}
          allTables={tables}
          selectedTableId={selectedTableId}
          onSelectTable={setSelectedTableId}
          onUpdateTable={(tableId, updates) =>
            updateTable(activeFloor.id, tableId, updates)
          }
          onDeleteTable={(tableId) => deleteTable(activeFloor.id, tableId)}
          onAddTable={(floorId, custom) => addTable(floorId, custom)}
          onMoveTableToFloor={(tableId, toFloorId) =>
            moveTableToFloor(tableId, activeFloor.id, toFloorId)
          }
          onAddDecoration={(item) => addDecoration(activeFloor.id, item)}
          onRemoveDecoration={(i) => removeDecoration(activeFloor.id, i)}
          onUpdateDecoration={(i, updates) => updateDecoration(activeFloor.id, i, updates)}
          onAddWall={(wall) => addWall(activeFloor.id, wall)}
          onRemoveWall={(i) => removeWall(activeFloor.id, i)}
          onUpdateWall={(i, updates) => updateWall(activeFloor.id, i, updates)}
          onUpdateFloorMeta={(updates) => updateFloorMeta(activeFloor.id, updates)}
          onMakeSquarePlot={(size) => makeSquarePlot(activeFloor.id, size)}
          onPackTablesInside={() => packTablesInside(activeFloor.id)}
          viewMode={viewMode}
          onToggleViewMode={() => setViewMode(viewMode === "single_block" ? "avenue" : "single_block")}
          onAutoFitRoom={() => autoFitRoom(activeFloor.id)}
          onAutoOrganizeFloor={() => autoOrganizeFloor(activeFloor.id)}
          onSplitTables={splitTables}
          onAddFloor={addFloor}
          onRemoveFloor={removeFloor}
          isReadOnly={isReadOnly}
        />
      )}

      {!isEditorMode && hovered && hoverPoint && !selected && (
        <div className="pointer-events-none fixed z-30 max-w-[min(90vw,24rem)] rounded-full bg-slate-950/95 px-3 py-1.5 text-xs text-white shadow" style={{
          left: Math.max(8, Math.min(hoverPoint.x, window.innerWidth - 290)),
          top: Math.max(8, hoverPoint.y - 42),
        }}>
          {hovered.name} · {hovered.capacity}p · {hovered.section || "Main Dining"} · {(() => {
            const status = getOccupancy(hovered.id, hovered.capacity);
            return status.primaryToken
              ? `Token ${prefix}${status.primaryToken.token_number} · ${status.elapsedMins}m dining`
              : blockedTableIds.has(hovered.id) ? "Unavailable" : "Clean & Ready";
          })()}
        </div>
      )}

      {!selected && !isEditorMode && <p className="pointer-events-none absolute inset-x-0 bottom-12 text-center text-xs text-slate-300">
        Drag to orbit · scroll or pinch to zoom · select a table
      </p>}
    </div></>
  );
}
