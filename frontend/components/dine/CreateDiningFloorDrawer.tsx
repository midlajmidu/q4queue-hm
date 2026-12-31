"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
    AlertCircle,
    Check,
    ChevronDown,
    Hash,
    Layers,
    Loader2,
    Minus,
    Pencil,
    Plus,
    Sparkles,
    Trash2,
    Utensils,
    Wand2,
    X,
} from "lucide-react";
import type { QueueResponse, TableConfig } from "@/types/api";
import { EntitlementLimitNotice } from "@/components/EntitlementLimitNotice";
import { generateFloorId, getFloorAbbreviation } from "./floorLabels";

export interface DiningZoneSetup {
    id: string;
    name: string;
}

export interface CreateDiningFloorSubmitPayload {
    name: string;
    prefix: string;
    startingSequence: number;
    zones: DiningZoneSetup[];
    tables: TableConfig[];
    appointmentEnabled: boolean;
}

export interface CreateDiningFloorDrawerProps {
    isOpen: boolean;
    existingQueues: QueueResponse[];
    hasAppointmentFeature: boolean;
    isSubmitting: boolean;
    error: string | null;
    onClose: () => void;
    onContactSales: () => void;
    onSubmit: (payload: CreateDiningFloorSubmitPayload) => Promise<void> | void;
}

type TableShapeOption = "round" | "square" | "booth";

interface DraftTable {
    uid: number;
    name: string;
    isCustomName: boolean;
    capacity: number;
    shape: TableShapeOption;
    section: string;
}

interface TableArchetype {
    key: string;
    label: string;
    sublabel: string;
    capacity: number;
    shape: TableShapeOption;
}

const TABLE_ARCHETYPES: TableArchetype[] = [
    { key: "round-2", label: "2-Top Round", sublabel: "2 seats · Couples", capacity: 2, shape: "round" },
    { key: "square-4", label: "4-Top Standard", sublabel: "4 seats · Everyday", capacity: 4, shape: "square" },
    { key: "booth-6", label: "6-Top Booth", sublabel: "6 seats · Groups", capacity: 6, shape: "booth" },
    { key: "square-8", label: "8-Top Large", sublabel: "8 seats · Family", capacity: 8, shape: "square" },
];

const VENUE_NAME_SUGGESTIONS = [
    "Main Dining",
    "All-Day Dining",
    "Rooftop Terrace",
    "Garden Patio",
    "VIP Lounge",
    "Lobby Bistro",
];

const ZONE_NAME_SUGGESTIONS = [
    "Outdoor Patio",
    "First Floor",
    "Rooftop",
    "VIP Section",
    "Bar Lounge",
    "Garden",
];

interface VenuePreset {
    id: string;
    label: string;
    zones: Array<{
        id: string;
        name: string;
        recipes: Array<{ count: number; capacity: number; shape: TableShapeOption }>;
    }>;
}

const VENUE_PRESETS: VenuePreset[] = [
    {
        id: "bistro",
        label: "Casual Bistro",
        zones: [
            {
                id: "ground",
                name: "Ground Floor",
                recipes: [
                    { count: 3, capacity: 2, shape: "round" },
                    { count: 5, capacity: 4, shape: "square" },
                    { count: 2, capacity: 6, shape: "booth" },
                ],
            },
        ],
    },
    {
        id: "family",
        label: "Family Dining",
        zones: [
            {
                id: "ground",
                name: "Main Hall",
                recipes: [
                    { count: 2, capacity: 2, shape: "round" },
                    { count: 7, capacity: 4, shape: "square" },
                    { count: 4, capacity: 6, shape: "booth" },
                    { count: 1, capacity: 8, shape: "square" },
                ],
            },
        ],
    },
    {
        id: "multizone",
        label: "Indoor + Patio",
        zones: [
            {
                id: "main-hall",
                name: "Main Hall",
                recipes: [
                    { count: 2, capacity: 2, shape: "round" },
                    { count: 6, capacity: 4, shape: "square" },
                    { count: 2, capacity: 6, shape: "booth" },
                ],
            },
            {
                id: "outdoor-patio",
                name: "Outdoor Patio",
                recipes: [
                    { count: 3, capacity: 2, shape: "round" },
                    { count: 3, capacity: 4, shape: "square" },
                ],
            },
        ],
    },
];

type DraftChange =
    | { type: "preset"; preset: VenuePreset }
    | { type: "zone"; zoneId: string; destinationId: string }
    | { type: "table"; tableUid: number; name: string };

const draftNoticeClass = "space-y-2 rounded-lg border border-indigo-200 bg-indigo-50/60 p-3 text-xs text-slate-700 dark:border-indigo-400/25 dark:bg-indigo-400/10 dark:text-slate-200";
const draftButtonClass = "inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-indigo-500 disabled:cursor-default disabled:opacity-45 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800";

function presetSummary(preset: VenuePreset) {
    const recipes = preset.zones.flatMap(zone => zone.recipes);
    const tableCount = recipes.reduce((total, recipe) => total + recipe.count, 0);
    const seatCount = recipes.reduce((total, recipe) => total + recipe.count * recipe.capacity, 0);
    return `${preset.zones.length} ${preset.zones.length === 1 ? "zone" : "zones"} · ${tableCount} tables · ${seatCount} seats`;
}

const MAX_TABLES = 50;
const MAX_ZONES = 5;

function getAvailablePrefix(preferred: string, existingQueues: QueueResponse[]): string {
    const cleanPreferred = preferred.trim().toUpperCase() || "T";
    const used = new Set(
        existingQueues
            .map((q) => (q.prefix || "").trim().toUpperCase())
            .filter(Boolean)
    );
    if (!used.has(cleanPreferred)) return cleanPreferred;

    for (let code = 65; code <= 90; code++) {
        const candidate = String.fromCharCode(code);
        if (!used.has(candidate)) return candidate;
    }
    for (let c1 = 65; c1 <= 90; c1++) {
        for (let c2 = 65; c2 <= 90; c2++) {
            const candidate = String.fromCharCode(c1) + String.fromCharCode(c2);
            if (!used.has(candidate)) return candidate;
        }
    }
    return cleanPreferred;
}

/** Re-numbers non-custom table names sequentially across zones in display order. */
function renumberDraftTables(
    tables: DraftTable[],
    zones: DiningZoneSetup[],
    useZonePrefix = false
): DraftTable[] {
    const ordered: DraftTable[] = [];
    const zoneOrder = new Map(zones.map((z, idx) => [z.id, idx]));
    const sorted = [...tables].sort((a, b) => {
        const za = zoneOrder.get(a.section) ?? 99;
        const zb = zoneOrder.get(b.section) ?? 99;
        return za - zb;
    });

    const perZoneCounter = new Map<string, number>();
    let globalCounter = 0;

    for (const t of sorted) {
        globalCounter += 1;
        const zCount = (perZoneCounter.get(t.section) ?? 0) + 1;
        perZoneCounter.set(t.section, zCount);

        if (t.isCustomName && t.name.trim()) {
            ordered.push(t);
        } else {
            const autoName = useZonePrefix
                ? `${getFloorAbbreviation(t.section, zones)}-${zCount}`
                : `Table ${globalCounter}`;
            ordered.push({
                ...t,
                name: autoName,
                isCustomName: false,
            });
        }
    }
    return ordered;
}

function buildTablesFromPreset(preset: VenuePreset, startUidRef: { current: number }): DraftTable[] {
    const list: DraftTable[] = [];
    for (const z of preset.zones) {
        for (const r of z.recipes) {
            for (let i = 0; i < r.count; i++) {
                startUidRef.current += 1;
                list.push({
                    uid: startUidRef.current,
                    name: `Table ${list.length + 1}`,
                    isCustomName: false,
                    capacity: r.capacity,
                    shape: r.shape,
                    section: z.id,
                });
            }
        }
    }
    return list;
}

