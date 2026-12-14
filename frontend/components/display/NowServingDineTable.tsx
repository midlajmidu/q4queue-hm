"use client";

import React, { useMemo } from "react";
import { ServingToken, TableConfig } from "@/types/api";
import type { DisplayTheme } from "./displayTheme";
import type { RestaurantLayout } from "@/components/dine/hooks/useFloorLayout";
import { getFloorAbbreviation, resolveFloorFullName } from "@/components/dine/floorLabels";

interface NowServingDineTableProps {
    prefix: string;
    queueName?: string;
    isActive?: boolean;
    theme?: DisplayTheme;
    tableConfig?: TableConfig[];
    floorLayout?: RestaurantLayout | null;
    allServingTokens?: ServingToken[];
    serving?: number;
    assignedLine?: number | null;
    customerName?: string;
    servingPax?: number | null;
    recentTokens?: any[];
    isMobile?: boolean;
}

function resolveDisplayPax(token: any, fallbackPax?: number | null): number | null {
    const direct = Number(token?.pax_count);
    if (Number.isFinite(direct) && direct >= 1) {
        return Math.floor(direct);
    }
    const cd = token?.custom_data;
    if (cd && typeof cd === "object") {
        const raw =
            cd.pax ??
            cd.pax_count ??
            cd.no_of_pax ??
            cd.number_of_pax ??
            cd.group_size ??
            cd.party_size ??
            cd.guests;
        const parsed = Number(raw);
        if (Number.isFinite(parsed) && parsed >= 1) {
            return Math.floor(parsed);
        }
    }
    if (typeof fallbackPax === "number" && Number.isFinite(fallbackPax) && fallbackPax >= 1) {
        return Math.floor(fallbackPax);
    }
    return null;
}

