"use client";

import React, { Suspense, useState, useMemo, useRef, useEffect, useLayoutEffect, useCallback } from "react";
import { Canvas, useFrame, useThree, type RootState } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { ACESFilmicToneMapping, Vector3 } from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import DineFloorScene from "./DineFloorScene";
import { FloorLayout, FloorTable } from "./hooks/useFloorLayout";
import { TableOccupancy } from "./hooks/use3DTableState";
import { getTableDimensions } from "./tableDimensions";
import { getPreJoinedGroups, type JoinedTableGroup } from "./tableNeighbors";
import { resolveFloorJoinedClusters } from "./joinedTableLayout";

interface Props {
  floors?: FloorLayout[];
  preJoinedGroups?: JoinedTableGroup[];
  activeFloorId?: string;
  onSwitchFloor?: (id: string) => void;
  viewMode?: "single_block" | "avenue";
  cameraPreset?: "isometric" | "top_down" | "front";
  focusTableId?: number;
  sectionFloorId?: string;
  selectedSection?: string;
  recommendedTableIds: ReadonlySet<number>;
  blockedTableIds: ReadonlySet<number>;
  onContextLost: () => void;
  floor: FloorLayout;
  getOccupancy: (tableId: number, capacity: number) => TableOccupancy;
  prefix: string;
  hoveredTableId: number | null;
  selectedTableId: number | null;
  isEditorMode: boolean;
  onTableClick: (id: number, screenX: number, screenY: number) => void;
  onTableHover: (id: number | null, screenX?: number, screenY?: number) => void;
  onTableDrag?: (id: number, x: number, z: number) => void;
  onDecorDrag?: (index: number, x: number, z: number) => void;
  onWallDrag?: (index: number, newFrom: [number, number], newTo: [number, number]) => void;
  onWallRotate?: (index: number) => void;
  onDeleteWall?: (index: number) => void;
  onUpdateTable?: (tableId: number, updates: Partial<FloorTable>) => void;
  onDeleteTable?: (tableId: number) => void;
}

function CameraController({ target, position, request, maxDistance, onContextLost }: {
  target: Vector3;
  position: Vector3;
  request: string;
  maxDistance: number;
  onContextLost: () => void;
}) {
  const { camera, controls, gl, invalidate, size } = useThree();
  const orbit = controls as OrbitControlsImpl | null;
  const destination = useRef({ target, position });
  const moving = useRef(false);
  const latest = useRef({ target, position, width: size.width, height: size.height, maxDistance });
  useEffect(() => {
    latest.current = { target, position, width: size.width, height: size.height, maxDistance };
  }, [target, position, size.width, size.height, maxDistance]);

  useEffect(() => {
    const next = latest.current;
    const aspect = next.width / Math.max(1, next.height);
    const scale = Math.max(1, Math.min(1.7, 1.2 / aspect));
    const offset = next.position.clone().sub(next.target).multiplyScalar(scale);
    if (offset.length() > next.maxDistance) {
      offset.setLength(next.maxDistance * 0.98);
    }
    destination.current = {
      target: next.target,
      position: next.target.clone().add(offset),
    };
    moving.current = true;
    invalidate();
  }, [request, orbit, invalidate]);

  useEffect(() => {
    const stop = () => { moving.current = false; };
    const lost = (event: Event) => {
      event.preventDefault();
      onContextLost();
    };
    const redraw = () => invalidate();
    orbit?.addEventListener("change", redraw);
    orbit?.addEventListener("start", stop);
    gl.domElement.addEventListener("webglcontextlost", lost);
    return () => {
      orbit?.removeEventListener("change", redraw);
      orbit?.removeEventListener("start", stop);
      gl.domElement.removeEventListener("webglcontextlost", lost);
    };
  }, [gl, orbit, onContextLost, invalidate]);

  useFrame((_, delta) => {
    if (!orbit || !moving.current) return;
    const next = destination.current;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const blend = reduced ? 1 : 1 - Math.exp(-8 * Math.min(delta, 0.05));
    camera.position.lerp(next.position, blend);
    orbit.target.lerp(next.target, blend);
    if (camera.position.distanceToSquared(next.position) + orbit.target.distanceToSquared(next.target) < 0.0004) {
      camera.position.copy(next.position);
      orbit.target.copy(next.target);
      moving.current = false;
    }
    orbit.update();
    if (moving.current) invalidate();
  });

  return null;
}

