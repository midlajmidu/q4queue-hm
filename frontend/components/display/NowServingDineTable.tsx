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
        for (const raw of [
            cd.pax,
            cd.pax_count,
            cd.no_of_pax,
            cd.number_of_pax,
            cd.group_size,
            cd.party_size,
            cd.guests,
        ]) {
            if (raw === undefined || raw === null) continue;
            const parsed = parseInt(String(raw), 10);
            if (!isNaN(parsed) && parsed >= 1) {
                return parsed;
            }
        }
    }
    if (typeof fallbackPax === "number" && Number.isFinite(fallbackPax) && fallbackPax >= 1) {
        return Math.floor(fallbackPax);
    }
    return null;
}

function getActiveLines(token: any): Array<number | string> {
    const completedSet = new Set(
        Array.isArray(token?.completed_lines)
            ? token.completed_lines.map((id: any) => String(id))
            : []
    );
    const lines: Array<number | string> = [];
    const seen = new Set<string>();
    const addLine = (id: any) => {
        if (id === null || id === undefined) return;
        const key = String(id);
        if (key === "" || completedSet.has(key) || seen.has(key)) return;
        seen.add(key);
        lines.push(id);
    };
    addLine(token?.assigned_line);
    if (Array.isArray(token?.shared_lines)) {
        for (const sl of token.shared_lines) addLine(sl);
    }
    return lines;
}