export function NowServingDineTable({
    prefix,
    theme = "light",
    tableConfig = [],
    floorLayout,
    allServingTokens = [],
    serving = 0,
    assignedLine,
    customerName,
    servingPax,
    recentTokens = [],
    isMobile = false,
}: NowServingDineTableProps) {
    const isDark = theme === "dark";
    const floors = floorLayout?.floors ?? [];

    const dineTokens = useMemo(() => {
        const active =
            allServingTokens && allServingTokens.length > 0
                ? allServingTokens.filter((t) => t && t.token_number)
                : serving !== 0 && assignedLine !== undefined && assignedLine !== null
                ? [
                      {
                          id: "single",
                          token_number: serving,
                          assigned_line: assignedLine,
                          served_at: new Date().toISOString(),
                          customer_name: customerName,
                          pax_count: servingPax ?? undefined,
                      } as ServingToken,
                  ]
                : [];

        if (active.length > 0) {
            return [...active].sort((a, b) => {
                const timeA = a.served_at ? new Date(a.served_at).getTime() : 0;
                const timeB = b.served_at ? new Date(b.served_at).getTime() : 0;
                if (timeB !== timeA) return timeB - timeA;
                return (b.token_number || 0) - (a.token_number || 0);
            });
        }

        if (recentTokens && recentTokens.length > 0) {
            return recentTokens
                .filter((t: any) => t.assigned_line && (t.status === "serving" || t.status === "done"))
                .map((t: any) => ({
                    id: `recent-${t.token_number}`,
                    token_number: t.token_number,
                    assigned_line: t.assigned_line,
                    shared_lines: t.shared_lines,
                    completed_lines: t.completed_lines,
                    served_at: t.served_at || t.completed_at || t.created_at,
                    customer_name: t.customer_name,
                    pax_count: t.pax_count,
                    custom_data: t.custom_data,
                }))
                .sort((a: any, b: any) => {
                    const timeA = a.served_at ? new Date(a.served_at).getTime() : 0;
                    const timeB = b.served_at ? new Date(b.served_at).getTime() : 0;
                    if (timeB !== timeA) return timeB - timeA;
                    return (b.token_number || 0) - (a.token_number || 0);
                });
        }

        return [];
    }, [allServingTokens, serving, assignedLine, customerName, servingPax, recentTokens]);

    // Detect if venue has multiple distinct floors configured in table_config or floor_layout
    const hasMultipleFloors = useMemo(() => {
        const distinct = new Set<string>();
        if (floors.length > 1) {
            return true;
        }
        if (Array.isArray(tableConfig) && tableConfig.length > 0) {
            for (const tbl of tableConfig) {
                if (tbl.section && tbl.section.trim()) {
                    distinct.add(resolveFloorFullName(tbl.section, floors).toLowerCase());
                }
            }
        }
        return distinct.size > 1;
    }, [tableConfig, floors]);

    const getTableNo = (
        line: number | string | null | undefined,
        sharedLines?: number[],
        completedLines?: number[]
    ): string => {
        if (!line) return "—";
        const formatShort = (tbl?: TableConfig, idFallback?: any) => {
            if (tbl?.name) {
                const trimmed = String(tbl.name).trim();
                const numMatch = trimmed.match(/^table\s+(\d+)$/i);
                return numMatch ? `T${numMatch[1]}` : trimmed;
            }
            return `T${idFallback}`;
        };
        const mainTable = Array.isArray(tableConfig) ? tableConfig.find((t) => String(t.id) === String(line)) : undefined;
        const mainLabel = formatShort(mainTable, line);
        const completedSet = new Set(completedLines || []);
        const activeExtras = (sharedLines || []).filter(
            (id) => String(id) !== String(line) && !completedSet.has(id)
        );
        if (activeExtras.length > 0) {
            const extra = activeExtras
                .map((id) => {
                    const extraTbl = Array.isArray(tableConfig) ? tableConfig.find((t) => String(t.id) === String(id)) : undefined;
                    return formatShort(extraTbl, id);
                })
                .join(" + ");
            return `${mainLabel} + ${extra}`;
        }
        return mainLabel;
    };

    const getFloorLabel = (line: number | string | null | undefined): string => {
        if (!line || !Array.isArray(tableConfig)) return "—";
        const tbl = tableConfig.find((t) => String(t.id) === String(line));
        const floorFromLayout = floors.find((f) => f.tables?.some((t) => String(t.id) === String(line)));
        const sectionKey = tbl?.section || floorFromLayout?.id;
        if (!sectionKey) return "Ground Floor";
        return `${resolveFloorFullName(sectionKey, floors)} (${getFloorAbbreviation(sectionKey, floors)})`;
    };

    const getAssignedLabel = (token: any): string => {
        const tokenCode = `${prefix}${token.token_number}`;
        const guest = token.customer_name && token.customer_name.trim() ? token.customer_name.trim() : "";
        return guest && guest.toLowerCase() !== "guest" && guest.toLowerCase() !== "walk-in guest"
            ? `#${tokenCode} · ${guest}`
            : `#${tokenCode}`;
    };

    // ─────────────────────────────────────────────────────────────────────────
    // MOBILE SIMPLE VIEW
    // ─────────────────────────────────────────────────────────────────────────
    if (isMobile) {
        return (
            <div className={`rounded-xl border overflow-hidden ${isDark ? "border-slate-700 bg-slate-900" : "border-slate-300 bg-white shadow-sm"}`}>
                <div className="grid grid-cols-12 bg-[#0a4b68] text-white text-[10px] font-extrabold uppercase tracking-wider px-3 py-2.5">
                    <div className="col-span-3">Table No</div>
                    <div className={hasMultipleFloors ? "col-span-5" : "col-span-7"}>Table Assigned</div>
                    {hasMultipleFloors && <div className="col-span-2 text-center">Floor</div>}
                    <div className="col-span-2 text-right">Pax</div>
                </div>
                {dineTokens.length === 0 ? (
                    <div className="px-4 py-8 text-center text-xs text-slate-500">
                        No tables assigned yet
                    </div>
                ) : (
                    <div className="divide-y divide-slate-200 dark:divide-slate-800">
                        {dineTokens.map((token: any, idx: number) => {
                            const pax = resolveDisplayPax(token);
                            const mobileFloorKey = tableConfig.find((t) => String(t.id) === String(token.assigned_line))?.section
                                || floors.find((f) => f.tables?.some((t) => String(t.id) === String(token.assigned_line)))?.id;
                            return (
                                <div key={token.id || idx} className="grid grid-cols-12 items-center text-xs">
                                    <div className="col-span-3 bg-[#0277bd] text-white font-black px-3 py-3 truncate">
                                        {getTableNo(token.assigned_line, token.shared_lines, token.completed_lines)}
                                    </div>
                                    <div className={`${hasMultipleFloors ? "col-span-5" : "col-span-7"} px-3 py-3 font-bold truncate ${isDark ? "text-white" : "text-slate-900"}`}>
                                        {getAssignedLabel(token)}
                                    </div>
                                    {hasMultipleFloors && (
                                        <div className="col-span-2 px-1 py-3 text-center text-[11px] font-bold text-slate-600 dark:text-slate-300 truncate">
                                            {getFloorAbbreviation(mobileFloorKey, floors)}
                                        </div>
                                    )}
                                    <div className="col-span-2 bg-[#0277bd] text-[#fde047] font-black px-3 py-3 text-right tabular-nums">
                                        {pax ?? "—"}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>
        );
    }

    // ─────────────────────────────────────────────────────────────────────────
    // DESKTOP TV DISPLAY (Clean Reference-Inspired Tabular Board)
    // ─────────────────────────────────────────────────────────────────────────
    return (
        <div
            className={`flex-1 flex flex-col overflow-hidden rounded-2xl border-2 ${
                isDark ? "border-slate-700 bg-slate-950" : "border-[#0a4b68] bg-white"
            } shadow-xl`}
        >
            {/* Column Header Bar */}
            <div className="grid grid-cols-12 shrink-0 bg-[#0a4b68] text-white text-sm lg:text-base font-black uppercase tracking-wider border-b-2 border-[#083c54] select-none">
                <div className="col-span-2 px-5 py-3.5 bg-[#026aa7] border-r border-white/15">
                    Table No
                </div>
                <div className={`${hasMultipleFloors ? "col-span-5" : "col-span-8"} px-6 py-3.5 border-r border-white/15`}>
                    Table Assigned
                </div>
                {hasMultipleFloors && (
                    <div className="col-span-3 px-5 py-3.5 bg-[#026aa7] border-r border-white/15">
                        Floor Name
                    </div>
                )}
                <div className="col-span-2 px-5 py-3.5 bg-[#026aa7] text-center">
                    Pax
                </div>
            </div>

            {/* Data Rows */}
            {dineTokens.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center p-10 text-center">
                    <p className={`text-2xl lg:text-3xl font-bold ${isDark ? "text-slate-300" : "text-slate-700"}`}>
                        Waiting for Table Assignments
                    </p>
                    <p className="text-sm lg:text-base text-slate-400 mt-2">
                        Assigned tables will appear automatically on this screen.
                    </p>
                </div>
            ) : (
                <div className="flex-1 overflow-y-auto hide-scrollbar divide-y-2 divide-slate-200 dark:divide-slate-800">
                    {dineTokens.map((token: any, index: number) => {
                        const tableNo = getTableNo(token.assigned_line, token.shared_lines, token.completed_lines);
                        const assignedText = getAssignedLabel(token);
                        const floorText = getFloorLabel(token.assigned_line);
                        const pax = resolveDisplayPax(token);
                        const isEven = index % 2 === 0;

                        return (
                            <div
                                key={token.id || `${token.token_number}-${index}`}
                                className="grid grid-cols-12 items-stretch min-h-[76px] lg:min-h-[88px]"
                            >
                                {/* 1. Table No */}
                                <div className="col-span-2 px-5 py-4 bg-[#0277bd] text-white flex items-center border-r border-white/15">
                                    <span className="text-2xl lg:text-4xl font-black tracking-tight tabular-nums truncate">
                                        {tableNo}
                                    </span>
                                </div>

                                {/* 2. Table Assigned */}
                                <div
                                    className={`${hasMultipleFloors ? "col-span-5" : "col-span-8"} px-6 py-4 flex items-center border-r ${
                                        isDark
                                            ? `${isEven ? "bg-slate-900" : "bg-slate-900/70"} border-slate-800 text-white`
                                            : `${isEven ? "bg-white" : "bg-slate-50"} border-slate-200 text-slate-900`
                                    }`}
                                >
                                    <span className="text-2xl lg:text-4xl font-black tracking-tight truncate uppercase">
                                        {assignedText}
                                    </span>
                                </div>

                                {/* 3. Floor Name (only when multiple floors exist) */}
                                {hasMultipleFloors && (
                                    <div className="col-span-3 px-5 py-4 bg-[#0277bd] text-white flex items-center border-r border-white/15">
                                        <span className="text-xl lg:text-2xl font-extrabold truncate">
                                            {floorText}
                                        </span>
                                    </div>
                                )}

                                {/* 4. Pax */}
                                <div className="col-span-2 px-5 py-4 bg-[#0277bd] text-[#fde047] flex items-center justify-center">
                                    <span className="text-3xl lg:text-5xl font-black tabular-nums">
                                        {pax ?? "—"}
                                    </span>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