export default function DineFloorCanvas({
  floors = [],
  preJoinedGroups,
  activeFloorId,
  onSwitchFloor,
  viewMode = "single_block",
  cameraPreset = "isometric",
  focusTableId, sectionFloorId, selectedSection = "all", recommendedTableIds, blockedTableIds, onContextLost,
  floor,
  getOccupancy,
  prefix,
  hoveredTableId,
  selectedTableId,
  isEditorMode,
  onTableClick,
  onTableHover,
  onTableDrag,
  onDecorDrag,
  onWallDrag,
  onWallRotate,
  onDeleteWall,
  onUpdateTable,
  onDeleteTable,
}: Props) {
  const [isDragging, setIsDragging] = useState(false);

  const allFloors = useMemo(() => floors.length > 0 ? floors : [floor], [floors, floor]);
  const curActiveFloorId = activeFloorId || floor.id;
  const activeFloor = allFloors.find((f) => f.id === curActiveFloorId) || allFloors[0] || floor;
  const isAvenue = viewMode === "avenue" && allFloors.length > 1;

  // Horizontal floor offsets if viewing side-by-side along the avenue
  const floorOffsets = useMemo(() => {
    if (!isAvenue) return [0];
    const offsets: number[] = [];
    let curX = 0;
    for (let i = 0; i < allFloors.length; i++) {
      offsets.push(curX);
      curX += (allFloors[i]?.room_width || 18) + 12.0;
    }
    return offsets;
  }, [allFloors, isAvenue]);

  const activeIndex = isAvenue
    ? Math.max(0, allFloors.findIndex((f) => f.id === curActiveFloorId))
    : 0;
  const activeOffsetX = floorOffsets[activeIndex] ?? 0;

  const focusedFloorIndex = allFloors.findIndex((entry) => entry.tables.some((table) => table.id === focusTableId));
  const focusedFloor = allFloors[focusedFloorIndex];
  const focusedTable = focusedFloor?.tables.find((table) => table.id === focusTableId);
  const focusedJoinOverride = useMemo(() => {
    if (!focusedFloor || !focusedTable || isEditorMode) return undefined;
    const preJoined = preJoinedGroups ?? getPreJoinedGroups(allFloors);
    return resolveFloorJoinedClusters(
      focusedFloor.tables,
      focusedFloor.room_width,
      focusedFloor.room_depth,
      getOccupancy,
      preJoined,
      selectedTableId
    ).overridesByTableId.get(focusedTable.id);
  }, [focusedFloor, focusedTable, isEditorMode, allFloors, preJoinedGroups, getOccupancy, selectedTableId]);
  const focusedX = focusedJoinOverride ? focusedJoinOverride.x : focusedTable?.x;
  const focusedZ = focusedJoinOverride ? focusedJoinOverride.z : focusedTable?.z;
  const hallWidth = isAvenue ? (floorOffsets.at(-1) ?? 0) + allFloors[allFloors.length - 1].room_width : activeFloor.room_width;
  const hallDepth = isAvenue ? Math.max(...allFloors.map((entry) => entry.room_depth)) : activeFloor.room_depth;
  const entireHall = !sectionFloorId && !isEditorMode;
  const sectionKey = selectedSection.trim().toLowerCase();
  const sectionTables = sectionFloorId
    ? (selectedSection === "all" ||
        activeFloor.id.toLowerCase() === sectionKey ||
        activeFloor.name.toLowerCase() === sectionKey
        ? activeFloor.tables
        : activeFloor.tables.filter((table) => (table.section || "Main Dining").trim().toLowerCase() === sectionKey))
    : [];
  const bounds = sectionTables.length ? {
    left: Math.min(...sectionTables.map((table) => table.x)),
    right: Math.max(...sectionTables.map((table) => table.x)),
    front: Math.min(...sectionTables.map((table) => table.z)),
    rear: Math.max(...sectionTables.map((table) => table.z)),
  } : null;
  const targetX = focusedTable && focusedX !== undefined ? (floorOffsets[focusedFloorIndex] ?? 0) + focusedX :
    entireHall ? hallWidth / 2 : activeOffsetX + (bounds ? (bounds.left + bounds.right) / 2 : activeFloor.room_width / 2);
  const targetZ = focusedTable && focusedZ !== undefined ? focusedZ : (entireHall ? hallDepth / 2 :
    bounds ? (bounds.front + bounds.rear) / 2 : activeFloor.room_depth / 2);
  const sectionSize = bounds ? Math.max(bounds.right - bounds.left, bounds.rear - bounds.front) + 7 :
    Math.max(activeFloor.room_width, activeFloor.room_depth);
  const focusedDims = focusedTable
    ? getTableDimensions(focusedTable.capacity, focusedTable.shape ?? "square", focusedTable.width, focusedTable.depth)
    : null;
  const scale = focusedDims ? Math.max(5, Math.max(focusedDims.tableW, focusedDims.tableD) * 2.5) :
    entireHall ? Math.max(hallWidth, hallDepth) : sectionSize;
  const maxDistance = Math.max(70, Math.max(hallWidth, hallDepth) * 3.5);
  const target = new Vector3(targetX, focusedTable ? 0.65 : 1.5, targetZ);
  const angle = focusedTable ? "isometric" : cameraPreset;
  const position = angle === "top_down" ? new Vector3(targetX, scale * 1.8, targetZ + 0.025) :
    angle === "front" ? new Vector3(targetX, Math.max(4, scale * 0.27), targetZ + scale * 1.15) :
    new Vector3(targetX + scale * 0.42, scale * 0.65, targetZ + scale * 1.05);
  const [initialCamera] = useState(() => ({ position: position.toArray(), fov: 32, near: 0.1, far: 800 }));
  const requestFrame = useRef<RootState["invalidate"] | null>(null);
  const handleCanvasCreated = useCallback(({ invalidate }: RootState) => {
    requestFrame.current = invalidate;
    invalidate();
  }, []);

  useLayoutEffect(() => {
    requestFrame.current?.();
  }, [
    allFloors, activeFloor, getOccupancy, selectedTableId, hoveredTableId,
    isEditorMode, blockedTableIds, recommendedTableIds, cameraPreset, focusTableId, sectionFloorId, viewMode,
  ]);

  useEffect(() => {
    const onResizeOrFullscreen = () => requestFrame.current?.();
    document.addEventListener("fullscreenchange", onResizeOrFullscreen);
    window.addEventListener("resize", onResizeOrFullscreen);
    return () => {
      document.removeEventListener("fullscreenchange", onResizeOrFullscreen);
      window.removeEventListener("resize", onResizeOrFullscreen);
    };
  }, []);

  return (
    <Canvas
      fallback={<div role="alert" className="p-6 text-white">3D rendering is unavailable. Use 2D Map above.</div>}
      camera={initialCamera}
      onCreated={handleCanvasCreated}
      shadows={isEditorMode}
      dpr={[1, 2]}
      frameloop={isDragging ? "always" : "demand"}
      gl={{
        toneMapping: ACESFilmicToneMapping,
        toneMappingExposure: 1.08,
        antialias: true,
        alpha: false,
        powerPreference: "high-performance",
        stencil: false,
        depth: true,
      }}
      style={{
        width: "100%",
        height: "100%",
        background: "radial-gradient(ellipse at 50% 30%, #172236 0%, #0c1220 70%, #060911 100%)",
        touchAction: "none",
        cursor: isDragging ? "grabbing" : isEditorMode ? "crosshair" : "default",
      }}
    >
      <Suspense fallback={null}>
        <CameraController target={target} position={position}
          maxDistance={maxDistance}
          request={isEditorMode
            ? `editor:${viewMode}:${curActiveFloorId}`
            : `${viewMode}:${sectionFloorId ?? "all"}:${sectionKey}:${focusTableId ?? "hall"}:${cameraPreset}`}
          onContextLost={onContextLost} />
        <DineFloorScene
          floors={allFloors}
          preJoinedGroups={preJoinedGroups}
          sectionFloorId={sectionFloorId}
          recommendedTableIds={recommendedTableIds}
          blockedTableIds={blockedTableIds}
          activeFloorId={curActiveFloorId}
          onSwitchFloor={onSwitchFloor}
          viewMode={viewMode}
          floor={activeFloor}
          getOccupancy={getOccupancy}
          prefix={prefix}
          hoveredTableId={hoveredTableId}
          selectedTableId={selectedTableId}
          isEditorMode={isEditorMode}
          onTableClick={onTableClick}
          onTableHover={onTableHover}
          onTableDrag={onTableDrag}
          onDecorDrag={onDecorDrag}
          onWallDrag={onWallDrag}
          onWallRotate={onWallRotate}
          onDeleteWall={onDeleteWall}
          onUpdateTable={onUpdateTable}
          onDeleteTable={onDeleteTable}
          isDragging={isDragging}
          setIsDragging={setIsDragging}
        />
        <OrbitControls
          makeDefault
          enabled={!isDragging}
          minPolarAngle={0}
          maxPolarAngle={Math.PI / 2.15}
          enableDamping
          dampingFactor={0.08}
          minDistance={4}
          maxDistance={maxDistance}
        />
      </Suspense>
    </Canvas>
  );
}
