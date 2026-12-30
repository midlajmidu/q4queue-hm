"use client";

import type { RestaurantLayout } from "./hooks/useFloorLayout";

import React, { useState, useCallback, useEffect, useId, useRef, useMemo } from "react";
import { ServingToken, WaitingToken, TableConfig } from "@/types/api";
import type { TableLifecycleStatus } from "@/types/dine";
import { use3DTableState, getTokenPax } from "./hooks/use3DTableState";
import { useFloorLayout } from "./hooks/useFloorLayout";
import DineFloorTabs from "./DineFloorTabs";
import DineTableHUD from "./DineTableHUD";
import DineFloorEditor from "./DineFloorEditor";
import { ClipboardList, Eye, Maximize2, Minimize2, Pencil, RotateCcw, Search, UserPlus, Users, UtensilsCrossed, X } from "lucide-react";
import { getFloorAbbreviation, resolveFloorFullName, formatDisplayPhone } from "./floorLabels";
import { getPreJoinedGroups, JoinedTableGroup } from "./tableNeighbors";
import { formatMinutes } from "@/lib/time-utils";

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
  onAssignTable: (table: TableConfig, joinedCapacity?: number) => void;
  onWalkIn: (tableId: number) => void;
  recommendedTableIds: ReadonlySet<number>;
  blockedTableIds: ReadonlySet<number>;
  benchFullTableIds?: ReadonlySet<number>;
  onToggleBenchFull?: (tableId: number) => void;
  skippedTokens: WaitingToken[];
  removedTokens?: WaitingToken[];
  onRecall: (tokenNumber: number) => void;
  onRecallToken?: (token: WaitingToken) => void;
  onViewToken?: (token: WaitingToken, status: "waiting" | "skipped" | "deleted") => void;
  onUndoRemoveToken?: (token: WaitingToken) => void;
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
  onSeatNext: (tableId: number, capacity: number, preJoinedGroup?: JoinedTableGroup | null) => void;
  onSeatWaitingParty?: (token: WaitingToken, tableId: number, preJoinedGroup?: JoinedTableGroup | null) => Promise<boolean | void> | void;
  onOpenAssignModal: (token: WaitingToken) => void;
  onJoinTable: (
    token: ServingToken | null,
    currentTableId: number,
    currentTableName: string
  ) => void;
  onSplitJoinedGroup?: (group: JoinedTableGroup) => void;
  onOpenCapacityEdit: (tbl: TableConfig, e: React.MouseEvent) => void;
  tableStatusOverrides?: Record<number, TableLifecycleStatus>;
  onGiveBill?: (tableId: number) => void | Promise<void>;
  onGiveBillSingleParty?: (token: ServingToken, tableId: number, tableName: string) => void | Promise<void>;
  onUpdatePaymentStatus?: (tokenId: string, nextStatus: "pending" | "unpaid" | "paid") => void | Promise<void>;
  onOpenPaymentPicker?: (tableId: number, tableName: string, tokens: ServingToken[]) => void;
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
  queueId, sharedLayout, selectedSection, onSelectSection, canEditLayout, onFallback, onAssignTable, onWalkIn, recommendedTableIds, blockedTableIds, benchFullTableIds, onToggleBenchFull, skippedTokens, removedTokens = [], onRecall, onRecallToken, onViewToken, onUndoRemoveToken,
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
  onSeatWaitingParty,
  onOpenAssignModal,
  onJoinTable,
  onSplitJoinedGroup,
  onOpenCapacityEdit,
  tableStatusOverrides,
  onGiveBill,
  onGiveBillSingleParty,
  onUpdatePaymentStatus,
  onOpenPaymentPicker,
}: Props) {
  const [webGLSupported, setWebGLSupported] = useState(true);
  const [hoveredTableId, setHoveredTableId] = useState<number | null>(null);
  const [selectedTableId, setSelectedTableId] = useState<number | null>(null);
  const [hoverPoint, setHoverPoint] = useState<{ x: number; y: number } | null>(null);
  const [cameraPreset, setCameraPreset] = useState<"isometric" | "top_down" | "front">("isometric");
  const [focusTable, setFocusTable] = useState(false);
  const [paperViewOpen, setPaperViewOpen] = useState(false);
  const [paperTab, setPaperTab] = useState<"waiting" | "skipped" | "removed">("waiting");
  const [paperSearch, setPaperSearch] = useState("");
  const [paperPaxFilter, setPaperPaxFilter] = useState<"all" | "1-2" | "3-4" | "5-6" | "7+">("all");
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
        // Let top-level dialogs / modals handle Escape first before exiting CSS fullscreen
        if (document.querySelector("dialog[open], [role='dialog']")) return;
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
  const canEdit = canEditLayout && !isReadOnly;
  const isEditorMode = canEdit && editing;

  const floors = layout.floors;
  const preJoinedGroups = useMemo(() => getPreJoinedGroups(floors, tables), [floors, tables]);

  // Table occupancy state (joined-group aware, matching DineTableGrid)
  const { getOccupancy } = use3DTableState(
    tables,
    allServingTokens,
    preJoinedGroups,
    benchFullTableIds
  );

  // Ready & unblocked vacant tables (respects pre-joined group occupancy)
  const readyVacantTables = useMemo(
    () => tables.filter((t) => getOccupancy(t.id, t.capacity).isVacant && !blockedTableIds.has(t.id)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tables, allServingTokens, preJoinedGroups, blockedTableIds]
  );

  const sectionKey = selectedSection.trim().toLowerCase();
  const exactFloor = floors.find(
    (floor) => floor.id.toLowerCase() === sectionKey || floor.name.toLowerCase() === sectionKey
  );
  const sectionFloor =
    exactFloor ??
    floors.find((floor) =>
      floor.tables.some((table) => (table.section || "Main Dining").trim().toLowerCase() === sectionKey)
    );
  const activeFloor = (isEditorMode ? floors.find((floor) => floor.id === activeFloorId) : sectionFloor) ?? floors[0];
  const allTables = floors.flatMap((floor) => floor.tables);
  const selected = allTables.find((table) => table.id === selectedTableId);
  const hovered = allTables.find((table) => table.id === hoveredTableId);
  const visibleTables =
    selectedSection === "all"
      ? allTables
      : exactFloor
        ? allTables.filter((table) => exactFloor.tables.some((item) => item.id === table.id))
        : allTables.filter((table) => (table.section || "Main Dining").trim().toLowerCase() === sectionKey);
  const vacantCount = visibleTables.filter((table) => getOccupancy(table.id, table.capacity).isVacant && !blockedTableIds.has(table.id)).length;
  const selectedJoinedGroup = useMemo(
    () => (selected ? preJoinedGroups.find((g) => g.tableIds.includes(selected.id)) ?? null : null),
    [preJoinedGroups, selected]
  );

  const paperSourceTokens = useMemo(() => {
    if (paperTab === "skipped") return skippedTokens;
    if (paperTab === "removed") return removedTokens;
    return waitingTokens;
  }, [paperTab, waitingTokens, skippedTokens, removedTokens]);

  const filteredPaperTokens = useMemo(() => {
    return paperSourceTokens.filter((token) => {
      const pax = getTokenPax(token);
      if (paperPaxFilter === "1-2" && (pax < 1 || pax > 2)) return false;
      if (paperPaxFilter === "3-4" && (pax < 3 || pax > 4)) return false;
      if (paperPaxFilter === "5-6" && (pax < 5 || pax > 6)) return false;
      if (paperPaxFilter === "7+" && pax < 7) return false;
      if (paperSearch.trim()) {
        const q = paperSearch.toLowerCase().trim().replace(/^#/, "");
        const num = `${prefix}${token.token_number}`.toLowerCase();
        const name = (token.customer_name || "").toLowerCase();
        const phone = (formatDisplayPhone(token.customer_phone) || "").toLowerCase();
        if (!num.includes(q) && !String(token.token_number).includes(q) && !name.includes(q) && !phone.includes(q)) {
          return false;
        }
      }
      return true;
    });
  }, [paperSourceTokens, paperPaxFilter, paperSearch, prefix]);

  useEffect(() => {
    // Reset selection when the operational section or editor mode changes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSelectedTableId(null);
    setHoveredTableId(null);
    setFocusTable(false);
    setSaveError(false);
  }, [selectedSection, isEditorMode]);

  // Keep user in fullscreen during customer assignment, walk-in, and table operations!
  const openOperation = (action: () => void) => {
    action();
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
          <button type="button" onClick={onFallback} className="rounded-lg bg-slate-700 px-4 py-2 text-white">Return to Tables</button>
        </div>
      </div>
    );
  }

  return (
    <>
    <div
      ref={containerRef}
      tabIndex={0}
      aria-label="Interactive dining floor"
      className={`group/floor-stage relative w-full overflow-hidden transition-all duration-300 ${isFullscreen
          ? "fixed inset-0 z-[100] w-screen h-screen rounded-none border-none bg-slate-950 shadow-none"
          : "rounded-xl border border-slate-200 bg-slate-900 shadow-sm dark:border-slate-700 h-[clamp(360px,70dvh,700px)] lg:h-[max(420px,calc(100dvh-14rem))]"
        }`}
      style={
        isFullscreen
          ? { height: "100vh", width: "100vw", minHeight: "100vh" }
          : undefined
      }
    >
      {isEditorMode && activeFloor ? <DineFloorTabs
        floors={floors} activeFloorId={activeFloor.id} onSwitch={setActiveFloorId}
        viewMode={viewMode} onToggleViewMode={() => setViewMode(viewMode === "avenue" ? "single_block" : "avenue")}
        isReadOnly={!canEdit} isEditorMode={isEditorMode}
        onToggleEditor={async () => {
          setSaveError(false);
          if (isDirty) {
            try {
              await saveLayout(layout);
              onUpdate();
            } catch {
              setSaveError(true);
              return;
            }
          }
          setEditorMode(false);
        }} isDirty={isDirty}
        isSaving={isSaving} onSave={handleSave} onAddFloor={addFloor}
        isFullscreen={isFullscreen} onToggleFullscreen={toggleFullscreen}
      /> : <div className="absolute inset-x-0 top-0 z-20 flex h-14 items-center justify-between gap-3 overflow-x-auto border-b border-white/10 bg-slate-950 px-3 text-xs text-slate-100 sm:px-4">
        <div role="group" aria-label="Camera focus" className="flex shrink-0 gap-0.5 rounded-lg bg-slate-800 p-1">
          <span className="group/table-focus relative">
            <button
              type="button"
              aria-disabled={!selected}
              title={selected ? "Focus selected table" : "Select a table to focus"}
              aria-describedby={selected ? undefined : tableFocusHintId}
              aria-pressed={focusTable && !!selected}
              onClick={() => { if (selected) setFocusTable(true); }}
              className="h-8 rounded-md px-3 font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-400 aria-pressed:bg-white aria-pressed:text-slate-950 aria-disabled:cursor-help aria-disabled:opacity-50"
            >
              Table
            </button>
            {!selected && (
              <span id={tableFocusHintId} role="tooltip"
                className="sr-only">
                Select a table to focus
              </span>
            )}
          </span>
          <button type="button" aria-pressed={!focusTable || !selected} onClick={() => setFocusTable(false)}
            className="h-8 rounded-md px-3 font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-400 aria-pressed:bg-white aria-pressed:text-slate-950">Hall</button>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <select aria-label="Hall angle" value={cameraPreset} onChange={(event) => {
            setCameraPreset(event.target.value as typeof cameraPreset);
            setFocusTable(false);
          }} className="h-9 rounded-lg border border-slate-700 bg-slate-800 px-2 text-xs text-slate-100 focus-visible:outline-2 focus-visible:outline-indigo-400">
            <option value="isometric">¾ Isometric</option><option value="top_down">Top-Down</option>
            <option value="front">Front</option>
          </select>
          <button
            type="button"
            aria-pressed={paperViewOpen}
            onClick={() => {
              setPaperViewOpen((prev) => {
                const next = !prev;
                if (next) setSelectedTableId(null);
                return next;
              });
            }}
            className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-indigo-400 cursor-pointer ${
              paperViewOpen
                ? "bg-indigo-600 text-white shadow-sm"
                : "bg-slate-800 text-slate-100 hover:bg-slate-700"
            }`}
            title="Open Paper View waitlist panel inside 3D view"
          >
            <ClipboardList size={13} />
            <span>Paper View</span>
            {waitingTokens.length > 0 && (
              <span className={`rounded-full px-1.5 py-0.2 text-[10px] font-bold ${
                paperViewOpen ? "bg-white/20 text-white" : "bg-indigo-500 text-white"
              }`}>
                {waitingTokens.length}
              </span>
            )}
          </button>
          {canEdit && activeFloor && <button type="button" className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-slate-300 transition-colors hover:bg-slate-800 hover:text-white focus-visible:outline-2 focus-visible:outline-indigo-400 cursor-pointer" onClick={() => {
            setPaperViewOpen(false);
            setSaveError(false);
            setActiveFloorId(activeFloor.id);
            setEditorMode(true);
          }}><Pencil size={14} aria-hidden="true" />Edit layout</button>}
          <button type="button" className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-slate-300 transition-colors hover:bg-slate-800 hover:text-white focus-visible:outline-2 focus-visible:outline-indigo-400 cursor-pointer" onClick={toggleFullscreen} aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}>
            {isFullscreen ? <Minimize2 size={14} aria-hidden="true" /> : <Maximize2 size={14} aria-hidden="true" />}
            {isFullscreen ? "Exit fullscreen" : "Fullscreen"}
          </button>
        </div>
      </div>}
      {saveError && <p role="alert" className="absolute top-16 left-3 z-40 rounded bg-rose-950 p-2 text-sm text-white">Layout could not be saved. Try again.</p>}
      {isFullscreen && <p className={`absolute right-3 z-30 rounded bg-slate-950/90 p-2 text-xs text-white ${isEditorMode ? "top-24" : "top-20"}`}>Press Esc to exit full screen</p>}

      {/* ── 3D Canvas ──────────────────────────────────────────── */}
      <div className={`absolute inset-x-0 overflow-hidden ${isEditorMode ? "top-11 bottom-0 lg:group-has-[[data-floor-editor]]/floor-stage:right-[22rem]" : "top-14 bottom-10"}`}>
        {activeFloor && (
          <DineFloorCanvas
            floors={layout.floors}
            preJoinedGroups={preJoinedGroups}
            activeFloorId={activeFloor.id}
            onSwitchFloor={(id) => isEditorMode ? setActiveFloorId(id) : onSelectSection(id)}
            viewMode={isEditorMode ? viewMode : "avenue"}
            cameraPreset={cameraPreset}
            focusTableId={focusTable ? selected?.id : undefined}
            sectionFloorId={sectionFloor?.id}
            selectedSection={selectedSection}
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
              setPaperViewOpen(false);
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
            onDeleteTable={(tblId) => {
              deleteTable(activeFloor.id, tblId);
              if (selectedTableId === tblId) setSelectedTableId(null);
            }}
          />
        )}
      </div>

      {/* ── In-3D Paper View Overlay Panel (works in normal & fullscreen) ── */}
      {!isEditorMode && paperViewOpen && (
        <aside
          aria-label="3D Paper View waitlist"
          className="absolute bottom-12 right-2 top-16 z-30 flex w-[calc(100%-1rem)] max-w-[390px] flex-col overflow-hidden rounded-2xl border border-[#E6E4F8] dark:border-slate-700/80 bg-white/95 dark:bg-slate-900/95 text-[#151B35] dark:text-slate-100 shadow-[0_20px_50px_-12px_rgba(21,27,53,0.22)] backdrop-blur-xl sm:right-3"
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-2.5 border-b border-[#ECEEF7] dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3.5 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#F0EEFF] dark:bg-[#513BFA]/20 text-[#513BFA] dark:text-[#A78BFA]">
                <ClipboardList size={17} />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-extrabold tracking-tight text-[#151B35] dark:text-white truncate">
                  Paper View
                </h3>
                <p className="text-[11px] font-medium text-[#71809F] dark:text-slate-400">
                  {waitingTokens.length} waiting · {vacantCount} ready
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {!isReadOnly && (
                <button
                  type="button"
                  disabled={isPaused}
                  onClick={() => openOperation(() => {
                    const preferred =
                      readyVacantTables.find((t) => visibleTables.some((v) => v.id === t.id)) ??
                      readyVacantTables[0] ??
                      visibleTables.find((t) => !blockedTableIds.has(t.id)) ??
                      visibleTables[0];
                    onWalkIn(preferred?.id ?? 1);
                  })}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#513BFA] hover:bg-[#432EE0] px-3 py-1.5 text-xs font-bold text-white shadow-[0_4px_12px_rgba(81,59,250,0.24)] transition-colors disabled:opacity-50 cursor-pointer"
                >
                  <UserPlus size={13} />
                  Walk-in
                </button>
              )}
              <button
                type="button"
                aria-label="Close Paper View"
                onClick={() => setPaperViewOpen(false)}
                className="flex size-8 items-center justify-center rounded-xl text-[#71809F] dark:text-slate-400 hover:bg-[#F0EEFF] dark:hover:bg-slate-800 hover:text-[#151B35] dark:hover:text-white transition-colors cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
          </div>

          {/* 3 Status Tabs: Waiting / Skipped / Removed (matching Guest Waitlist) */}
          <div className="flex items-center border-b border-[#ECEEF7] dark:border-slate-800 bg-white dark:bg-slate-900 px-3 shrink-0" role="tablist" aria-label="Paper view status">
            {([
              { id: "waiting" as const, label: "Waiting", count: waitingTokens.length },
              { id: "skipped" as const, label: "Skipped", count: skippedTokens.length },
              { id: "removed" as const, label: "Removed", count: removedTokens.length },
            ]).map((tab) => {
              const active = paperTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setPaperTab(tab.id)}
                  className={`relative flex-1 flex items-center justify-center gap-1.5 py-2.5 text-xs font-bold transition-colors cursor-pointer ${
                    active
                      ? "text-[#513BFA] dark:text-[#A78BFA]"
                      : "text-[#71809F] dark:text-slate-400 hover:text-[#151B35] dark:hover:text-slate-200"
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none ${
                      active
                        ? "bg-[#F0EEFF] dark:bg-[#513BFA]/25 text-[#513BFA] dark:text-[#C4B5FD]"
                        : "bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400"
                    }`}
                  >
                    {tab.count}
                  </span>
                  {active && (
                    <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-[#513BFA]" />
                  )}
                </button>
              );
            })}
          </div>

          {/* Search & Pax Filters */}
          <div className="border-b border-[#ECEEF7] dark:border-slate-800 bg-[#F7F8FC] dark:bg-slate-950/60 px-4 py-2.5 space-y-2 shrink-0">
            <div className="relative">
              <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#94A3B8]" />
              <input
                type="text"
                value={paperSearch}
                onChange={(e) => setPaperSearch(e.target.value)}
                placeholder="Search token #, name, or phone..."
                className="w-full rounded-xl border border-[#E2E5F3] dark:border-slate-700 bg-white dark:bg-slate-900 py-1.5 pl-9 pr-8 text-xs font-medium text-[#151B35] dark:text-white placeholder:text-[#94A3B8] focus:border-[#513BFA] focus:outline-none focus:ring-2 focus:ring-[#513BFA]/15 transition-all"
              />
              {paperSearch && (
                <button
                  type="button"
                  onClick={() => setPaperSearch("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-[#94A3B8] hover:text-[#151B35] dark:hover:text-white cursor-pointer"
                >
                  <X size={13} />
                </button>
              )}
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              {(["all", "1-2", "3-4", "5-6", "7+"] as const).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setPaperPaxFilter(key)}
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold transition-all cursor-pointer ${
                    paperPaxFilter === key
                      ? "bg-[#513BFA] text-white shadow-[0_2px_8px_rgba(81,59,250,0.28)]"
                      : "border border-[#E5E7F2] dark:border-slate-700 bg-white dark:bg-slate-800 text-[#71809F] dark:text-slate-300 hover:border-[#C7BFFA] hover:text-[#513BFA] dark:hover:text-white"
                  }`}
                >
                  {key === "all" ? "All Pax" : `${key}p`}
                </button>
              ))}
            </div>
          </div>

          {/* Token Cards */}
          <div className="flex-1 overflow-y-auto bg-[#F7F8FC] dark:bg-slate-950/40 p-3 pb-20 space-y-2">
            {filteredPaperTokens.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#D8D4F8] dark:border-slate-700 bg-white dark:bg-slate-900/60 py-10 px-6 text-center">
                <div className="mx-auto mb-3 flex size-10 items-center justify-center rounded-2xl bg-[#F0EEFF] dark:bg-[#513BFA]/20 text-[#513BFA] dark:text-[#A78BFA]">
                  <UtensilsCrossed size={18} />
                </div>
                <p className="text-xs font-bold text-[#151B35] dark:text-white">
                  {paperSourceTokens.length === 0
                    ? paperTab === "waiting"
                      ? "Waitlist is clear"
                      : paperTab === "skipped"
                      ? "No skipped tokens"
                      : "No removed tokens"
                    : "No matching guests"}
                </p>
                <p className="mt-1 text-[11px] text-[#71809F] dark:text-slate-400">
                  {paperSourceTokens.length === 0
                    ? paperTab === "waiting"
                      ? "New waiting parties will appear here automatically."
                      : paperTab === "skipped"
                      ? "Skipped guests will appear here for recall."
                      : "Removed guests will appear here."
                    : "Try clearing your search or pax filter."}
                </p>
              </div>
            ) : (
              filteredPaperTokens.map((token) => {
                const pax = getTokenPax(token);
                const cleanPhone = formatDisplayPhone(token.customer_phone);
                const tokenStatus: "waiting" | "skipped" | "deleted" =
                  paperTab === "skipped" ? "skipped" : paperTab === "removed" ? "deleted" : "waiting";

                return (
                  <div
                    key={token.id || `${paperTab}-${token.token_number}`}
                    className="rounded-2xl border border-[#E6E8F5] dark:border-slate-800 bg-white dark:bg-slate-900 p-3 shadow-[0_2px_8px_rgba(21,27,53,0.04)] hover:border-[#C7BFFA] dark:hover:border-[#513BFA]/50 transition-all space-y-2.5"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span className="flex h-9 min-w-[50px] shrink-0 items-center justify-center rounded-xl bg-[#F0EEFF] dark:bg-[#513BFA]/20 px-2 font-mono text-xs font-extrabold text-[#513BFA] dark:text-[#C4B5FD]">
                        #{prefix}{token.token_number}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <p className="truncate text-sm font-bold text-[#151B35] dark:text-white">
                            {token.customer_name || "Guest"}
                          </p>
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[#F7F8FC] dark:bg-slate-800 border border-[#ECEEF7] dark:border-slate-700 px-1.5 py-0.5 text-[10.5px] font-bold text-[#151B35] dark:text-slate-200">
                            <Users size={10} className="text-[#513BFA] dark:text-[#A78BFA]" />
                            {pax} Pax
                          </span>
                        </div>
                        <p className="mt-0.5 truncate font-mono text-[11px] font-medium text-[#71809F] dark:text-slate-400">
                          {cleanPhone || "No phone"}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => openOperation(() => onViewToken?.(token, tokenStatus))}
                        title="View Details"
                        aria-label={`View details for token ${prefix}${token.token_number}`}
                        className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-[#E6E8F5] dark:border-slate-700 bg-[#F7F8FC] dark:bg-slate-800 text-[#71809F] dark:text-slate-400 hover:bg-[#F0EEFF] hover:text-[#513BFA] hover:border-[#C7BFFA] dark:hover:bg-slate-700 dark:hover:text-white transition-colors cursor-pointer"
                      >
                        <Eye size={13.5} />
                      </button>
                    </div>

                    {paperTab === "waiting" && !isReadOnly && (
                      <button
                        type="button"
                        onClick={() => openOperation(() => onOpenAssignModal(token))}
                        disabled={isReadOnly || isPaused}
                        className="w-full inline-flex items-center justify-center rounded-xl bg-[#10B981] hover:bg-[#059669] active:scale-[0.98] px-4 py-2 text-xs font-bold text-white shadow-[0_3px_10px_rgba(16,185,129,0.22)] transition-all disabled:opacity-45 cursor-pointer"
                      >
                        Choose Table
                      </button>
                    )}

                    {paperTab === "skipped" && !isReadOnly && (
                      <div className="flex items-center justify-end">
                        <button
                          type="button"
                          onClick={() =>
                            openOperation(() => {
                              if (onRecallToken) onRecallToken(token);
                              else onOpenAssignModal(token);
                            })
                          }
                          disabled={isReadOnly || isPaused}
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#513BFA] hover:bg-[#432EE0] active:scale-[0.98] px-3.5 py-1.5 text-[11px] font-bold text-white shadow-[0_2px_8px_rgba(81,59,250,0.22)] transition-all disabled:opacity-45 cursor-pointer"
                        >
                          <RotateCcw size={12} />
                          Recall
                        </button>
                      </div>
                    )}

                    {paperTab === "removed" && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center rounded-md bg-rose-50 dark:bg-rose-950/50 border border-rose-200/80 dark:border-rose-800/60 px-2 py-0.5 text-[10px] font-bold text-rose-600 dark:text-rose-300">
                          {token.removed_by === "customer"
                            ? "By Customer"
                            : token.removed_by === "session_end"
                            ? "Session End"
                            : token.removed_by
                            ? "By Admin"
                            : "Removed"}
                        </span>
                        {!isReadOnly && onUndoRemoveToken && (
                          <button
                            type="button"
                            disabled={isPaused}
                            onClick={() => openOperation(() => onUndoRemoveToken(token))}
                            className="inline-flex items-center justify-center gap-1 rounded-lg border border-[#D8DCEB] dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-[#F0EEFF] hover:text-[#513BFA] px-2.5 py-1 text-[11px] font-bold text-[#151B35] dark:text-slate-200 transition-colors disabled:opacity-45 cursor-pointer"
                          >
                            <RotateCcw size={11} />
                            Restore
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </aside>
      )}

      {/* ── HUD Overlay (Guest seating & ops - active inside container so fullscreen shows it) ── */}
      {!isEditorMode && selected && (
        <div data-table-details className="pointer-events-none absolute inset-x-2 bottom-12 top-16 z-30 flex min-h-0 items-end justify-end sm:inset-x-3">
          <DineTableHUD
            tableId={selected.id}
            tables={allTables}
            getOccupancy={getOccupancy}
            waitingTokens={waitingTokens}
            prefix={prefix}
            skippedToken={skippedTokens.find((token) => token.assigned_line === selected.id)}
            onRecall={(tokenNumber) => openOperation(() => onRecall(tokenNumber))}
            onAssignTable={(table, joinedCapacity) => openOperation(() => onAssignTable(table, joinedCapacity))}
            onWalkIn={(id) => openOperation(() => onWalkIn(id))}
            isReadOnly={isReadOnly}
            isPaused={isPaused}
            onFreeTable={(id, name) => openOperation(() => onFreeTable(id, name))}
            onFreeSingleParty={(token, id, name) => openOperation(() => onFreeSingleParty(token, id, name))}
            onSkipTable={onSkipTable}
            onSeatNext={onSeatNext}
            onSeatWaitingParty={onSeatWaitingParty}
            onOpenAssignModal={(token) => openOperation(() => onOpenAssignModal(token))}
            onJoinTable={(token, id, name) => openOperation(() => onJoinTable(token, id, name))}
            onSplitJoinedGroup={onSplitJoinedGroup}
            onOpenCapacityEdit={(table, event) => openOperation(() => onOpenCapacityEdit(table, event))}
            tableStatusOverride={tableStatusOverrides?.[selected.id]}
            onGiveBill={onGiveBill}
            onGiveBillSingleParty={onGiveBillSingleParty}
            onUpdatePaymentStatus={onUpdatePaymentStatus}
            onOpenPaymentPicker={onOpenPaymentPicker}
            vacantTables={readyVacantTables.filter((table) => table.id !== selected.id)}
            isBlocked={blockedTableIds.has(selected.id)}
            canEditLayout={canEdit}
            preJoinedGroup={selectedJoinedGroup}
            sectionName={floors.find((floor) => floor.tables.some((table) => table.id === selected.id))?.name}
            floors={floors}
            tableShape={floors.flatMap((floor) => floor.tables).find((table) => table.id === selected.id)?.shape ?? selected.shape}
            onToggleBenchFull={onToggleBenchFull}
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

      {!isEditorMode && hovered && hoverPoint && !selected && (() => {
        const hoverFloorName = floors.find((floor) => floor.tables.some((table) => table.id === hovered.id))?.name;
        const status = getOccupancy(hovered.id, hovered.capacity);
        const partyText = status.tokens.length > 1
          ? `${status.tokens.length} parties · ${status.seatedPax}/${status.groupCapacity}${status.extraChairs > 0 ? `+${status.extraChairs}` : ""}p${status.isBenchFull ? " Full" : ""} · ${formatMinutes(status.elapsedMins)}`
          : status.primaryToken
            ? `Token ${prefix}${status.primaryToken.token_number}${status.extraChairs > 0 ? ` · ${status.seatedPax}/${status.groupCapacity}+${status.extraChairs}p` : status.isBenchFull ? " · Full (Locked)" : ""} · ${formatMinutes(status.elapsedMins)} dining`
            : blockedTableIds.has(hovered.id) ? "Unavailable" : "Clean & Ready";
        return (
          <div className="pointer-events-none fixed z-30 max-w-[min(90vw,24rem)] rounded-full bg-slate-950/95 px-3 py-1.5 text-xs text-white shadow" style={{
            left: Math.max(8, Math.min(hoverPoint.x, window.innerWidth - 290)),
            top: Math.max(8, hoverPoint.y - 42),
          }}>
            {hovered.name} · {hovered.capacity}p · {getFloorAbbreviation(resolveFloorFullName(hoverFloorName || hovered.section, floors))} · {partyText}
          </div>
        );
      })()}

      {!selected && !isEditorMode && <p className="pointer-events-none absolute inset-x-2 bottom-12 text-center text-xs text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)]">
        Drag to orbit · scroll or pinch to zoom · select a table
      </p>}
      {!isEditorMode && (
        <div aria-label="Table status legend" className="absolute inset-x-0 bottom-0 z-20 flex h-10 items-center gap-4 overflow-x-auto border-t border-white/10 bg-slate-950 px-3 text-xs text-slate-200 sm:px-4">
          {([
            ["Available", "border border-slate-400 bg-white"],
            ["Occupied", "bg-blue-500"],
            ["Lingering", "bg-red-500"],
          ] as const).map(([label, dotClass]) => (
            <span key={label} className="inline-flex shrink-0 items-center gap-1.5"><span aria-hidden="true" className={`${dotClass} size-2 rounded-full`} />{label}</span>
          ))}
          <span className="ml-auto shrink-0 tabular-nums text-slate-300">{vacantCount} of {visibleTables.length} available</span>
        </div>
      )}
    </div>
    </>
  );
}