/** Minimal architectural blueprint icon for each table archetype. */
function ArchetypeGlyph({ shape, capacity }: { shape: TableShapeOption; capacity: number }) {
    if (shape === "round") {
        return (
            <svg viewBox="0 0 28 28" className="size-7 shrink-0 text-indigo-600 dark:text-indigo-400" fill="none" aria-hidden="true">
                <path d="M10 4.5h8M10 23.5h8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" opacity="0.55" />
                <circle cx="14" cy="14" r="6.5" stroke="currentColor" strokeWidth="1.6" fill="currentColor" fillOpacity="0.08" />
            </svg>
        );
    }
    if (shape === "booth") {
        return (
            <svg viewBox="0 0 28 28" className="size-7 shrink-0 text-indigo-600 dark:text-indigo-400" fill="none" aria-hidden="true">
                <rect x="3.5" y="6" width="3" height="16" rx="1.5" fill="currentColor" fillOpacity="0.35" stroke="currentColor" strokeWidth="1.2" />
                <rect x="21.5" y="6" width="3" height="16" rx="1.5" fill="currentColor" fillOpacity="0.35" stroke="currentColor" strokeWidth="1.2" />
                <rect x="8.5" y="7" width="11" height="14" rx="2.5" stroke="currentColor" strokeWidth="1.6" fill="currentColor" fillOpacity="0.08" />
            </svg>
        );
    }
    if (capacity >= 8) {
        return (
            <svg viewBox="0 0 28 28" className="size-7 shrink-0 text-indigo-600 dark:text-indigo-400" fill="none" aria-hidden="true">
                <path d="M7 5h3.5M12.25 5h3.5M17.5 5H21M7 23h3.5M12.25 23h3.5M17.5 23H21M3.5 11.5v5M24.5 11.5v5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" opacity="0.55" />
                <rect x="5.5" y="8" width="17" height="12" rx="2.5" stroke="currentColor" strokeWidth="1.6" fill="currentColor" fillOpacity="0.08" />
            </svg>
        );
    }
    return (
        <svg viewBox="0 0 28 28" className="size-7 shrink-0 text-indigo-600 dark:text-indigo-400" fill="none" aria-hidden="true">
            <path d="M10.5 4.5h7M10.5 23.5h7M4.5 10.5v7M23.5 10.5v7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" opacity="0.55" />
            <rect x="7.5" y="7.5" width="13" height="13" rx="3" stroke="currentColor" strokeWidth="1.6" fill="currentColor" fillOpacity="0.08" />
        </svg>
    );
}

