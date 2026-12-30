"use client";

import React, { useState, useMemo, useEffect } from "react";
import { EnhancedTableConfig, resolveTableStatus } from "@/types/dine";
import { ServingToken } from "@/types/api";
import ModalPortal from "@/components/ui/ModalPortal";
import { FloorRef, getFloorAbbreviation, resolveFloorFullName } from "./floorLabels";
import {
  Layers,
  Plus,
  X,
} from "lucide-react";

export interface ServerRotationBarProps {
  tables: EnhancedTableConfig[];
  tableTokensMap?: Map<number, ServingToken[]>;
  availableSections: string[];
  sectionLabels?: Record<string, string>;
  floors?: FloorRef[];
  selectedSection: string;
  onSelectSection: (section: string) => void;
  onAddSection?: (name: string) => void;
  onDeleteSection?: (name: string) => void;
  servers?: any[];
  onUpdateServers?: (servers: any[]) => void;
  isReadOnly?: boolean;
}

export default function ServerRotationBar({
  tables,
  tableTokensMap,
  availableSections = [],
  sectionLabels,
  floors = [],
  selectedSection = "all",
  onSelectSection,
  onAddSection,
  onDeleteSection,
  isReadOnly = false,
}: ServerRotationBarProps) {
  const [showAddSectionModal, setShowAddSectionModal] = useState(false);
  const [newSectionName, setNewSectionName] = useState("");

  useEffect(() => {
    if (!showAddSectionModal) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowAddSectionModal(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [showAddSectionModal]);

  const normalizeSectionKey = (s?: string | null) =>
    (s && s.trim() ? s.trim() : "Main Dining").toLowerCase();

  // Case-insensitive lookup map for sectionLabels
  const sectionLabelsLower = useMemo(() => {
    const map = new Map<string, string>();
    if (sectionLabels) {
      for (const [k, v] of Object.entries(sectionLabels)) {
        map.set(normalizeSectionKey(k), v);
      }
    }
    return map;
  }, [sectionLabels]);

  // 1. Calculate section counts (normalized case-insensitive keys)
  const sectionStats = useMemo(() => {
    const stats: Record<string, { total: number; available: number; occupied: number }> = {
      all: { total: tables.length, available: 0, occupied: 0 },
    };

    for (const sec of availableSections) {
      const key = normalizeSectionKey(sec);
      if (!stats[key]) stats[key] = { total: 0, available: 0, occupied: 0 };
    }

    for (const t of tables) {
      const tokens = tableTokensMap?.get(t.id) || [];
      const isVacant =
        tableTokensMap === undefined
          ? (t.status ?? "available") === "available"
          : (tokens.length === 0 && (t.seatedPax ?? 0) > 0)
            ? false
            : resolveTableStatus(t, tokens) === "available";

      if (isVacant) stats.all.available++;
      else stats.all.occupied++;

      const secKey = normalizeSectionKey(t.section);
      if (!stats[secKey]) {
        stats[secKey] = { total: 0, available: 0, occupied: 0 };
      }
      stats[secKey].total++;
      if (isVacant) stats[secKey].available++;
      else stats[secKey].occupied++;
    }

    return stats;
  }, [tables, availableSections, tableTokensMap]);

  const handleCreateSection = (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnly || !newSectionName.trim()) return;
    onAddSection?.(newSectionName.trim());
    setNewSectionName("");
    setShowAddSectionModal(false);
  };

  return (
    <div className="flex flex-col gap-2">
      {/* ========================================================================= */}
      {/* 1. SECTION TABS                                                           */}
      {/* ========================================================================= */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 overflow-x-auto py-0.5 scrollbar-none">
          {/* All Sections */}
          <button
            type="button"
            onClick={() => onSelectSection("all")}
            aria-pressed={selectedSection === "all"}
            className={`h-7.5 px-2.5 rounded-lg text-[11.5px] font-semibold transition-all cursor-pointer shrink-0 flex items-center gap-1.5 border select-none ${
              selectedSection === "all"
                ? "bg-slate-100 text-slate-900 border-slate-300 dark:bg-slate-800 dark:text-white dark:border-slate-600"
                : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-slate-200/80 dark:border-slate-800 hover:text-slate-900 dark:hover:text-white hover:border-slate-300 dark:hover:border-slate-700"
            }`}
          >
            <span>All Sections</span>
            <span
              className={`text-[10px] font-black px-1.5 py-0.2 rounded-full ${
                selectedSection === "all"
                  ? "bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400"
              }`}
            >
              {sectionStats.all?.total || tables.length}
            </span>
          </button>

          {/* Individual Section Buttons */}
          {availableSections.map((sec) => {
            const secKey = normalizeSectionKey(sec);
            const isSelected = normalizeSectionKey(selectedSection) === secKey && selectedSection !== "all";
            const count = sectionStats[secKey]?.total ?? 0;
            const avail = sectionStats[secKey]?.available ?? 0;
            const resolvedLabel = sectionLabels?.[sec] ?? sectionLabelsLower.get(secKey);
            const fullName = resolveFloorFullName(resolvedLabel || sec, floors);
            const shortLabel = getFloorAbbreviation(resolvedLabel || sec, floors);

            return (
              <div key={sec} className="relative group/zone shrink-0">
                <button
                  type="button"
                  title={fullName}
                  onClick={() => onSelectSection(sec)}
                  aria-pressed={isSelected}
                  className={`h-7.5 px-2.5 rounded-lg text-[11.5px] font-semibold transition-all cursor-pointer shrink-0 flex items-center gap-1.5 border select-none ${
                    isSelected
                      ? "bg-slate-100 text-slate-900 border-slate-300 dark:bg-slate-800 dark:text-white dark:border-slate-600"
                      : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-slate-200/80 dark:border-slate-800 hover:text-slate-900 dark:hover:text-white hover:border-slate-300 dark:hover:border-slate-700"
                  }`}
                >
                  <span>{shortLabel}</span>
                  <span
                    className={`text-[10px] font-black px-1.5 py-0.2 rounded-full ${
                      isSelected
                        ? "bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200"
                        : "bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400"
                    }`}
                  >
                    {count}
                  </span>
                  {avail > 0 && (
                    <span
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        isSelected ? "bg-emerald-600" : "bg-emerald-500"
                      }`}
                      title={`${avail} available`}
                    />
                  )}
                </button>
                {onDeleteSection && !isReadOnly && availableSections.length > 1 && secKey !== "main dining" && count === 0 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (window.confirm(`Remove empty zone "${fullName}"?`)) {
                        onDeleteSection(sec);
                      }
                    }}
                    title={`Remove empty zone "${fullName}"`}
                    className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-slate-200 dark:bg-slate-700 hover:bg-rose-500 hover:text-white text-slate-600 dark:text-slate-300 text-[11px] font-black flex items-center justify-center opacity-75 sm:opacity-0 sm:group-hover/zone:opacity-100 transition-opacity shadow-xs cursor-pointer z-10"
                  >
                    ×
                  </button>
                )}
              </div>
            );
          })}

          {/* + Add Section Button */}
          {onAddSection && !isReadOnly && (
            <button
              type="button"
              onClick={() => setShowAddSectionModal(true)}
              className="h-8 px-2.5 rounded-xl text-xs font-semibold text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white bg-white hover:bg-slate-50 dark:bg-slate-900 dark:hover:bg-slate-800/80 border border-slate-200/90 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 transition-all cursor-pointer flex items-center gap-1.5 shrink-0 shadow-2xs select-none"
            >
              <Plus size={13} strokeWidth={2.2} />
              <span>Add Zone</span>
            </button>
          )}
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 2. ADD SECTION MODAL POPUP (Global ModalPortal with Full Viewport Blur)    */}
      {/* ========================================================================= */}
      {showAddSectionModal && (
        <ModalPortal>
          <div
            className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-slate-950/70 dark:bg-black/80 backdrop-blur-md transition-all animate-in fade-in duration-200"
            onClick={() => setShowAddSectionModal(false)}
          >
            <div
              className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 shadow-[0_25px_50px_-12px_rgba(0,0,0,0.35)] p-6 animate-in zoom-in-95 duration-200"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between mb-4">
                <h4 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider">
                  Add Dining Zone / Section
                </h4>
                <button
                  type="button"
                  onClick={() => setShowAddSectionModal(false)}
                  className="w-8 h-8 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>
              <form onSubmit={handleCreateSection} className="space-y-4">
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                    Section Name
                  </label>
                  <input
                    type="text"
                    value={newSectionName}
                    onChange={(e) => setNewSectionName(e.target.value)}
                    placeholder="e.g. Patio, Rooftop, Bar Area"
                    autoFocus
                    className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all shadow-2xs"
                  />
                </div>
                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowAddSectionModal(false)}
                    className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isReadOnly || !newSectionName.trim()}
                    className="px-5 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white shadow-xs transition-all cursor-pointer"
                  >
                    Add Zone
                  </button>
                </div>
              </form>
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
}