export function NowServingDineTable({
    prefix,
    theme = "light",
    isActive = true,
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

    const hasMultipleFloors = useMemo(() => {
    if (floors.length > 1) return true;
    const distinctSections = new Set(
      (Array.isArray(tableConfig) ? tableConfig : [])
        .map((t) => resolveFloorFullName(t.section, floors).toLowerCase())
        .filter(Boolean)
    );
    return distinctSections.size > 1;
  }, [floors, tableConfig]);

  const dineTokens = useMemo(() => {
        const active =
            allServingTokens && allServingTokens.length > 0
                ? allServingTokens.filter((t) => t && t.token_number && getActiveLines(t).length > 0)
                : serving !== 0 && assignedLine !== undefined && assignedLine !== null
                ? [
                      {
                          id: "single",
                          token_number: serving,
                          assigned_line: assignedLine,
                          served_at: "",
                          customer_name: customerName,
                          pax_count: servingPax ?? undefined,
                      } as ServingToken,
                  ]
                : [];

        if (active.length > 0) {
            return [...active].sort((a, b) => {
                const timeA = a.served_at ? new Date(a.served_at).getTime() : 0;
                const timeB = b.served_at ? new Date(b.served_at).getTime() : 0;
                const safeA = Number.isFinite(timeA) ? timeA : 0;
                const safeB = Number.isFinite(timeB) ? timeB : 0;
                if (safeB !== safeA) return safeB - safeA;
                return (b.token_number || 0) - (a.token_number || 0);
            });
        }

        if (isActive && recentTokens && recentTokens.length > 0) {
            return recentTokens
                .filter((t: any) => t && t.assigned_line !== null && t.assigned_line !== undefined && t.status === "serving")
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
                .filter((t: any) => getActiveLines(t).length > 0)
                .sort((a: any, b: any) => {
                    const timeA = a.served_at ? new Date(a.served_at).getTime() : 0;
                    const timeB = b.served_at ? new Date(b.served_at).getTime() : 0;
                    const safeA = Number.isFinite(timeA) ? timeA : 0;
                    const safeB = Number.isFinite(timeB) ? timeB : 0;
                    if (safeB !== safeA) return safeB - safeA;
                    return (b.token_number || 0) - (a.token_number || 0);
                });
        }

        return [];
    }, [allServingTokens, serving, assignedLine, customerName, servingPax, recentTokens, isActive]);

    const getTableNo = (token: any): string => {
        const activeLines = getActiveLines(token);
        if (activeLines.length === 0) return "—";
        const formatShort = (tbl?: TableConfig, idFallback?: any) => {
            if (tbl?.name) {
                const trimmed = String(tbl.name).trim();
                const numMatch = trimmed.match(/^table\s+(\d+)$/i);
                return numMatch ? `T${numMatch[1]}` : trimmed;
            }
            return `T${idFallback}`;
        };
        return activeLines
            .map((id) => {
                const tbl = Array.isArray(tableConfig)
                    ? tableConfig.find((t) => String(t.id) === String(id))
                    : undefined;
                return formatShort(tbl, id);
            })
            .join(" + ");
    };

    const getFloorLabel = (line: number | string | null | undefined): string => {
        if (line === null || line === undefined || line === "" || !Array.isArray(tableConfig)) return "—";
        const tbl = tableConfig.find((t) => String(t.id) === String(line));
        const floorFromLayout = floors.find((f) => f.tables?.some((t) => String(t.id) === String(line)));
        const sectionKey = floorFromLayout?.name || floorFromLayout?.id || tbl?.section;
        if (!sectionKey) return "—";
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
            <div
                className={`rounded-2xl border overflow-hidden p-2 ${
                    isDark
                        ? "border-[#1e293b] bg-[#0f172a] shadow-xl"
                        : "border-[#e2e8f0] bg-white shadow-[0_6px_24px_rgba(79,70,229,0.06)]"
                }`}
            >
                <div
                    className={`grid grid-cols-12 rounded-t-xl text-[10px] font-bold uppercase tracking-[0.08em] ${
                        isDark
                            ? "bg-[#1e293b] text-slate-400 border-b border-[#334155]"
                            : "bg-[#eef2ff] text-[#6b7280] border-b border-[#e2e8f0]"
                    }`}
                >
                    <div className="col-span-3 px-2.5 py-2.5 truncate">Table No</div>
                    <div
                        className={`${hasMultipleFloors ? "col-span-4" : "col-span-7"} px-2.5 py-2.5 border-l truncate ${
                            isDark ? "border-[#334155]" : "border-[#e2e8f0]"
                        }`}
                    >
                        Assigned
                    </div>
                    {hasMultipleFloors && (
                        <div
                            className={`col-span-3 px-2 py-2.5 border-l truncate ${
                                isDark ? "border-[#334155]" : "border-[#e2e8f0]"
                            }`}
                        >
                            Floor
                        </div>
                    )}
                    <div
                        className={`col-span-2 px-2 py-2.5 border-l text-center ${
                            isDark ? "border-[#334155]" : "border-[#e2e8f0]"
                        }`}
                    >
                        Pax
                    </div>
                </div>
                {dineTokens.length === 0 ? (
                    <div
                        className={`px-4 py-8 text-center text-xs font-medium ${
                            isDark ? "text-slate-400" : "text-[#6b7280]"
                        }`}
                    >
                        No tables assigned yet
                    </div>
                ) : (
                    <div className={`divide-y ${isDark ? "divide-[#1e293b]" : "divide-[#e2e8f0]"}`}>
                        {dineTokens.map((token: any, idx: number) => {
                            const pax = resolveDisplayPax(token, token.token_number === serving ? servingPax : null);
                            const primaryLine = getActiveLines(token)[0];
                            const floorFromLayout = primaryLine != null
                                ? floors.find((f) => f.tables?.some((t) => String(t.id) === String(primaryLine)))
                                : undefined;
                            const mobileFloorKey =
                                floorFromLayout?.name ||
                                floorFromLayout?.id ||
                                (primaryLine != null
                                    ? tableConfig.find((t) => String(t.id) === String(primaryLine))?.section
                                    : undefined);
                            const floorShort = mobileFloorKey ? getFloorAbbreviation(mobileFloorKey, floors) : "—";
                            return (
                                <div key={token.id || idx} className="grid grid-cols-12 items-stretch text-xs">
                                    <div
                                        className={`col-span-3 px-2.5 py-3 flex items-center font-extrabold tracking-tight tabular-nums truncate border-b-[2px] ${
                                            isDark
                                                ? "bg-[#191D38] text-white border-[#0f172a]"
                                                : "bg-[#eef2ff] text-[#111827] border-white"
                                        }`}
                                    >
                                        <span className="truncate">
                                            {getTableNo(token)}
                                        </span>
                                    </div>
                                    <div
                                        className={`${hasMultipleFloors ? "col-span-4" : "col-span-7"} px-2.5 py-3 flex items-center font-extrabold uppercase truncate border-l ${
                                            isDark ? "border-[#1e293b] text-white" : "border-[#e2e8f0] text-[#111827]"
                                        }`}
                                    >
                                        <span className="truncate">{getAssignedLabel(token)}</span>
                                    </div>
                                    {hasMultipleFloors && (
                                        <div
                                            className={`col-span-3 px-2 py-3 flex items-center font-semibold truncate border-l ${
                                                isDark ? "border-[#1e293b] text-slate-300" : "border-[#e2e8f0] text-[#111827]"
                                            }`}
                                        >
                                            <span className="truncate">{floorShort}</span>
                                        </div>
                                    )}
                                    <div
                                        className={`col-span-2 px-1.5 py-2.5 flex items-center justify-center border-l ${
                                            isDark ? "border-[#1e293b]" : "border-[#e2e8f0]"
                                        }`}
                                    >
                                        <span
                                            className={`inline-flex min-w-[34px] items-center justify-center rounded-full px-2.5 py-1 text-xs font-extrabold tabular-nums ${
                                                isDark
                                                    ? "bg-[#4f46e5]/20 text-[#a5b4fc] border border-[#4f46e5]/30"
                                                    : "bg-[#eef2ff] text-[#4f46e5]"
                                            }`}
                                        >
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

    // ─────────────────────────────────────────────────────────────────────────
    // DESKTOP TV DISPLAY (Modern Q4Queue Lavender & White Dashboard Board)
    // ─────────────────────────────────────────────────────────────────────────
    return (
        <div
            className={`flex-1 flex flex-col min-h-0 overflow-hidden rounded-[20px] border p-2.5 lg:p-3.5 transition-colors duration-300 ${
                isDark
                    ? "border-[#1e293b] bg-[#0f172a] shadow-2xl"
                    : "border-[#e2e8f0] bg-white shadow-[0_8px_32px_rgba(79,70,229,0.06)]"
            }`}
        >
            {/* Column Header Bar */}
            <div
                className={`grid grid-cols-12 shrink-0 rounded-t-[14px] overflow-hidden border-b text-xs lg:text-sm xl:text-[15px] font-bold uppercase tracking-[0.08em] select-none ${
                    isDark
                        ? "bg-[#1e293b] text-slate-400 border-[#334155]"
                        : "bg-[#eef2ff] text-[#6b7280] border-[#e2e8f0]"
                }`}
            >
                <div className="col-span-2 px-5 lg:px-7 py-3.5 lg:py-4 flex items-center">
                    Table No
                </div>
                <div
                    className={`${hasMultipleFloors ? "col-span-5" : "col-span-8"} px-6 lg:px-8 py-3.5 lg:py-4 flex items-center border-l ${
                        isDark ? "border-[#334155]" : "border-[#e2e8f0]"
                    }`}
                >
                    Table Assigned
                </div>
                {hasMultipleFloors && (
                    <div
                        className={`col-span-3 px-6 lg:px-7 py-3.5 lg:py-4 flex items-center border-l ${
                            isDark ? "border-[#334155]" : "border-[#e2e8f0]"
                        }`}
                    >
                        Floor Name
                    </div>
                )}
                <div
                    className={`col-span-2 px-4 lg:px-6 py-3.5 lg:py-4 flex items-center justify-center border-l ${
                        isDark ? "border-[#334155]" : "border-[#e2e8f0]"
                    }`}
                >
                    Pax
                </div>
            </div>

            {/* Data Rows */}
            {dineTokens.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center p-10 text-center">
                    <div
                        className={`w-16 h-16 rounded-2xl flex items-center justify-center mb-4 ${
                            isDark
                                ? "bg-[#4f46e5]/15 text-[#a5b4fc] border border-[#4f46e5]/30"
                                : "bg-[#eef2ff] text-[#4f46e5]"
                        }`}
                    >
                        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2" />
                            <path d="M7 2v20" />
                            <path d="M21 15V2v0a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7" />
                        </svg>
                    </div>
                    <p
                        className={`font-[family-name:var(--font-display)] text-2xl lg:text-3xl font-bold ${
                            isDark ? "text-white" : "text-[#111827]"
                        }`}
                    >
                        Waiting for Table Assignments
                    </p>
                    <p
                        className={`text-sm lg:text-base mt-2 ${
                            isDark ? "text-slate-400" : "text-[#6b7280]"
                        }`}
                    >
                        Assigned tables will appear automatically on this screen.
                    </p>
                </div>
            ) : (
                <div className="flex-1 min-h-0 overflow-y-auto hide-scrollbar flex flex-col">
                    {dineTokens.map((token: any, index: number) => {
                        const activeLines = getActiveLines(token);
                        const tableNo = getTableNo(token);
                        const assignedText = getAssignedLabel(token);
                        const floorText = getFloorLabel(activeLines[0]);
                        const pax = resolveDisplayPax(token, token.token_number === serving ? servingPax : null);
                        const isLast = index === dineTokens.length - 1;

                        return (
                            <div
                                key={token.id || `${token.token_number}-${index}`}
                                className={`grid grid-cols-12 items-stretch min-h-[76px] lg:min-h-[92px] flex-1 max-h-[126px] ${
                                    !isLast
                                        ? isDark
                                            ? "border-b border-[#1e293b]"
                                            : "border-b border-[#e2e8f0]"
                                        : ""
                                }`}
                            >
                                {/* 1. Table No */}
                                <div
                                    className={`col-span-2 px-5 lg:px-7 py-4 flex items-center transition-colors ${
                                        isLast ? "rounded-bl-[14px]" : isDark ? "border-b-[3px] border-[#0f172a]" : "border-b-[3px] border-white"
                                    } ${
                                        isDark
                                            ? "bg-[#191D38] text-white"
                                            : "bg-[#eef2ff] text-[#111827]"
                                    }`}
                                >
                                    <span className={`font-[family-name:var(--font-display)] font-extrabold tracking-tight tabular-nums truncate ${
                                        activeLines.length > 1
                                            ? "text-lg lg:text-2xl xl:text-3xl"
                                            : "text-2xl lg:text-4xl xl:text-[2.5rem]"
                                    }`}>
                                        {tableNo}
                                    </span>
                                </div>

                                {/* 2. Table Assigned */}
                                <div
                                    className={`${hasMultipleFloors ? "col-span-5" : "col-span-8"} px-6 lg:px-8 py-4 flex items-center border-l ${
                                        isDark
                                            ? "bg-[#0f172a] border-[#1e293b] text-white"
                                            : "bg-white border-[#e2e8f0] text-[#111827]"
                                    }`}
                                >
                                    <span className="font-[family-name:var(--font-display)] text-2xl lg:text-4xl xl:text-[2.5rem] font-extrabold tracking-tight truncate uppercase">
                                        {assignedText}
                                    </span>
                                </div>

                                {/* 3. Floor Name */}
                                {hasMultipleFloors && (
                                    <div
                                        className={`col-span-3 px-6 lg:px-7 py-4 flex items-center border-l ${
                                            isDark
                                                ? "bg-[#0f172a] border-[#1e293b] text-slate-200"
                                                : "bg-white border-[#e2e8f0] text-[#111827]"
                                        }`}
                                    >
                                        <span className="text-lg lg:text-2xl xl:text-[1.6rem] font-bold tracking-tight truncate">
                                            {floorText}
                                        </span>
                                    </div>
                                )}

                                {/* 4. Pax */}
                                <div
                                    className={`col-span-2 px-4 lg:px-6 py-4 flex items-center justify-center border-l ${
                                        isLast ? "rounded-br-[14px]" : ""
                                    } ${
                                        isDark
                                            ? "bg-[#0f172a] border-[#1e293b]"
                                            : "bg-white border-[#e2e8f0]"
                                    }`}
                                >
                                    <span
                                        className={`inline-flex min-w-[92px] lg:min-w-[140px] xl:min-w-[164px] items-center justify-center rounded-full px-6 lg:px-8 py-2 lg:py-2.5 ${
                                            isDark
                                                ? "bg-[#4f46e5]/20 border border-[#4f46e5]/30"
                                                : "bg-[#eef2ff]"
                                        }`}
                                    >
                                        <span
                                            className={`font-[family-name:var(--font-display)] text-2xl lg:text-4xl xl:text-[2.5rem] font-extrabold tabular-nums leading-none ${
                                                isDark ? "text-[#a5b4fc]" : "text-[#4f46e5]"
                                            }`}
                                        >
                                            {pax ?? "—"}
                                        </span>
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