export default function CreateDiningFloorDrawer({
    isOpen,
    existingQueues,
    hasAppointmentFeature,
    isSubmitting,
    error,
    onClose,
    onContactSales,
    onSubmit,
}: CreateDiningFloorDrawerProps) {
    const uidCounterRef = useRef(100);
    const nameInputRef = useRef<HTMLInputElement>(null);
    const newZoneInputRef = useRef<HTMLInputElement>(null);

    const [name, setName] = useState("");
    const [showMoreNames, setShowMoreNames] = useState(false);
    const [pendingChange, setPendingChange] = useState<DraftChange | null>(null);
    const [prefix, setPrefix] = useState(() => getAvailablePrefix("T", existingQueues));
    const [startingSequence, setStartingSequence] = useState(1);
    const [showTokenSettings, setShowTokenSettings] = useState(false);
    const [appointmentEnabled, setAppointmentEnabled] = useState(false);

    const [activePresetId, setActivePresetId] = useState<string>(() => VENUE_PRESETS[0].id);
    const [zones, setZones] = useState<DiningZoneSetup[]>(() =>
        VENUE_PRESETS[0].zones.map((z) => ({ id: z.id, name: z.name }))
    );
    const [activeZoneId, setActiveZoneId] = useState<string>(() => VENUE_PRESETS[0].zones[0].id);
    const [tables, setTables] = useState<DraftTable[]>(() => {
        const defaultPreset = VENUE_PRESETS[0];
        const initialZones = defaultPreset.zones.map((z) => ({ id: z.id, name: z.name }));
        return renumberDraftTables(
            buildTablesFromPreset(defaultPreset, { current: 100 }),
            initialZones,
            false
        );
    });
    const [useZoneNumbering, setUseZoneNumbering] = useState(false);

    // Zone add / inline rename state
    const [isAddingZone, setIsAddingZone] = useState(false);
    const [newZoneName, setNewZoneName] = useState("");
    const [renamingZoneId, setRenamingZoneId] = useState<string | null>(null);
    const [renamingZoneValue, setRenamingZoneValue] = useState("");

    // Direct-manipulation selected table in the Live Mosaic
    const [selectedTableUid, setSelectedTableUid] = useState<number | null>(null);

    // Compact table matrix toggle
    const [showTableMatrix, setShowTableMatrix] = useState(false);

    // Focus venue name input on mount
    useEffect(() => {
        if (!isOpen) return;
        uidCounterRef.current = 200;
        const frame = requestAnimationFrame(() => nameInputRef.current?.focus());
        return () => cancelAnimationFrame(frame);
    }, [isOpen]);

    const existingNameSet = useMemo(
        () => new Set(existingQueues.map((q) => q.name.trim().toLowerCase())),
        [existingQueues]
    );

    const isPrefixDuplicate = useMemo(() => {
        const candidate = (prefix.trim().toUpperCase() || "T");
        return existingQueues.some((q) => (q.prefix || "").trim().toUpperCase() === candidate);
    }, [existingQueues, prefix]);

    const suggestedPrefix = useMemo(
        () => getAvailablePrefix("T", existingQueues),
        [existingQueues]
    );

    const totalSeats = useMemo(
        () => tables.reduce((sum, t) => sum + (Number(t.capacity) || 0), 0),
        [tables]
    );

    const activeZone = useMemo(
        () => zones.find((z) => z.id === activeZoneId) || zones[0],
        [zones, activeZoneId]
    );

    const activeZoneTables = useMemo(
        () => tables.filter((t) => t.section === activeZone?.id),
        [tables, activeZone]
    );

    const activeZoneSeats = useMemo(
        () => activeZoneTables.reduce((sum, t) => sum + (Number(t.capacity) || 0), 0),
        [activeZoneTables]
    );

    const selectedTable = useMemo(
        () => (selectedTableUid !== null ? tables.find((t) => t.uid === selectedTableUid) || null : null),
        [tables, selectedTableUid]
    );

    // Count how many tables in the active zone match each archetype
    const archetypeCounts = useMemo(() => {
        const counts: Record<string, number> = {
            "round-2": 0,
            "square-4": 0,
            "booth-6": 0,
            "square-8": 0,
        };
        let customCount = 0;

        for (const t of activeZoneTables) {
            if (t.shape === "round" && t.capacity === 2) counts["round-2"] += 1;
            else if (t.shape === "square" && t.capacity === 4) counts["square-4"] += 1;
            else if (t.shape === "booth" && t.capacity === 6) counts["booth-6"] += 1;
            else if (t.shape === "square" && t.capacity === 8) counts["square-8"] += 1;
            else customCount += 1;
        }
        return { counts, customCount };
    }, [activeZoneTables]);

    const availableZoneSuggestions = useMemo(() => {
        const usedNames = new Set(zones.map((z) => z.name.trim().toLowerCase()));
        return ZONE_NAME_SUGGESTIONS.filter((s) => !usedNames.has(s.toLowerCase()));
    }, [zones]);

    const applyPreset = (preset: VenuePreset) => {
        setPendingChange(null);
        const nextZones = preset.zones.map((z) => ({ id: z.id, name: z.name }));
        const nextTables = renumberDraftTables(
            buildTablesFromPreset(preset, uidCounterRef),
            nextZones,
            useZoneNumbering
        );
        setActivePresetId(preset.id);
        setZones(nextZones);
        setActiveZoneId(nextZones[0].id);
        setTables(nextTables);
        setSelectedTableUid(null);
    };

    const handleAdjustArchetype = (archetype: TableArchetype, delta: number) => {
        if (!activeZone) return;
        if (delta > 0) {
            setActivePresetId("custom");
            if (tables.length >= MAX_TABLES) return;
            uidCounterRef.current += 1;
            const created: DraftTable = {
                uid: uidCounterRef.current,
                name: "",
                isCustomName: false,
                capacity: archetype.capacity,
                shape: archetype.shape,
                section: activeZone.id,
            };
            setTables((prev) => renumberDraftTables([...prev, created], zones, useZoneNumbering));
            return;
        }

        const matchingTables = activeZoneTables.filter(
            table => table.shape === archetype.shape && table.capacity === archetype.capacity
        );
        const table = [...matchingTables].reverse().find(item => !item.isCustomName) ?? matchingTables.at(-1);
        if (!table || tables.length <= 1) return;
        if (table.isCustomName) {
            setPendingChange({ type: "table", tableUid: table.uid, name: table.name });
        } else {
            handleRemoveSingleTable(table.uid);
        }
    };

    const handleAddZone = (explicitName?: string) => {
        if (zones.length >= MAX_ZONES) return;
        const fallbackNames = ["Outdoor Patio", "First Floor", "Rooftop", "VIP Section"];
        const candidateName =
            (explicitName ?? newZoneName).trim() ||
            availableZoneSuggestions[0] ||
            fallbackNames[zones.length - 1] ||
            `Zone ${zones.length + 1}`;

        const newId = generateFloorId(candidateName, zones.map(zone => zone.id));
        setActivePresetId("custom");
        setZones([...zones, { id: newId, name: candidateName }]);
        setActiveZoneId(newId);
        setIsAddingZone(false);
        setNewZoneName("");
        setSelectedTableUid(null);
    };

    const handleAddStarterTables = () => {
        if (!activeZone || activeZoneTables.length > 0) return;
        const remaining = MAX_TABLES - tables.length;
        const starterSpecs = [2, 2, 4, 4].slice(0, remaining);
        if (starterSpecs.length === 0) return;
        const starters = starterSpecs.map((capacity): DraftTable => ({
            uid: ++uidCounterRef.current,
            name: "",
            isCustomName: false,
            capacity,
            shape: capacity === 2 ? "round" : "square",
            section: activeZone.id,
        }));
        setActivePresetId("custom");
        setTables(prev => renumberDraftTables([...prev, ...starters], zones, useZoneNumbering));
    };

    const handleCommitZoneRename = (zoneId: string) => {
        const trimmed = renamingZoneValue.trim();
        setRenamingZoneId(null);
        if (!trimmed || trimmed === zones.find(zone => zone.id === zoneId)?.name) return;
        setActivePresetId("custom");
        const nextZones = zones.map((z) => (z.id === zoneId ? { ...z, name: trimmed } : z));
        setZones(nextZones);
        if (useZoneNumbering) {
            setTables((prev) => renumberDraftTables(prev, nextZones, true));
        }
    };

    const handleRemoveZone = (zoneId: string, destinationId?: string) => {
        const remainingZones = zones.filter(zone => zone.id !== zoneId);
        const fallbackZone = remainingZones[0];
        if (!fallbackZone) return;

        const nextTables = destinationId
            ? tables.map(table => table.section === zoneId ? { ...table, section: destinationId } : table)
            : tables.filter(table => table.section !== zoneId);
        if (nextTables.length === 0) return;

        setPendingChange(null);
        setActivePresetId("custom");
        setZones(remainingZones);
        if (activeZoneId === zoneId) setActiveZoneId(destinationId || fallbackZone.id);
        setTables(renumberDraftTables(nextTables, remainingZones, useZoneNumbering));
        setSelectedTableUid(null);
    };

    const requestRemoveZone = (zoneId: string) => {
        const destination = zones.find(zone => zone.id !== zoneId);
        if (!destination) return;
        if (tables.some(table => table.section === zoneId)) {
            setPendingChange({ type: "zone", zoneId, destinationId: destination.id });
        } else {
            handleRemoveZone(zoneId);
        }
    };

    const handleUpdateSingleTable = (uid: number, patch: Partial<DraftTable>) => {
        setActivePresetId("custom");
        setTables((prev) => {
            const updated = prev.map((t) => {
                if (t.uid !== uid) return t;
                const next = { ...t, ...patch };
                if (patch.name !== undefined) {
                    next.isCustomName = patch.name.trim().length > 0;
                }
                return next;
            });
            if (patch.section !== undefined) {
                return renumberDraftTables(updated, zones, useZoneNumbering);
            }
            return updated;
        });
    };

    const handleRemoveSingleTable = (uid: number) => {
        if (tables.length <= 1) return;
        if (pendingChange?.type === "table" && pendingChange.tableUid === uid) setPendingChange(null);
        setActivePresetId("custom");
        if (selectedTableUid === uid) setSelectedTableUid(null);
        setTables((prev) => renumberDraftTables(prev.filter((t) => t.uid !== uid), zones, useZoneNumbering));
    };

    const handleAddCustomTable = () => {
        if (!activeZone || tables.length >= MAX_TABLES) return;
        setActivePresetId("custom");
        uidCounterRef.current += 1;
        const nextUid = uidCounterRef.current;
        const created: DraftTable = {
            uid: nextUid,
            name: "",
            isCustomName: false,
            capacity: 4,
            shape: "square",
            section: activeZone.id,
        };
        setTables((prev) => renumberDraftTables([...prev, created], zones, useZoneNumbering));
        setSelectedTableUid(nextUid);
    };

    const handleToggleNumberingStyle = () => {
        const nextStyle = !useZoneNumbering;
        setUseZoneNumbering(nextStyle);
        setTables((prev) =>
            renumberDraftTables(
                prev,
                zones,
                nextStyle
            )
        );
    };

    const handleFormSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!name.trim() || tables.length === 0 || isPrefixDuplicate || isSubmitting || pendingChange) return;

        const orderedTables = renumberDraftTables(tables, zones, useZoneNumbering);
        const normalizedTables: TableConfig[] = orderedTables.map((t, idx) => ({
            id: idx + 1,
            name: t.name.trim() || `Table ${idx + 1}`,
            capacity: Math.min(50, Math.max(1, Number(t.capacity) || 4)),
            section: t.section || zones[0]?.id || "ground",
            shape: t.shape,
        }));

        await onSubmit({
            name: name.trim(),
            prefix: prefix.trim().toUpperCase() || "T",
            startingSequence: startingSequence || 1,
            zones,
            tables: normalizedTables,
            appointmentEnabled: hasAppointmentFeature ? appointmentEnabled : false,
        });
    };

    const tokenPreview = `#${prefix.trim().toUpperCase() || "T"}${startingSequence || 1}`;
    const canSubmit = Boolean(name.trim()) && tables.length > 0 && !isPrefixDuplicate && !isSubmitting && !pendingChange;
    const pendingZone = pendingChange?.type === "zone" ? zones.find(zone => zone.id === pendingChange.zoneId) : undefined;
    const pendingZoneTableCount = pendingZone ? tables.filter(table => table.section === pendingZone.id).length : 0;

    return (
        <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-queue-heading"
            onKeyDown={(event) => {
                if (event.key !== "Tab") return;
                const tabbable = Array.from(
                    event.currentTarget.querySelectorAll<HTMLElement>(
                        "button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], summary"
                    )
                ).filter((el) => el.tabIndex >= 0 && el.getClientRects().length > 0);
                const first = tabbable[0];
                const last = tabbable.at(-1);
                if (event.shiftKey && document.activeElement === first) {
                    event.preventDefault();
                    last?.focus();
                } else if (!event.shiftKey && document.activeElement === last) {
                    event.preventDefault();
                    first?.focus();
                }
            }}
            className="@container/dining flex h-full w-screen max-w-2xl flex-col border-l border-slate-200 bg-white shadow-2xl motion-safe:animate-in motion-safe:slide-in-from-right motion-safe:duration-300 dark:border-slate-800 dark:bg-slate-900"
        >
            {/* ── Sticky Header ── */}
            <div className="shrink-0 border-b border-slate-200/80 bg-white/95 px-5 py-4 backdrop-blur-sm sm:px-6 dark:border-slate-800 dark:bg-slate-900/95">
                <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                        <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-indigo-200/70 bg-indigo-50 text-indigo-600 dark:border-indigo-500/30 dark:bg-indigo-500/10 dark:text-indigo-400">
                            <Utensils className="size-4" aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                            <h3
                                id="create-queue-heading"
                                className="truncate text-[17px] font-semibold leading-tight tracking-tight text-slate-950 dark:text-white"
                            >
                                Create Dining Floor
                            </h3>
                            <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                                Compose zones, table mix, and live seating capacity.
                            </p>
                        </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                        {/* Quick Token Prefix Pill */}
                        <button
                            type="button"
                            onClick={() => setShowTokenSettings((v) => !v)}
                            aria-expanded={showTokenSettings}
                            title="Configure token prefix and starting number"
                            className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 ${isPrefixDuplicate
                                ? "border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-500/40 dark:bg-rose-950/60 dark:text-rose-300"
                                : showTokenSettings
                                    ? "border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-500/40 dark:bg-indigo-500/15 dark:text-indigo-200"
                                    : "border-slate-200 bg-slate-50/80 text-slate-700 hover:border-slate-300 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-800"
                                }`}
                        >
                            {isPrefixDuplicate ? (
                                <>
                                    <AlertCircle className="size-3.5 text-rose-500" aria-hidden="true" />
                                    <span>Prefix in use</span>
                                </>
                            ) : (
                                <>
                                    <Hash className="size-3 text-slate-400" aria-hidden="true" />
                                    <span className="font-mono font-semibold text-indigo-600 dark:text-indigo-300">
                                        {tokenPreview}
                                    </span>
                                </>
                            )}
                        </button>

                        <button
                            type="button"
                            onClick={onClose}
                            disabled={isSubmitting}
                            aria-label="Close dining floor setup"
                            className="grid size-8 cursor-pointer place-items-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-indigo-500 disabled:opacity-40 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                        >
                            <X className="size-4" aria-hidden="true" />
                        </button>
                    </div>
                </div>

                {/* Expandable Compact Token Bar */}
                {(showTokenSettings || isPrefixDuplicate) && (
                    <div className="mt-3 grid grid-cols-2 gap-3 rounded-lg border border-slate-200/90 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-800/50">
                        <div>
                            <div className="mb-1 flex items-center justify-between">
                                <label
                                    htmlFor="dine-token-prefix"
                                    className="text-[11px] font-semibold text-slate-700 dark:text-slate-300"
                                >
                                    Token prefix
                                </label>
                                {isPrefixDuplicate ? (
                                    <button
                                        type="button"
                                        onClick={() => setPrefix(suggestedPrefix)}
                                        className="cursor-pointer text-[11px] font-semibold text-rose-600 underline hover:text-rose-700 dark:text-rose-400"
                                    >
                                        Use {suggestedPrefix}
                                    </button>
                                ) : (
                                    <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                                        <Check className="size-3" /> Available
                                    </span>
                                )}
                            </div>
                            <input
                                id="dine-token-prefix"
                                type="text"
                                maxLength={3}
                                value={prefix}
                                placeholder="T"
                                onChange={(e) => setPrefix(e.target.value.replace(/[^a-zA-Z]/g, "").toUpperCase())}
                                className={`h-9 w-full rounded-md border bg-white px-2.5 font-mono text-xs font-semibold text-slate-900 outline-none focus:ring-2 dark:bg-slate-900 dark:text-white ${isPrefixDuplicate
                                    ? "border-rose-400 focus:border-rose-500 focus:ring-rose-500/20"
                                    : "border-slate-200 focus:border-indigo-500 focus:ring-indigo-500/20 dark:border-slate-700"
                                    }`}
                            />
                        </div>

                        <div>
                            <div className="mb-1 flex items-center justify-between">
                                <label
                                    htmlFor="dine-token-start"
                                    className="text-[11px] font-semibold text-slate-700 dark:text-slate-300"
                                >
                                    Starting number
                                </label>
                                <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                                    First: {tokenPreview}
                                </span>
                            </div>
                            <input
                                id="dine-token-start"
                                type="number"
                                min={1}
                                max={9999}
                                value={startingSequence}
                                onChange={(e) =>
                                    setStartingSequence(Math.min(9999, Math.max(1, parseInt(e.target.value, 10) || 1)))
                                }
                                className="h-9 w-full rounded-md border border-slate-200 bg-white px-2.5 font-mono text-xs font-semibold text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                            />
                        </div>
                    </div>
                )}
            </div>

            {/* ── Scrollable Body ── */}
            <form onSubmit={handleFormSubmit} className="flex min-h-0 flex-1 flex-col overflow-hidden">
                <div className="flex-1 space-y-6 overflow-y-auto overscroll-contain px-4 py-5 sm:px-6">
                    {error && (
                        <EntitlementLimitNotice
                            message={error}
                            onContactSales={onContactSales}
                        />
                    )}

                    {/* ── 1. Venue / Queue Name + 1-Tap Suggestion Chips ── */}
                    <section className="space-y-2">
                        <div className="flex items-center justify-between">
                            <label
                                htmlFor="create-dine-venue-name"
                                className="text-xs font-semibold text-slate-800 dark:text-slate-200"
                            >
                                Dining venue or floor name <span className="text-rose-500">*</span>
                            </label>
                        </div>
                        <input
                            ref={nameInputRef}
                            id="create-dine-venue-name"
                            type="text"
                            required
                            maxLength={40}
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            placeholder="e.g. Main Dining Room"
                            className="h-11 w-full rounded-lg border border-slate-200 bg-white px-3.5 text-sm font-medium text-slate-950 outline-none transition-colors placeholder:font-normal placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:placeholder:text-slate-500"
                        />

                        {/* Quick-pick suggestion chips */}
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            <span className="mr-0.5 text-[11px] text-slate-400 dark:text-slate-500">Quick pick:</span>
                            {VENUE_NAME_SUGGESTIONS.slice(0, showMoreNames ? undefined : 3).map((suggestion) => {
                                const alreadyExists = existingNameSet.has(suggestion.toLowerCase());
                                const candidateLabel = alreadyExists ? `${suggestion} 2` : suggestion;
                                const isSelected = name.trim().toLowerCase() === candidateLabel.toLowerCase();
                                return (
                                    <button
                                        key={suggestion}
                                        type="button"
                                        onClick={() => setName(candidateLabel)}
                                        className={`cursor-pointer rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${isSelected
                                            ? "border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-500/40 dark:bg-indigo-500/15 dark:text-indigo-200"
                                            : "border-slate-200/90 bg-slate-50/70 text-slate-600 hover:border-slate-300 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400 dark:hover:border-slate-700 dark:hover:text-slate-200"
                                            }`}
                                    >
                                        {candidateLabel}
                                    </button>
                                );
                            })}
                            <button type="button" aria-expanded={showMoreNames} onClick={() => setShowMoreNames(value => !value)}
                                className="min-h-9 cursor-pointer rounded-md px-1.5 text-xs font-semibold text-indigo-700 hover:underline focus-visible:outline-2 focus-visible:outline-indigo-500 dark:text-indigo-300">
                                {showMoreNames ? "Fewer names" : "More names"}
                            </button>
                        </div>
                    </section>

                    {/* ── 2. 1-Click Starter Templates ── */}
                    <section className="space-y-2">
                        <div className="flex items-center justify-between">
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                                <Sparkles className="size-3.5 text-indigo-500" aria-hidden="true" />
                                Starting layout
                            </span>
                            {activePresetId === "custom" && (
                                <span className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400">
                                    Customized
                                </span>
                            )}
                        </div>

                        <div className="grid grid-cols-1 gap-2 @min-[28rem]/dining:grid-cols-3">
                            {VENUE_PRESETS.map((preset) => {
                                const selected = activePresetId === preset.id;
                                return (
                                    <button
                                        key={preset.id}
                                        type="button"
                                        onClick={() => {
                                            if (selected) return;
                                            if (activePresetId === "custom") setPendingChange({ type: "preset", preset });
                                            else applyPreset(preset);
                                        }}
                                        aria-pressed={selected}
                                        className={`flex cursor-pointer flex-col items-start rounded-lg border p-3 text-left transition-all focus-visible:outline-2 focus-visible:outline-indigo-500 ${selected
                                            ? "border-indigo-500/60 bg-indigo-50/60 ring-1 ring-indigo-500/20 dark:border-indigo-400/50 dark:bg-indigo-500/10"
                                            : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700"
                                            }`}
                                    >
                                        <span className={`text-xs font-semibold ${selected ? "text-indigo-900 dark:text-indigo-100" : "text-slate-800 dark:text-slate-200"}`}>
                                            {preset.label}
                                        </span>
                                        <span className="mt-0.5 text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                                            {presetSummary(preset)}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                        {pendingChange?.type === "preset" && (
                            <div className={draftNoticeClass} role="group" aria-label="Confirm starting layout replacement">
                                <p role="alert"><strong>Replace this draft with {pendingChange.preset.label}?</strong> The current zones and table edits will be replaced.</p>
                                <div className="flex flex-wrap gap-2">
                                    <button type="button" className={draftButtonClass} onClick={() => setPendingChange(null)}>Keep draft</button>
                                    <button type="button" className={draftButtonClass} onClick={() => applyPreset(pendingChange.preset)}>Replace draft</button>
                                </div>
                            </div>
                        )}
                    </section>

                    <div className="@container/zone-workspace space-y-4 border-t border-slate-200/80 pt-4 dark:border-slate-800">
                        <section className="space-y-3">
                            <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5">
                                    <Layers className="size-3.5 text-slate-400" aria-hidden="true" />
                                    <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                                        Dining zones
                                    </h4>
                                    <span className="text-[11px] text-slate-400 dark:text-slate-500">
                                        ({zones.length}/{MAX_ZONES})
                                    </span>
                                </div>

                                {zones.length < MAX_ZONES && !isAddingZone && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setIsAddingZone(true);
                                            requestAnimationFrame(() => newZoneInputRef.current?.focus());
                                        }}
                                        className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                                    >
                                        <Plus className="size-3.5" aria-hidden="true" />
                                        <span>Add zone</span>
                                    </button>
                                )}
                            </div>

                            {/* Zone Tabs */}
                            <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Dining zones">
                                {zones.map((zone) => {
                                    const zTables = tables.filter((t) => t.section === zone.id);
                                    const isActive = zone.id === activeZone?.id;
                                    const isRenaming = renamingZoneId === zone.id;

                                    if (isRenaming) {
                                        return (
                                            <div
                                                key={zone.id}
                                                className="inline-flex items-center gap-1 rounded-lg border border-indigo-400 bg-white p-0.5 dark:bg-slate-950"
                                            >
                                                <input
                                                    type="text"
                                                    autoFocus
                                                    maxLength={28}
                                                    value={renamingZoneValue}
                                                    onChange={(e) => setRenamingZoneValue(e.target.value)}
                                                    onBlur={() => handleCommitZoneRename(zone.id)}
                                                    onKeyDown={(e) => {
                                                        if (e.key === "Enter") {
                                                            e.preventDefault();
                                                            handleCommitZoneRename(zone.id);
                                                        } else if (e.key === "Escape") {
                                                            e.preventDefault();
                                                            e.stopPropagation();
                                                            setRenamingZoneId(null);
                                                        }
                                                    }}
                                                    className="h-7 w-32 rounded px-2 text-xs font-medium text-slate-900 outline-none dark:bg-slate-950 dark:text-white"
                                                />
                                            </div>
                                        );
                                    }

                                    return (
                                        <div
                                            key={zone.id}
                                            className={`group inline-flex items-center rounded-lg border transition-colors ${isActive
                                                ? "border-indigo-500/50 bg-indigo-50/80 text-indigo-950 dark:border-indigo-400/50 dark:bg-indigo-500/15 dark:text-white"
                                                : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-slate-700"
                                                }`}
                                        >
                                            <button
                                                type="button"
                                                role="tab"
                                                aria-selected={isActive}
                                                onClick={() => {
                                                    setActiveZoneId(zone.id);
                                                    setSelectedTableUid(null);
                                                }}
                                                className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 px-2.5 text-xs font-medium"
                                            >
                                                <span className="max-w-[140px] truncate">{zone.name}</span>
                                                <span
                                                    className={`rounded px-1.5 py-0.2 text-[11px] font-semibold tabular-nums ${isActive
                                                        ? "bg-indigo-600/12 text-indigo-700 dark:bg-indigo-400/20 dark:text-indigo-200"
                                                        : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                                                        }`}
                                                >
                                                    {zTables.length}
                                                </span>
                                            </button>

                                            {isActive && (
                                                <button
                                                    type="button"
                                                    title={`Rename ${zone.name}`}
                                                    aria-label={`Rename ${zone.name}`}
                                                    onClick={() => {
                                                        setRenamingZoneId(zone.id);
                                                        setRenamingZoneValue(zone.name);
                                                    }}
                                                    className="grid size-11 cursor-pointer place-items-center rounded text-slate-400 hover:text-indigo-700 dark:hover:text-indigo-300"
                                                >
                                                    <Pencil className="size-3" aria-hidden="true" />
                                                </button>
                                            )}

                                            {zones.length > 1 && (
                                                <button
                                                    type="button"
                                                    title={`Remove ${zone.name}`}
                                                    aria-label={`Remove ${zone.name}`}
                                                    onClick={() => requestRemoveZone(zone.id)}
                                                    className="grid size-11 cursor-pointer place-items-center rounded text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
                                                >
                                                    <X className="size-3.5" aria-hidden="true" />
                                                </button>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>

                            {/* Inline Add Zone Composer with 1-click Zone Suggestions */}
                            {isAddingZone && (
                                <div className="space-y-2 rounded-lg border border-indigo-200/80 bg-indigo-50/40 p-2.5 dark:border-indigo-500/30 dark:bg-indigo-500/10">
                                    <div className="flex items-center gap-2">
                                        <input
                                            ref={newZoneInputRef}
                                            type="text"
                                            maxLength={28}
                                            value={newZoneName}
                                            onChange={(e) => setNewZoneName(e.target.value)}
                                            placeholder="Zone name (e.g. Outdoor Patio, First Floor)"
                                            onKeyDown={(e) => {
                                                if (e.key === "Enter") {
                                                    e.preventDefault();
                                                    handleAddZone();
                                                } else if (e.key === "Escape") {
                                                    e.preventDefault();
                                                    e.stopPropagation();
                                                    setIsAddingZone(false);
                                                    setNewZoneName("");
                                                }
                                            }}
                                            className="h-8 min-w-0 flex-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => handleAddZone()}
                                            className="inline-flex h-8 cursor-pointer items-center rounded-md bg-indigo-600 px-3 text-xs font-semibold text-white hover:bg-indigo-700"
                                        >
                                            Add
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setIsAddingZone(false);
                                                setNewZoneName("");
                                            }}
                                            className="inline-flex h-8 cursor-pointer items-center rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                                        >
                                            Cancel
                                        </button>
                                    </div>

                                    {availableZoneSuggestions.length > 0 && (
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            <span className="text-[11px] text-slate-500 dark:text-slate-400">1-click add:</span>
                                            {availableZoneSuggestions.slice(0, 5).map((s) => (
                                                <button
                                                    key={s}
                                                    type="button"
                                                    onClick={() => handleAddZone(s)}
                                                    className="cursor-pointer rounded border border-indigo-200/80 bg-white px-2 py-0.5 text-[11px] font-medium text-indigo-700 hover:bg-indigo-50 dark:border-indigo-500/30 dark:bg-slate-900 dark:text-indigo-300 dark:hover:bg-indigo-950"
                                                >
                                                    + {s}
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            )}
                            {pendingChange?.type === "zone" && pendingZone && (
                                <div className={draftNoticeClass} role="group" aria-label="Confirm zone removal">
                                    <p role="alert"><strong>Remove {pendingZone.name}?</strong> It contains {pendingZoneTableCount} {pendingZoneTableCount === 1 ? "table" : "tables"}.</p>
                                    <label className="flex flex-wrap items-center gap-2">
                                        Move tables to
                                        <select value={pendingChange.destinationId}
                                            onChange={event => setPendingChange({ ...pendingChange, destinationId: event.target.value })}
                                            className={draftButtonClass}>
                                            {zones.filter(zone => zone.id !== pendingZone.id).map(zone => <option key={zone.id} value={zone.id}>{zone.name}</option>)}
                                        </select>
                                    </label>
                                    <div className="flex flex-wrap gap-2">
                                        <button type="button" className={draftButtonClass} onClick={() => setPendingChange(null)}>Keep zone</button>
                                        <button type="button" className={draftButtonClass} onClick={() => handleRemoveZone(pendingZone.id, pendingChange.destinationId)}>Move tables and remove zone</button>
                                        {pendingZoneTableCount < tables.length && (
                                            <button type="button" onClick={() => handleRemoveZone(pendingZone.id)}
                                                className="min-h-11 cursor-pointer rounded-lg px-2 font-semibold text-rose-700 hover:bg-rose-50 focus-visible:outline-2 focus-visible:outline-rose-600 dark:text-rose-300 dark:hover:bg-rose-400/10">
                                                Delete zone and its tables
                                            </button>
                                        )}
                                    </div>
                                </div>
                            )}
                        </section>

                        {/* ── 4. Tactile 2×2 Table Mix Recipe Builder (Scoped to Active Zone) ── */}
                        <section className="space-y-2.5">
                            <div className="flex flex-wrap items-baseline justify-between gap-2">
                                <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                                    Table mix — <span className="text-indigo-600 dark:text-indigo-400">{activeZone?.name}</span>
                                </h4>
                                <span className="text-xs tabular-nums text-slate-500 dark:text-slate-400">
                                    <strong className="font-semibold text-slate-800 dark:text-slate-200">{activeZoneTables.length}</strong>{" "}
                                    {activeZoneTables.length === 1 ? "table" : "tables"} ·{" "}
                                    <strong className="font-semibold text-slate-800 dark:text-slate-200">{activeZoneSeats}</strong>{" "}
                                    {activeZoneSeats === 1 ? "seat" : "seats"}
                                </span>
                            </div>

                            <div className="grid grid-cols-1 gap-3 @min-[34rem]/zone-workspace:grid-cols-2">
                                {TABLE_ARCHETYPES.map((arch) => {
                                    const count = archetypeCounts.counts[arch.key] || 0;
                                    const canDecrement = count > 0 && tables.length > 1;
                                    const canIncrement = tables.length < MAX_TABLES;

                                    return (
                                        <div
                                            key={arch.key}
                                            className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 transition-colors ${count > 0
                                                ? "border-slate-200/90 bg-white dark:border-slate-700/80 dark:bg-slate-900"
                                                : "border-slate-200/60 bg-slate-50/50 dark:border-slate-800/70 dark:bg-slate-900/40"
                                                }`}
                                        >
                                            <div className="flex min-w-0 items-center gap-2.5">
                                                <ArchetypeGlyph shape={arch.shape} capacity={arch.capacity} />
                                                <div className="min-w-0">
                                                    <p className="text-xs font-semibold text-slate-900 [overflow-wrap:anywhere] dark:text-white">
                                                        {arch.label}
                                                    </p>
                                                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                                        {arch.sublabel}
                                                    </p>
                                                </div>
                                            </div>

                                            <div className="flex shrink-0 items-center gap-1">
                                                <button
                                                    type="button"
                                                    disabled={!canDecrement}
                                                    aria-label={`Remove one ${arch.label} from ${activeZone?.name}`}
                                                    onClick={() => handleAdjustArchetype(arch, -1)}
                                                    className="grid size-11 cursor-pointer place-items-center rounded-md border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:cursor-default disabled:opacity-35 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                                                >
                                                    <Minus className="size-3.5" aria-hidden="true" />
                                                </button>
                                                <span
                                                    className={`w-7 text-center text-[13px] font-semibold tabular-nums ${count > 0
                                                        ? "text-indigo-600 dark:text-indigo-300"
                                                        : "text-slate-400 dark:text-slate-500"
                                                        }`}
                                                >
                                                    {count}
                                                </span>
                                                <button
                                                    type="button"
                                                    disabled={!canIncrement}
                                                    aria-label={`Add one ${arch.label} to ${activeZone?.name}`}
                                                    onClick={() => handleAdjustArchetype(arch, 1)}
                                                    className="grid size-11 cursor-pointer place-items-center rounded-md border border-slate-200 bg-white text-slate-600 transition-colors hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 disabled:cursor-default disabled:opacity-35 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-indigo-500/20 dark:hover:text-indigo-200"
                                                >
                                                    <Plus className="size-3.5" aria-hidden="true" />
                                                </button>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>

                            {archetypeCounts.customCount > 0 && (
                                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                    + {archetypeCounts.customCount} custom-sized{" "}
                                    {archetypeCounts.customCount === 1 ? "table" : "tables"} in this zone.
                                </p>
                            )}
                            {pendingChange?.type === "table" && (
                                <div className={draftNoticeClass} role="group" aria-label="Confirm named table removal">
                                    <p role="alert"><strong>Remove {pendingChange.name}?</strong> This table has a custom name.</p>
                                    <div className="flex flex-wrap gap-2">
                                        <button type="button" className={draftButtonClass} onClick={() => setPendingChange(null)}>Keep table</button>
                                        <button type="button" className={draftButtonClass} onClick={() => handleRemoveSingleTable(pendingChange.tableUid)}>Remove named table</button>
                                    </div>
                                </div>
                            )}
                        </section>

                        {/* ── 5. Live Interactive Floor Mosaic Preview ── */}
                        <section className="overflow-hidden rounded-xl border border-slate-200/90 bg-slate-50/60 dark:border-slate-800 dark:bg-slate-950/60">
                            {/* Blueprint Top Bar */}
                            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 bg-white/80 px-3.5 py-2 dark:border-slate-800 dark:bg-slate-900/80">
                                <div className="flex items-center gap-2">
                                    <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
                                        {getFloorAbbreviation(activeZone?.id, zones)}
                                    </span>
                                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                                        Tables in {activeZone?.name}
                                    </span>
                                    <span className="hidden text-[11px] text-slate-400 @min-[28rem]/dining:inline dark:text-slate-500">
                                        · Select a table to edit
                                    </span>
                                </div>

                                <div className="flex flex-wrap items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={handleToggleNumberingStyle}
                                        title="Switch between Table 1..N and Zone-coded numbering (e.g. GF-1, OP-1)"
                                        className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-600 transition-colors hover:border-slate-300 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:text-white"
                                    >
                                        <Wand2 className="size-3 text-indigo-500" aria-hidden="true" />
                                        <span>Table numbering <span className="text-muted-foreground">· {useZoneNumbering ? "Zone codes" : "Sequential"}</span></span>
                                    </button>
                                    <button
                                        type="button"
                                        disabled={tables.length >= MAX_TABLES}
                                        onClick={handleAddCustomTable}
                                        className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-600 transition-colors hover:border-indigo-300 hover:text-indigo-700 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                                    >
                                        <Plus className="size-3" aria-hidden="true" />
                                        <span>Add table</span>
                                    </button>
                                </div>
                            </div>

                            {/* Dot-Grid Spatial Mosaic */}
                            <div className="bg-[radial-gradient(circle,rgba(148,163,184,0.28)_1px,transparent_1px)] [background-size:14px_14px] p-3.5 dark:bg-[radial-gradient(circle,rgba(148,163,184,0.12)_1px,transparent_1px)]">
                                {activeZoneTables.length === 0 ? (
                                    <div className="flex flex-col items-center justify-center py-6 text-center">
                                        <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                                            No tables in {activeZone?.name} yet.
                                        </p>
                                        <button type="button" disabled={tables.length >= MAX_TABLES} onClick={handleAddStarterTables}
                                            className={`mt-2 ${draftButtonClass}`}>
                                            <Plus aria-hidden="true" className="size-4" />
                                            Add starter tables
                                        </button>
                                    </div>
                                ) : (
                                    <div className="flex flex-wrap items-center gap-2">
                                        {activeZoneTables.map((table) => {
                                            const isSelected = selectedTableUid === table.uid;
                                            const shortLabel = table.isCustomName ? table.name : table.name.replace(/^Table\s+(\d+)$/i, "T$1");
                                            const isRound = table.shape === "round";
                                            const isBooth = table.shape === "booth";
                                            const isLarge = table.capacity >= 8 && !isBooth;

                                            return (
                                                <button
                                                    key={table.uid}
                                                    type="button"
                                                    onClick={() =>
                                                        setSelectedTableUid((prev) => (prev === table.uid ? null : table.uid))
                                                    }
                                                    aria-pressed={isSelected}
                                                    title={`${table.name} · ${table.capacity} seats (${table.shape})`}
                                                    className={`group relative inline-flex cursor-pointer items-center justify-center gap-1.5 border text-xs transition-all focus-visible:outline-2 focus-visible:outline-indigo-500 ${isRound
                                                        ? "h-11 min-w-[4.25rem] rounded-full px-3"
                                                        : isBooth
                                                            ? "h-11 min-w-[5.25rem] rounded-lg border-x-[3px] px-3"
                                                            : isLarge
                                                                ? "h-11 min-w-[5.5rem] rounded-lg px-3.5"
                                                                : "h-11 min-w-[4.5rem] rounded-lg px-2.5"
                                                        } ${isSelected
                                                            ? "border-indigo-600 bg-indigo-600 text-white shadow-sm dark:border-indigo-400 dark:bg-indigo-500"
                                                            : "border-slate-300/90 bg-white text-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:border-indigo-400 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-indigo-400"
                                                        }`}
                                                >
                                                    <span className="max-w-[5.5rem] truncate font-semibold">
                                                        {shortLabel}
                                                    </span>
                                                    <span
                                                        className={`text-[10px] font-medium tabular-nums ${isSelected
                                                            ? "text-indigo-100"
                                                            : "text-slate-400 group-hover:text-indigo-500 dark:text-slate-500"
                                                            }`}
                                                    >
                                                        {table.capacity}p
                                                    </span>
                                                </button>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>

                            {/* Direct-Manipulation Selected Table Inspector Dock */}
                            {selectedTable && (
                                <div className="flex flex-wrap items-center gap-2 border-t border-indigo-200/70 bg-indigo-50/50 px-3.5 py-2.5 dark:border-indigo-500/25 dark:bg-indigo-950/30">
                                    <input
                                        type="text"
                                        value={selectedTable.name}
                                        maxLength={24}
                                        aria-label="Selected table name"
                                        onChange={(e) => handleUpdateSingleTable(selectedTable.uid, { name: e.target.value })}
                                        className="h-8 w-28 min-w-0 flex-1 basis-24 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                                    />

                                    {/* Shape segmented buttons */}
                                    <div
                                        role="group"
                                        aria-label="Table shape"
                                        className="inline-flex h-8 items-center rounded-md border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900"
                                    >
                                        {(
                                            [
                                                { value: "round", label: "Round" },
                                                { value: "square", label: "Std" },
                                                { value: "booth", label: "Booth" },
                                            ] as const
                                        ).map((opt) => (
                                            <button
                                                key={opt.value}
                                                type="button"
                                                onClick={() => handleUpdateSingleTable(selectedTable.uid, { shape: opt.value })}
                                                className={`h-full cursor-pointer rounded px-2 text-[11px] font-medium transition-colors ${selectedTable.shape === opt.value
                                                    ? "bg-indigo-600 text-white"
                                                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                                                    }`}
                                            >
                                                {opt.label}
                                            </button>
                                        ))}
                                    </div>

                                    {/* Seats compact stepper */}
                                    <div className="inline-flex h-8 items-center rounded-md border border-slate-200 bg-white px-1 dark:border-slate-700 dark:bg-slate-900">
                                        <button
                                            type="button"
                                            disabled={selectedTable.capacity <= 1}
                                            aria-label="Decrease seats"
                                            onClick={() =>
                                                handleUpdateSingleTable(selectedTable.uid, {
                                                    capacity: Math.max(1, selectedTable.capacity - 1),
                                                })
                                            }
                                            className="grid size-6 cursor-pointer place-items-center rounded text-slate-500 hover:bg-slate-100 disabled:opacity-35 dark:hover:bg-slate-800"
                                        >
                                            <Minus className="size-3" />
                                        </button>
                                        <span className="w-8 text-center text-xs font-semibold tabular-nums text-slate-900 dark:text-white">
                                            {selectedTable.capacity}p
                                        </span>
                                        <button
                                            type="button"
                                            disabled={selectedTable.capacity >= 50}
                                            aria-label="Increase seats"
                                            onClick={() =>
                                                handleUpdateSingleTable(selectedTable.uid, {
                                                    capacity: Math.min(50, selectedTable.capacity + 1),
                                                })
                                            }
                                            className="grid size-6 cursor-pointer place-items-center rounded text-slate-500 hover:bg-slate-100 disabled:opacity-35 dark:hover:bg-slate-800"
                                        >
                                            <Plus className="size-3" />
                                        </button>
                                    </div>

                                    {zones.length > 1 && (
                                        <select
                                            aria-label="Table zone"
                                            value={selectedTable.section}
                                            onChange={(e) => {
                                                handleUpdateSingleTable(selectedTable.uid, { section: e.target.value });
                                                setSelectedTableUid(null);
                                            }}
                                            className="h-8 max-w-[7.5rem] truncate rounded-md border border-slate-200 bg-white px-2 text-xs font-medium text-slate-700 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                                        >
                                            {zones.map((z) => (
                                                <option key={z.id} value={z.id}>
                                                    {z.name}
                                                </option>
                                            ))}
                                        </select>
                                    )}

                                    <button
                                        type="button"
                                        disabled={tables.length <= 1}
                                        aria-label={`Delete ${selectedTable.name}`}
                                        onClick={() => handleRemoveSingleTable(selectedTable.uid)}
                                        className="grid size-8 cursor-pointer place-items-center rounded-md text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-35 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
                                    >
                                        <Trash2 className="size-3.5" />
                                    </button>

                                    <button
                                        type="button"
                                        onClick={() => setSelectedTableUid(null)}
                                        className="ml-auto cursor-pointer text-[11px] font-semibold text-indigo-600 hover:text-indigo-800 dark:text-indigo-400"
                                    >
                                        Done
                                    </button>
                                </div>
                            )}
                        </section>

                        {/* ── 6. Collapsible Compact Single-Header Table Matrix ── */}
                        <div className="rounded-xl border border-slate-200/90 bg-white dark:border-slate-800 dark:bg-slate-900">
                            <button
                                type="button"
                                aria-expanded={showTableMatrix}
                                onClick={() => setShowTableMatrix((v) => !v)}
                                className="flex min-h-11 w-full cursor-pointer items-center justify-between px-3.5 text-left text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 rounded-xl dark:text-slate-200 dark:hover:bg-slate-800/60"
                            >
                                <span>
                                    Edit tables in bulk
                                </span>
                                <ChevronDown
                                    className={`size-4 text-slate-400 transition-transform ${showTableMatrix ? "rotate-180" : ""}`}
                                    aria-hidden="true"
                                />
                            </button>

                            {showTableMatrix && (
                                <div className="border-t border-slate-200/80 px-3 py-2.5 dark:border-slate-800">
                                    {activeZoneTables.length > 0 && (
                                        <div
                                            className={`mb-1.5 hidden items-center @min-[32rem]/zone-workspace:grid gap-2 px-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400 ${zones.length > 1
                                                ? "@min-[32rem]/zone-workspace:grid-cols-[minmax(0,1fr)_5.75rem_4rem_minmax(0,6.5rem)_2.75rem]"
                                                : "@min-[32rem]/zone-workspace:grid-cols-[minmax(0,1fr)_6.25rem_4.25rem_2.75rem]"
                                                }`}
                                        >
                                            <span>Name</span>
                                            <span>Type</span>
                                            <span>Seats</span>
                                            {zones.length > 1 && <span>Zone</span>}
                                            <span className="sr-only">Remove</span>
                                        </div>
                                    )}

                                    <ul className="space-y-1.5">
                                        {activeZoneTables.map((table) => (
                                            <li
                                                key={table.uid}
                                                className={`grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_2.75rem] items-center gap-2 rounded-lg bg-slate-50 p-2 @min-[32rem]/zone-workspace:bg-transparent @min-[32rem]/zone-workspace:p-0 dark:bg-slate-950/50 dark:@min-[32rem]/zone-workspace:bg-transparent ${zones.length > 1
                                                    ? "@min-[32rem]/zone-workspace:grid-cols-[minmax(0,1fr)_5.75rem_4rem_minmax(0,6.5rem)_2.75rem]"
                                                    : "@min-[32rem]/zone-workspace:grid-cols-[minmax(0,1fr)_6.25rem_4.25rem_2.75rem]"
                                                    }`}
                                            >
                                                <input
                                                    type="text"
                                                    value={table.name}
                                                    maxLength={24}
                                                    aria-label={`Name of ${table.name}`}
                                                    onChange={(e) => handleUpdateSingleTable(table.uid, { name: e.target.value })}
                                                    className="col-span-2 min-h-11 min-w-0 rounded-md border border-slate-200 bg-white px-2.5 @min-[32rem]/zone-workspace:col-span-1 text-xs font-medium text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                                                />
                                                <select
                                                    value={table.shape}
                                                    aria-label={`Type of ${table.name}`}
                                                    onChange={(e) =>
                                                        handleUpdateSingleTable(table.uid, {
                                                            shape: e.target.value as TableShapeOption,
                                                        })
                                                    }
                                                    className="min-h-11 min-w-0 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                                                >
                                                    <option value="square">Standard</option>
                                                    <option value="round">Round</option>
                                                    <option value="booth">Booth</option>
                                                </select>
                                                <input
                                                    type="number"
                                                    min={1}
                                                    max={50}
                                                    value={table.capacity || ""}
                                                    aria-label={`Seats at ${table.name}`}
                                                    onChange={(e) =>
                                                        handleUpdateSingleTable(table.uid, {
                                                            capacity: Math.min(50, Math.max(0, parseInt(e.target.value, 10) || 0)),
                                                        })
                                                    }
                                                    onBlur={() => {
                                                        if (!table.capacity) handleUpdateSingleTable(table.uid, { capacity: 1 });
                                                    }}
                                                    className="min-h-11 min-w-0 rounded-md border border-slate-200 bg-white px-2 text-center text-xs font-medium tabular-nums text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                                                />
                                                {zones.length > 1 && (
                                                    <select
                                                        value={table.section}
                                                        aria-label={`Zone for ${table.name}`}
                                                        onChange={(e) =>
                                                            handleUpdateSingleTable(table.uid, { section: e.target.value })
                                                        }
                                                        className="col-span-3 min-h-11 min-w-0 truncate rounded-md border border-slate-200 bg-white px-1.5 @min-[32rem]/zone-workspace:col-span-1 text-xs text-slate-700 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                                                    >
                                                        {zones.map((z) => (
                                                            <option key={z.id} value={z.id}>
                                                                {z.name}
                                                            </option>
                                                        ))}
                                                    </select>
                                                )}
                                                <button
                                                    type="button"
                                                    disabled={tables.length <= 1}
                                                    aria-label={`Remove ${table.name}`}
                                                    onClick={() => handleRemoveSingleTable(table.uid)}
                                                    className="col-start-3 row-start-1 grid size-11 cursor-pointer place-items-center @min-[32rem]/zone-workspace:col-start-auto @min-[32rem]/zone-workspace:row-start-auto rounded-md text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-35 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
                                                >
                                                    <Trash2 className="size-3.5" aria-hidden="true" />
                                                </button>
                                            </li>
                                        ))}
                                    </ul>

                                    <button
                                        type="button"
                                        disabled={tables.length >= MAX_TABLES}
                                        onClick={handleAddCustomTable}
                                        className="mt-2.5 inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                                    >
                                        <Plus className="size-3.5" aria-hidden="true" />
                                        <span>Add table</span>
                                    </button>
                                </div>
                            )}
                        </div>

                    </div>

                    {/* ── 7. Appointment Booking Option (when enabled on branch) ── */}
                    {hasAppointmentFeature && (
                        <div className="rounded-xl border border-slate-200/90 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-800/50">
                            <label className="flex cursor-pointer select-none items-start gap-3">
                                <input
                                    type="checkbox"
                                    checked={appointmentEnabled}
                                    onChange={(e) => setAppointmentEnabled(e.target.checked)}
                                    className="mt-0.5 size-4 cursor-pointer rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 dark:border-slate-600"
                                />
                                <div>
                                    <span className="block text-xs font-semibold text-slate-900 dark:text-white">
                                        Enable online table reservations
                                    </span>
                                    <span className="mt-0.5 block text-[11px] leading-snug text-slate-500 dark:text-slate-400">
                                        Allow guests to book slots for this dining floor through your public booking link.
                                    </span>
                                </div>
                            </label>
                        </div>
                    )}
                </div>

                {/* ── Sticky Footer (Live Zero-Lag Totals) ── */}
                <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-slate-200/80 bg-white px-4 py-3 sm:px-6 dark:border-slate-800 dark:bg-slate-900">
                    <div className="flex basis-full flex-wrap items-center gap-2 text-xs text-slate-500 tabular-nums @min-[31rem]/dining:basis-auto dark:text-slate-400">
                        <span>
                            <strong className="font-semibold text-slate-900 dark:text-white">{zones.length}</strong>{" "}
                            {zones.length === 1 ? "zone" : "zones"}
                        </span>
                        <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                        <span>
                            <strong className="font-semibold text-slate-900 dark:text-white">{tables.length}</strong>{" "}
                            {tables.length === 1 ? "table" : "tables"}
                        </span>
                        <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                        <span>
                            <strong className="font-semibold text-slate-900 dark:text-white">{totalSeats}</strong>{" "}
                            {totalSeats === 1 ? "seat" : "seats"}
                        </span>
                    </div>

                    <div className="ml-auto flex items-center gap-2">
                        <button
                            type="button"
                            onClick={onClose}
                            disabled={isSubmitting}
                            className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-45 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={!canSubmit}
                            className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 text-[13px] font-semibold text-white transition-colors hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                            {isSubmitting && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
                            <span>{isSubmitting ? "Creating…" : "Create Dining Floor"}</span>
                        </button>
                    </div>
                </div>
            </form>
        </div>
    );
}
