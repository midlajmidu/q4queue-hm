import type { FloorTable } from "./hooks/useFloorLayout";

export function getTableDimensions(
  capacity: number,
  shape: FloorTable["shape"],
  customWidth?: number,
  customDepth?: number
): { tableW: number; tableD: number; isRound: boolean } {
  const effectiveShape = shape === "banquet" ? "square" : shape;
  const isRound = effectiveShape === "round";
  const isSymmetric = isRound || effectiveShape === "square";
  const hasW = typeof customWidth === "number" && Number.isFinite(customWidth) && customWidth > 0;
  const hasD = typeof customDepth === "number" && Number.isFinite(customDepth) && customDepth > 0;

  if (hasW && hasD) {
    return {
      tableW: customWidth,
      tableD: isRound ? customWidth : customDepth,
      isRound,
    };
  } else if (hasW) {
    return {
      tableW: customWidth,
      tableD: isSymmetric ? customWidth : Math.max(1.0, customWidth * 0.72),
      isRound,
    };
  } else if (hasD) {
    return {
      tableW: isSymmetric ? customDepth : Math.max(1.4, customDepth * 1.4),
      tableD: customDepth,
      isRound,
    };
  }

  if (isRound) {
    if (capacity <= 2) return { tableW: 1.35, tableD: 1.35, isRound: true };
    if (capacity <= 4) return { tableW: 1.85, tableD: 1.85, isRound: true };
    if (capacity <= 6) return { tableW: 2.35, tableD: 2.35, isRound: true };
    if (capacity <= 8) return { tableW: 2.85, tableD: 2.85, isRound: true };
    const diameter = Math.max(2.85, 1.4 + Math.sqrt(capacity) * 0.55);
    return { tableW: diameter, tableD: diameter, isRound: true };
  }

  // Standard (Square) / Booth (legacy "banquet" normalized to "square")
  if (effectiveShape === "square") {
    const perSide = Math.max(1, Math.floor(Math.max(2, capacity) / 2));
    const side = Math.max(1.5, 0.65 + Math.ceil(capacity / 4) * 0.85, (perSide + 1) * 0.56);
    return { tableW: side, tableD: side, isRound: false };
  }
  if (effectiveShape === "booth") {
    return { tableW: Math.max(1.5, Math.ceil(capacity / 2) * 0.72), tableD: 1.2, isRound: false };
  }

  const perSide = Math.max(1, Math.floor(Math.max(2, capacity) / 2));
  const side = Math.max(1.5, (perSide + 1) * 0.56);
  return { tableW: side, tableD: side, isRound: false };
}

