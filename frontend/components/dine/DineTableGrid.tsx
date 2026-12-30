"use client";

import React, { useState, useMemo, useRef, useEffect, useId } from "react";
import { api, ApiError } from "@/lib/api";
import { ServingToken, WaitingToken, TableConfig } from "@/types/api";
import dynamic from "next/dynamic";
const DineFloor3D = dynamic(() => import("./DineFloor3D"), { ssr: false });
import {
    PhoneCall,
    FastForward,
    Check,
    CreditCard,
    Users,
    Utensils,
    Sparkles,
    Clock,
    AlertTriangle,
    LayoutGrid,
    Box,
    ClipboardList,
    PanelRightOpen,
    PanelRightClose,
    Search,
    X,
    ArrowRight,
    CheckCircle2,
    Phone,
    UtensilsCrossed,
    Link2,
    Lock,
    ChevronLeft,
    ChevronRight,
    ChevronDown,
    Loader2,
    Building2,
    Receipt,
    Layers,
    UserPlus,
    UserRound,
    Eye,
    RotateCcw,
} from "lucide-react";
import { toast } from "sonner";
import DineTableCard from "./DineTableCard";
import FloorTableDetails from "./FloorTableDetails";
import WaitlistPeekDrawer from "./WaitlistPeekDrawer";
import QuickWalkInModal from "./QuickWalkInModal";
import SeatTableDrawer, { type SeatDrawerTab } from "./SeatTableDrawer";
import FloorSetupDialog from "./FloorSetupDialog";
import DineFloatingViewToggle from "./DineFloatingViewToggle";
import ModalPortal from "@/components/ui/ModalPortal";
import TokenDetailModal, { type TokenDetailData } from "@/components/TokenDetailModal";
import { useSmartSeatingMatcher } from "./hooks/useSmartSeatingMatcher";
import { resolveJoinedGroupStats, assignGroupColors, getTokenKey, PARTY_GROUP_COLORS } from "./hooks/use3DTableState";
import { reconcileTables, createEmptyFloor, parseLayout, readLegacyFloorLayout, type RestaurantLayout } from "./hooks/useFloorLayout";
import { generateFloorId, getFloorAbbreviation, resolveFloorFullName, formatDisplayPhone } from "./floorLabels";
import { findSuggestedJoinCombo, getSortedNeighborCandidates, getPreJoinedGroups, type JoinedTableGroup } from "./tableNeighbors";
import { formatMinutes } from "@/lib/time-utils";
import {
    EnhancedTableConfig,
    TableLifecycleStatus,
    TABLE_STATUS_METADATA,
    LINGERING_THRESHOLD_MINS,
    QuickWalkInPayload,
    resolveTableStatus,
} from "@/types/dine";

interface Props {
    renderSessionHeader?: (parts: { summary: React.ReactNode; walkInAction: React.ReactNode; mobileWaitlistAction: React.ReactNode; openFloorSetup?: () => void }) => React.ReactNode;
    queueId: string;
    tables: (TableConfig | EnhancedTableConfig)[];
    allServingTokens: ServingToken[];
    prefix: string;
    onUpdate: () => void;
    isPaused?: boolean;
    isReadOnly?: boolean;
    waitingTokens?: WaitingToken[];
    branchSlug: string;
    sharedLayout?: RestaurantLayout | null;
    canEditLayout: boolean;
    skippedTokens?: WaitingToken[];
    removedTokens?: WaitingToken[];
    onRecall: (tokenNumber: number) => void;
    pendingSelectToken?: WaitingToken | null;
    onPendingSelectTokenHandled?: () => void;
}

function getElapsedMinutes(isoString?: string | null): number {
    if (!isoString) return 0;
    const ts = new Date(isoString).getTime();
    if (!Number.isFinite(ts)) return 0;
    const diffMs = Date.now() - ts;
    return Math.max(0, Math.floor(diffMs / 60000));
}

function getTokenPax(token: WaitingToken | ServingToken): number {
    if (token.pax_count && token.pax_count > 0) {
        return token.pax_count;
    }
    const cd = (token as any).custom_data;
    if (cd && typeof cd === "object") {
        const val =
            cd.pax ??
            cd.pax_count ??
            cd.no_of_pax ??
            cd.number_of_pax ??
            cd.group_size ??
            cd.party_size ??
            cd.guests;
        if (val !== undefined && val !== null) {
            const parsed = parseInt(String(val), 10);
            if (!isNaN(parsed) && parsed > 0) return parsed;
        }
    }
    return 1;
}

function formatPaperWaitDuration(isoString?: string | null): { text: string; severity: "low" | "medium" | "high" } {
    if (!isoString) return { text: "Just now", severity: "low" };
    const ts = new Date(isoString).getTime();
    if (!Number.isFinite(ts)) return { text: "Just now", severity: "low" };
    const diffMs = Date.now() - ts;
    const mins = Math.max(0, Math.floor(diffMs / 60000));

    if (mins < 1) return { text: "Just now", severity: "low" };
    if (mins < 15) return { text: `${formatMinutes(mins)} waiting`, severity: "low" };
    if (mins < 30) return { text: `${formatMinutes(mins)} waiting`, severity: "medium" };
    return { text: `${formatMinutes(mins)} waiting`, severity: "high" };
}

const AVATAR_COLOR_PALETTES = [
    "bg-indigo-600 text-white border-indigo-700/30",
    "bg-violet-600 text-white border-violet-700/30",
    "bg-teal-600 text-white border-teal-700/30",
    "bg-sky-600 text-white border-sky-700/30",
    "bg-amber-600 text-white border-amber-700/30",
    "bg-rose-600 text-white border-rose-700/30",
    "bg-emerald-600 text-white border-emerald-700/30",
    "bg-fuchsia-600 text-white border-fuchsia-700/30",
];

function getContactAvatarColor(name?: string | null): string {
    if (!name || !name.trim()) return AVATAR_COLOR_PALETTES[0];
    const trimmed = name.trim();
    let hash = 0;
    for (let i = 0; i < trimmed.length; i++) {
        hash = (hash << 5) - hash + trimmed.charCodeAt(i);
        hash |= 0;
    }
    const index = Math.abs(hash) % AVATAR_COLOR_PALETTES.length;
    return AVATAR_COLOR_PALETTES[index];
}

function getContactInitial(name?: string | null): string {
    if (!name || !name.trim()) return "G";
    return name.trim().charAt(0).toUpperCase();
}

export default function DineTableGrid({
    renderSessionHeader,
    queueId,
    tables,
    allServingTokens,
    prefix,
    onUpdate,
    isPaused = false,
    isReadOnly = false,
    waitingTokens = [],
    branchSlug,
    sharedLayout,
    canEditLayout,
    skippedTokens = [],
    removedTokens = [],
    onRecall,
    pendingSelectToken,
    onPendingSelectTokenHandled,
}: Props) {
    const preferenceKey = `dine_floor_view_v2_${branchSlug}`;
    const [viewMode, setViewMode] = useState<"3d" | "2d" | "paper">("2d");
    useEffect(() => {
        try {
            const saved = localStorage.getItem(preferenceKey);
            setViewMode(saved === "3d" ? "3d" : "2d");
        } catch {
            setViewMode("2d");
        }
    }, [preferenceKey]);

    const selectView = (view: typeof viewMode) => {
        setViewMode(view);
        try {
            localStorage.setItem(preferenceKey, view);
        } catch {}
    };

    const [loadingTable, setLoadingTable] = useState<number | null>(null);

    // Paper view states
    const [searchQuery, setSearchQuery] = useState("");
    const [paxFilter, setPaxFilter] = useState<"all" | "1-4" | "5-6" | "7-9" | "10-12" | "12-15" | "15+" | number>("all");
    const [selectedTableForToken, setSelectedTableForToken] = useState<Record<string, number>>({});
    const [seatingTokenId, setSeatingTokenId] = useState<string | null>(null);

    // Unified Table Seating & Merge Modal State (for waiting token)
    const [assignTableToken, setAssignTableToken] = useState<WaitingToken | null>(null);
    const [modalSelectedTableIds, setModalSelectedTableIds] = useState<number[]>([]);
    const [lockedBaseTableIds, setLockedBaseTableIds] = useState<number[]>([]);
    const [modalTableFilter, setModalTableFilter] = useState<"all" | "vacant" | "occupied">("vacant");
    const [modalTableSearch, setModalTableSearch] = useState("");
    const [isSubmittingSeating, setIsSubmittingSeating] = useState(false);

    // Token detail (Eye) & remove confirmation inside Dine / fullscreen 3D
    const [paperDetailToken, setPaperDetailToken] = useState<TokenDetailData | null>(null);
    const [paperTokenToRemove, setPaperTokenToRemove] = useState<{ id: string; number: number } | null>(null);
    const [isRemovingPaperToken, setIsRemovingPaperToken] = useState(false);

    const openSelectTableForToken = (token: WaitingToken) => {
        setAssignTableToken(token);
        setModalSelectedTableIds([]);
        setLockedBaseTableIds([]);
        setModalTableFilter("vacant");
        setModalTableSearch("");
    };

    const closeSelectTableModal = () => {
        setAssignTableToken(null);
        setModalSelectedTableIds([]);
        setLockedBaseTableIds([]);
    };

    useEffect(() => {
        if (!pendingSelectToken) return;
        openSelectTableForToken(pendingSelectToken);
        onPendingSelectTokenHandled?.();
    }, [pendingSelectToken, onPendingSelectTokenHandled]);

    // Target table for unified Seat Table slide-over drawer
    const [assigningTargetTable, setAssigningTargetTable] = useState<EnhancedTableConfig | null>(null);
    const [assignDrawerInitialTab, setAssignDrawerInitialTab] = useState<"auto" | SeatDrawerTab>("auto");

    // Capacity, Zone & Name edit modal state
    const [editingCapacityTable, setEditingCapacityTable] = useState<{ id: number; name: string; capacity: number; section?: string } | null>(null);
    const [newTableNameInput, setNewTableNameInput] = useState<string>("");
    const [newCapacityInput, setNewCapacityInput] = useState<number>(4);
    const [newSectionInput, setNewSectionInput] = useState<string>("Main Dining");
    const [isSavingCapacity, setIsSavingCapacity] = useState(false);
    const [focusFieldOnEdit, setFocusFieldOnEdit] = useState<"name" | "capacity" | "section">("name");
    const tableNameInputRef = useRef<HTMLInputElement>(null);
    const capacityInputRef = useRef<HTMLInputElement>(null);
    const zoneOptionsRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (editingCapacityTable) {
            const timer = setTimeout(() => {
                if (focusFieldOnEdit === "name") {
                    tableNameInputRef.current?.focus();
                    tableNameInputRef.current?.select();
                } else if (focusFieldOnEdit === "capacity") {
                    capacityInputRef.current?.focus();
                    capacityInputRef.current?.select();
                } else {
                    const options = zoneOptionsRef.current;
                    (options?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]') ??
                        options?.querySelector("button") ??
                        tableNameInputRef.current)?.focus();
                }
            }, 60);
            return () => clearTimeout(timer);
        }
    }, [editingCapacityTable, focusFieldOnEdit]);

    // Custom user dining zones persisted in localStorage
    const [customZones, setCustomZones] = useState<string[]>(() => {
        if (typeof window !== "undefined") {
            try {
                const saved = localStorage.getItem(`dining_custom_zones_${queueId}`);
                if (saved) {
                    const parsed = JSON.parse(saved);
                    if (Array.isArray(parsed)) return parsed;
                }
            } catch {}
        }
        return [];
    });

    useEffect(() => {
        if (typeof window !== "undefined" && queueId) {
            try {
                const saved = localStorage.getItem(`dining_custom_zones_${queueId}`);
                if (saved) {
                    const parsed = JSON.parse(saved);
                    if (Array.isArray(parsed)) {
                        setCustomZones(parsed);
                        return;
                    }
                }
            } catch {}
            setCustomZones([]);
        }
    }, [queueId]);

    const layoutSyncSignature = (layout: RestaurantLayout | null | undefined) => {
        if (!layout) return "";
        return JSON.stringify(
            (layout.floors ?? []).map((f) => [
                f.id,
                f.name,
                (f.tables ?? [])
                    .map((t) => [t.id, t.joinedGroupId ?? null, [...(t.joinedWith ?? [])].sort((a, b) => a - b)])
                    .sort((a, b) => Number(a[0]) - Number(b[0])),
            ])
        );
    };

    const [pendingZoneLayout, setPendingZoneLayout] = useState<RestaurantLayout | null>(null);
    const [savingZone, setSavingZone] = useState(false);
    const [floorSetupOpen, setFloorSetupOpen] = useState(false);
    const layoutVersion = layoutSyncSignature(sharedLayout);
    const currentLayout = pendingZoneLayout ?? sharedLayout;
    const changeZone = async (name: string, remove: boolean) => {
        const zone = name.trim();
        if (!canEditLayout || savingZone || !zone || zone.toLowerCase() === "all") return;
        const layout = currentLayout ?? readLegacyFloorLayout(queueId) ?? parseLayout(null, tables);
        const floor = layout.floors.find(
            (entry) => entry.id.toLowerCase() === zone.toLowerCase() || entry.name.toLowerCase() === zone.toLowerCase()
        );
        if (remove && (floor?.tables.length || layout.floors.length <= 1)) return;
        if (
            !remove &&
            (availableSections.some((section) => section.toLowerCase() === zone.toLowerCase()) ||
                layout.floors.some((entry) => entry.name.toLowerCase() === zone.toLowerCase()))
        ) {
            toast.info(`Zone "${zone}" already exists`);
            return;
        }
        if (remove && !floor) {
            const updated = customZones.filter((section) => section.toLowerCase() !== zone.toLowerCase());
            setCustomZones(updated);
            try { localStorage.setItem(`dining_custom_zones_${queueId}`, JSON.stringify(updated)); } catch {}
            if (selectedSection === zone) setSelectedSection("all");
            return;
        }
        const newZoneId = generateFloorId(zone, layout.floors.map((entry) => entry.id));
        const next = {
            ...layout,
            floors: remove ? layout.floors.filter((entry) => entry !== floor) : [...layout.floors, createEmptyFloor(newZoneId, zone)],
        };
        setSavingZone(true);
        try {
            const updated = await api.updateQueue(queueId, { floor_layout: next });
            setPendingZoneLayout(updated.floor_layout ?? next);
            setSelectedSection(remove ? "all" : newZoneId);
            onUpdate();
        } catch {
            toast.error(remove ? "Could not remove the zone" : "Could not add the zone");
        } finally {
            setSavingZone(false);
        }
    };

    useEffect(() => {
        if (!pendingZoneLayout) return;
        if (sharedLayout && layoutSyncSignature(sharedLayout) === layoutSyncSignature(pendingZoneLayout)) {
            setPendingZoneLayout(null);
            return;
        }
        const timer = setTimeout(() => {
            setPendingZoneLayout(null);
        }, 8000);
        return () => clearTimeout(timer);
    }, [layoutVersion, pendingZoneLayout]); // eslint-disable-line react-hooks/exhaustive-deps

    // Join extra table from floor view (token is null when pre-joining two vacant neighboring tables)
    const [joinTargetTable, setJoinTargetTable] = useState<{ token: ServingToken | null; currentTableId: number; currentTableName: string } | null>(null);
    const [selectedJoinTableId, setSelectedJoinTableId] = useState<number | null>(null);
    const [isSubmittingJoin, setIsSubmittingJoin] = useState(false);

    // Free joined tables confirmation
    const [freeMergedConfirm, setFreeMergedConfirm] = useState<{ token: ServingToken; clickedTableId: number; clickedTableName: string; tableIds: number[] } | null>(null);
    // Free shared table party picker (when multiple separate parties share one table)
    const [freeSharedConfirm, setFreeSharedConfirm] = useState<{ tableId: number; tableName: string; tokens: ServingToken[] } | null>(null);
    // Payment status party picker (who paid the bill on a shared table)
    const [paymentPickerModal, setPaymentPickerModal] = useState<{ tableId: number; tableName: string; tokens: ServingToken[] } | null>(null);
    // Unpaid bill warning popup (prevents freeing a table/party before bill is marked Paid)
    const [unpaidWarningModal, setUnpaidWarningModal] = useState<{ tableId: number; tableName: string; unpaidTokens: ServingToken[]; groupTableIds: number[] } | null>(null);
    // Extra-chair / tight-booth confirmation popup (Idea 1 — no hard block on vacant tables)
    const [extraChairConfirm, setExtraChairConfirm] = useState<{
        token: WaitingToken | null;
        walkInPayload?: QuickWalkInPayload | null;
        tableIds: number[];
        tableName: string;
        baseCapacity: number;
        partyPax: number;
        isBooth: boolean;
        preJoinedGroup?: JoinedTableGroup | null;
    } | null>(null);
    const [isConfirmingExtraChairs, setIsConfirmingExtraChairs] = useState(false);

    // Booth/sofa manual "Mark Bench Full" lock (persisted locally per queueId; auto-clears when freed)
    const [benchFullTableIds, setBenchFullTableIds] = useState<Set<number>>(() => {
        if (typeof window !== "undefined" && queueId) {
            try {
                const raw = localStorage.getItem(`dine_bench_full_${queueId}`);
                if (raw) {
                    const parsed = JSON.parse(raw);
                    if (Array.isArray(parsed)) {
                        return new Set(parsed.filter((v) => typeof v === "number" && Number.isFinite(v)));
                    }
                }
            } catch {}
        }
        return new Set();
    });
    const loadedBenchQueueIdRef = useRef<string>(queueId);
    useEffect(() => {
        loadedBenchQueueIdRef.current = queueId;
        if (typeof window !== "undefined" && queueId) {
            try {
                const raw = localStorage.getItem(`dine_bench_full_${queueId}`);
                if (raw) {
                    const parsed = JSON.parse(raw);
                    if (Array.isArray(parsed)) {
                        setBenchFullTableIds(new Set(parsed.filter((v) => typeof v === "number" && Number.isFinite(v))));
                        return;
                    }
                }
            } catch {}
            setBenchFullTableIds(new Set());
        }
    }, [queueId]);
    const persistBenchFullIds = (next: Set<number>) => {
        setBenchFullTableIds(next);
        try {
            localStorage.setItem(`dine_bench_full_${queueId}`, JSON.stringify(Array.from(next)));
        } catch {}
    };
    const [updatingPaymentTokenIds, setUpdatingPaymentTokenIds] = useState<Set<string>>(() => new Set());
    const setPaymentTokenBusy = (tokenKey: string, busy: boolean) => {
        setUpdatingPaymentTokenIds((prev) => {
            const next = new Set(prev);
            if (busy) next.add(tokenKey);
            else next.delete(tokenKey);
            return next;
        });
    };

    // Host Stand & Lifecycle Enhancement States
    const [isWaitlistOpen, setIsWaitlistOpen] = useState(false);
    const [isWaitlistDockOpen, setIsWaitlistDockOpen] = useState(false);
    const waitlistDockId = useId();
    const waitlistToggleRef = useRef<HTMLButtonElement>(null);
    const [detailTableId, setDetailTableId] = useState<number | null>(null);
    const [isWalkInModalOpen, setIsWalkInModalOpen] = useState(false);
    const [walkInTargetTableId, setWalkInTargetTableId] = useState<number | null>(null);
    const [walkInError, setWalkInError] = useState<string | null>(null);
    const [activeStatusFilter, setActiveStatusFilter] = useState<TableLifecycleStatus | "all" | "unpaid">("all");
    const [localTableStatuses, setTableStatusOverrides] = useState<Record<number, TableLifecycleStatus>>({});
    const tableStatusOverrides = useMemo(() => {
        const statuses: Record<number, TableLifecycleStatus> = {};
        for (const table of tables) {
            const status = resolveTableStatus({ ...table, status: localTableStatuses[table.id] ?? (table as EnhancedTableConfig).status });
            if (status === "held" || status === "blocked") statuses[table.id] = status;
        }
        return { ...localTableStatuses, ...statuses };
    }, [tables, localTableStatuses]);
    const [isSubmittingWalkIn, setIsSubmittingWalkIn] = useState(false);
    const [isMounted, setIsMounted] = useState(false);

    useEffect(() => {
        setIsMounted(true);
    }, []);

    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key !== "Escape" || paymentPickerModal) return;
            if (isSubmittingSeating || isSubmittingWalkIn || isSubmittingJoin || isSavingCapacity || isConfirmingExtraChairs || loadingTable !== null || updatingPaymentTokenIds.size > 0) {
                return;
            }
            if (extraChairConfirm) { setExtraChairConfirm(null); }
            else if (unpaidWarningModal) { setUnpaidWarningModal(null); }
            else if (freeSharedConfirm) { setFreeSharedConfirm(null); }
            else if (freeMergedConfirm) { setFreeMergedConfirm(null); }
            else if (joinTargetTable) { setJoinTargetTable(null); setSelectedJoinTableId(null); }
            else if (editingCapacityTable) { setEditingCapacityTable(null); }
            else if (assignTableToken) { closeSelectTableModal(); }
            else if (assigningTargetTable) { setAssigningTargetTable(null); setWalkInError(null); }
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [assignTableToken, joinTargetTable, editingCapacityTable, freeMergedConfirm, freeSharedConfirm, paymentPickerModal, unpaidWarningModal, extraChairConfirm, assigningTargetTable, isSubmittingSeating, isSubmittingWalkIn, isSubmittingJoin, isSavingCapacity, isConfirmingExtraChairs, loadingTable, updatingPaymentTokenIds]);

    // Helper: Return all active table IDs for a serving token (assigned_line + shared_lines)
    const getTokenAllActiveTables = (token: ServingToken): number[] => {
        const completed = token.completed_lines ?? [];
        const list: number[] = [];
        if (token.assigned_line !== null && token.assigned_line !== undefined && !completed.includes(token.assigned_line)) {
            list.push(token.assigned_line);
        }
        for (const sl of (token.shared_lines ?? [])) {
            if (!completed.includes(sl) && !list.includes(sl)) {
                list.push(sl);
            }
        }
        return list;
    };

    // Map table_id -> list of serving tokens currently at this table (supports shared tables & merged tables)
    const tableTokensMap = useMemo(() => {
        const map = new Map<number, ServingToken[]>();
        for (const t of allServingTokens) {
            const key = getTokenKey(t);
            const completed = t.completed_lines ?? [];
            if (t.assigned_line !== null && t.assigned_line !== undefined && !completed.includes(t.assigned_line)) {
                const list = map.get(t.assigned_line) || [];
                if (!list.some(x => getTokenKey(x) === key)) {
                    list.push(t);
                }
                map.set(t.assigned_line, list);
            }
            for (const sl of (t.shared_lines ?? [])) {
                if (!completed.includes(sl)) {
                    const list = map.get(sl) || [];
                    if (!list.some(x => getTokenKey(x) === key)) {
                        list.push(t);
                    }
                    map.set(sl, list);
                }
            }
        }
        return map;
    }, [allServingTokens]);

    // Backward-compatible primary token map (returns first active token at the table)
    const tableMap = useMemo(() => {
        const map = new Map<number, ServingToken>();
        for (const [tblId, tokens] of tableTokensMap.entries()) {
            if (tokens.length > 0) {
                map.set(tblId, tokens[0]);
            }
        }
        return map;
    }, [tableTokensMap]);

    const preJoinedGroups = useMemo(
        () => getPreJoinedGroups(currentLayout?.floors ?? [], tables),
        [currentLayout, tables]
    );

    // Helper: lookup table shape from floor layout (falls back to table_config shape)
    const getTableShape = (tableId: number): "square" | "round" | "booth" | "banquet" | undefined => {
        for (const fl of currentLayout?.floors ?? []) {
            const ft = fl.tables.find((x) => x.id === tableId);
            if (ft) return ft.shape;
        }
        return tables.find((t) => t.id === tableId)?.shape;
    };

    // Helper: get full occupancy stats for any single table or joined table group
    const getTableOccupancy = (tableId: number, capacity: number) => {
        return resolveJoinedGroupStats(
            tableId,
            capacity,
            tables,
            tableTokensMap,
            preJoinedGroups,
            benchFullTableIds
        );
    };

    // Auto-clear bench-full locks whenever a booth/table becomes vacant (on free or WS refresh)
    useEffect(() => {
        if (loadedBenchQueueIdRef.current !== queueId || benchFullTableIds.size === 0) return;
        let changed = false;
        const next = new Set<number>();
        for (const id of benchFullTableIds) {
            const tbl = tables.find((t) => t.id === id);
            if (!tbl) {
                changed = true;
                continue;
            }
            const occ = resolveJoinedGroupStats(id, tbl.capacity, tables, tableTokensMap, preJoinedGroups);
            if (occ.isVacant) {
                changed = true;
            } else {
                next.add(id);
            }
        }
        if (changed) {
            persistBenchFullIds(next);
        }
    }, [tables, tableTokensMap, preJoinedGroups]); // eslint-disable-line react-hooks/exhaustive-deps

    const handleToggleBenchFull = (tableId: number) => {
        if (isReadOnly) return;
        const tbl = tables.find((t) => t.id === tableId);
        const occ = resolveJoinedGroupStats(tableId, tbl?.capacity ?? 0, tables, tableTokensMap, preJoinedGroups);
        const groupIds = occ.groupTableIds;
        const isCurrentlyLocked = groupIds.some((id) => benchFullTableIds.has(id));
        const next = new Set(benchFullTableIds);
        if (isCurrentlyLocked) {
            for (const id of groupIds) next.delete(id);
            toast.success(`${tbl?.name || `Table ${tableId}`} reopened for bench sharing`);
        } else {
            for (const id of groupIds) next.add(id);
            toast.success(`${tbl?.name || `Table ${tableId}`} marked Bench Full — no more sharing suggestions`);
        }
        persistBenchFullIds(next);
    };

    // Vacant tables (0 occupants across table or its joined group)
    const vacantTables = useMemo(() => {
        return tables.filter(t => {
            const occ = getTableOccupancy(t.id, t.capacity);
            return resolveTableStatus({ ...t, status: tableStatusOverrides[t.id] }, occ.tokens) === "available";
        });
    }, [tables, tableTokensMap, tableStatusOverrides, preJoinedGroups, benchFullTableIds]);

    // Tables that have at least 1 spare seat (vacant + partially occupied, respecting bench-full locks)
    const availableTables = useMemo(() => {
        return tables.filter(t => {
            const occ = getTableOccupancy(t.id, t.capacity);
            return occ.isVacant || occ.spareSeats > 0;
        });
    }, [tables, tableTokensMap, preJoinedGroups, benchFullTableIds]);

    const [selectedSection, setSelectedSection] = useState<string>("all");

    // Available sections from tables, custom zones, and stored multi-floor layout (case-insensitive dedup)
    const availableSections = useMemo(() => {
        const seen = new Map<string, string>();
        const add = (raw?: string | null) => {
            const val = raw?.trim();
            if (!val) return;
            const key = val.toLowerCase();
            if (!seen.has(key)) seen.set(key, val);
        };
        for (const t of tables) add(t.section);
        for (const z of customZones) add(z);
        for (const floor of currentLayout?.floors ?? []) {
            if (floor.id !== "ground") add(floor.id);
        }
        const hasUnassigned = tables.some((t) => !t.section || !t.section.trim());
        if (seen.size === 0 || hasUnassigned) {
            add("Main Dining");
        }
        return Array.from(seen.values());
    }, [tables, customZones, currentLayout]);

    const section = availableSections.some((item) => item.toLowerCase() === selectedSection.toLowerCase())
        ? selectedSection : "all";

    // Expanded token map including pre-joined sibling peers so 2D/3D/Waitlist/Bars stay in sync
    const occupancyTokensMap = useMemo(() => {
        const map = new Map<number, ServingToken[]>();
        for (const t of tables) {
            map.set(t.id, resolveJoinedGroupStats(t.id, t.capacity, tables, tableTokensMap, preJoinedGroups).tokens);
        }
        return map;
    }, [tables, tableTokensMap, preJoinedGroups]);

    const enhancedTables = useMemo<EnhancedTableConfig[]>(() => {
        return tables.map(t => {
            const override = tableStatusOverrides[t.id];
            const occ = getTableOccupancy(t.id, t.capacity);
            const status = resolveTableStatus({ ...t, status: override }, occ.tokens);
            return {
                ...t,
                status,
                seatedPax: occ.seatedPax,
                spareSeats: occ.spareSeats,
            };
        });
    }, [tables, tableStatusOverrides, tableTokensMap, preJoinedGroups, benchFullTableIds]);

    const matcher = useSmartSeatingMatcher(enhancedTables, waitingTokens, occupancyTokensMap);

    const filteredTables = useMemo(() => {
        let result = enhancedTables;
        if (section !== "all") {
            result = result.filter(t => {
                const sec = t.section && t.section.trim() ? t.section.trim() : "Main Dining";
                return sec.toLowerCase() === section.toLowerCase();
            });
        }
        if (activeStatusFilter === "unpaid") {
            result = result.filter(t => {
                const tokens = occupancyTokensMap.get(t.id) || [];
                return tokens.some(tok => tok.payment_status === "unpaid");
            });
        } else if (activeStatusFilter !== "all") {
            result = result.filter(t => {
                const tokens = occupancyTokensMap.get(t.id) || [];
                const st = resolveTableStatus(t, tokens);
                return st === activeStatusFilter;
            });
        }
        return result;
    }, [enhancedTables, section, activeStatusFilter, occupancyTokensMap]);

    const displayZones = useMemo(() => {
        if (section !== "all") {
            return [section];
        }
        const zones = [...availableSections];
        zones.sort((a, b) => {
            if (a.toLowerCase() === "main dining") return -1;
            if (b.toLowerCase() === "main dining") return 1;
            return a.localeCompare(b);
        });
        return zones;
    }, [section, availableSections]);

    // Pax counts for filter buttons
    const paxStats = useMemo(() => {
        let p1_4 = 0;
        let p5_6 = 0;
        let p7_9 = 0;
        let p10_12 = 0;
        let p12_15 = 0;
        let p15plus = 0;
        const exactCounts: Record<number, number> = {};

        for (const t of waitingTokens) {
            const p = getTokenPax(t);
            if (p >= 1 && p <= 4) p1_4++;
            if (p >= 5 && p <= 6) p5_6++;
            if (p >= 7 && p <= 9) p7_9++;
            if (p >= 10 && p <= 12) p10_12++;
            if (p >= 12 && p <= 15) p12_15++;
            if (p >= 15) p15plus++;

            exactCounts[p] = (exactCounts[p] || 0) + 1;
        }

        return { p1_4, p5_6, p7_9, p10_12, p12_15, p15plus, exactCounts };
    }, [waitingTokens]);

    // Filtered waiting tokens in Paper View
    const filteredWaitingTokens = useMemo(() => {
        return waitingTokens.filter(t => {
            const pax = getTokenPax(t);

            // Pax filter
            if (paxFilter === "1-4" && (pax < 1 || pax > 4)) return false;
            if (paxFilter === "5-6" && (pax < 5 || pax > 6)) return false;
            if (paxFilter === "7-9" && (pax < 7 || pax > 9)) return false;
            if (paxFilter === "10-12" && (pax < 10 || pax > 12)) return false;
            if (paxFilter === "12-15" && (pax < 12 || pax > 15)) return false;
            if (paxFilter === "15+" && pax < 15) return false;
            if (typeof paxFilter === "number" && pax !== paxFilter) return false;

            // Search query
            if (searchQuery.trim()) {
                const q = searchQuery.toLowerCase().trim();
                const numMatch = `${prefix}${t.token_number}`.toLowerCase().includes(q) || String(t.token_number).includes(q);
                const nameMatch = (t.customer_name || "").toLowerCase().includes(q);
                const phoneMatch = (t.customer_phone || "").includes(q);
                if (!numMatch && !nameMatch && !phoneMatch) return false;
            }

            return true;
        });
    }, [waitingTokens, paxFilter, searchQuery, prefix]);

    // Call / Seat next customer to this table (prioritizing best capacity or remaining spare seats fit)
    const seatNextToTable = async (tableId: number, tableCapacity: number, preJoinedGroup?: JoinedTableGroup | null) => {
        if (isReadOnly || isPaused) return;
        const override = tableStatusOverrides[tableId];
        if (override === "blocked" || override === "held") {
            const label = tables.find(t => t.id === tableId)?.name || `Table ${tableId}`;
            toast.error(`${label} is currently ${override} and cannot seat guests.`);
            return;
        }
        const tbl = tables.find(t => t.id === tableId);
        const occ = getTableOccupancy(tableId, tbl?.capacity ?? tableCapacity);
        const isGroupPreJoined = Boolean(preJoinedGroup && preJoinedGroup.tableIds.includes(tableId));
        const effectiveCapacity = isGroupPreJoined && preJoinedGroup
            ? preJoinedGroup.totalCapacity
            : occ.isVacant
                ? occ.groupCapacity
                : occ.spareSeats;
        if (effectiveCapacity <= 0) {
            toast.error(`${tbl?.name || `Table ${tableId}`} has no spare seats available.`);
            return;
        }
        setLoadingTable(tableId);
        try {
            const fittingMatches = waitingTokens
                .filter(w => getTokenPax(w) <= effectiveCapacity)
                .sort((a, b) => {
                    const diff = getTokenPax(b) - getTokenPax(a);
                    if (diff !== 0) return diff;
                    const ta = new Date(a.created_at || 0).getTime();
                    const tb = new Date(b.created_at || 0).getTime();
                    return (Number.isFinite(ta) ? ta : 0) - (Number.isFinite(tb) ? tb : 0);
                });
            const match = fittingMatches[0];
            if (match) {
                if (isGroupPreJoined && preJoinedGroup && preJoinedGroup.tableIds.length >= 2) {
                    await handleSeatWaitingToken(match, preJoinedGroup.tableIds[0], preJoinedGroup);
                    return;
                }
                await api.serveSpecificToken(queueId, match.token_number, tableId);
                setTableStatusOverrides(prev => {
                    const copy = { ...prev };
                    delete copy[tableId];
                    return copy;
                });
                toast.success(`Seated Party #${prefix}${match.token_number} (${getTokenPax(match)}p) at ${tbl?.name || `Table ${tableId}`}`);
                onUpdate();
            } else if (waitingTokens.length > 0) {
                toast.info(`No waiting party fits ${effectiveCapacity} seat${effectiveCapacity === 1 ? "" : "s"} at ${tbl?.name || `Table ${tableId}`}. Join neighboring tables or pick manually.`);
            } else {
                toast.info("No waiting parties in queue right now.");
            }
        } catch (err: unknown) {
            const msg = err instanceof ApiError ? err.detail : `Failed to seat customer at Table ${tableId}`;
            toast.error(msg);
        } finally {
            setLoadingTable(null);
        }
    };

    // Sync updated payment_status into any currently open free/payment/warning modals
    const syncTokenPaymentInModals = (tokenId: string, nextStatus: "pending" | "unpaid" | "paid") => {
        setPaymentPickerModal((prev) =>
            prev
                ? {
                      ...prev,
                      tokens: prev.tokens.map((item) =>
                          item.id === tokenId ? { ...item, payment_status: nextStatus } : item
                      ),
                  }
                : null
        );
        setFreeSharedConfirm((prev) =>
            prev
                ? {
                      ...prev,
                      tokens: prev.tokens.map((item) =>
                          item.id === tokenId ? { ...item, payment_status: nextStatus } : item
                      ),
                  }
                : null
        );
        setUnpaidWarningModal((prev) =>
            prev
                ? {
                      ...prev,
                      unpaidTokens: prev.unpaidTokens.map((item) =>
                          item.id === tokenId ? { ...item, payment_status: nextStatus } : item
                      ),
                  }
                : null
        );
    };

    const getUnpaidTokens = (tokens: ServingToken[]) =>
        tokens.filter((tok) => tok.payment_status !== "paid");

    // Free / Clear Table (Bill must be Paid first)
    const freeSingleTable = async (tableId: number, tableName: string): Promise<boolean> => {
        if (isReadOnly) return false;
        const tbl = tables.find(t => t.id === tableId);
        const occ = getTableOccupancy(tableId, tbl?.capacity ?? 0);
        const unpaidTokens = getUnpaidTokens(occ.tokens);
        if (unpaidTokens.length > 0) {
            setUnpaidWarningModal({ tableId, tableName, unpaidTokens, groupTableIds: occ.groupTableIds });
            return false;
        }
        setLoadingTable(tableId);
        try {
            await api.clearLine(queueId, tableId);
            setTableStatusOverrides(prev => {
                const copy = { ...prev };
                delete copy[tableId];
                return copy;
            });
            toast.success(`${tableName} cleared & marked Available`);
            onUpdate();
            return true;
        } catch (err: unknown) {
            const msg = err instanceof ApiError ? err.detail : `Failed to clear ${tableName}`;
            toast.error(msg);
            return false;
        } finally {
            setLoadingTable(null);
        }
    };

    const freeAllJoinedTables = async (tableIds: number[]): Promise<boolean> => {
        if (isReadOnly) return false;
        const uniqueIds = Array.from(new Set(tableIds));
        const seen = new Set<string>();
        const groupTokens: ServingToken[] = [];
        for (const id of uniqueIds) {
            const tbl = tables.find(t => t.id === id);
            const occ = getTableOccupancy(id, tbl?.capacity ?? 0);
            for (const tok of occ.tokens) {
                const k = getTokenKey(tok);
                if (!seen.has(k)) {
                    seen.add(k);
                    groupTokens.push(tok);
                }
            }
        }
        const unpaidTokens = getUnpaidTokens(groupTokens);
        if (unpaidTokens.length > 0) {
            const names = uniqueIds.map(id => tables.find(t => t.id === id)?.name || `T${id}`).join(" + ");
            setFreeMergedConfirm(null);
            setUnpaidWarningModal({ tableId: uniqueIds[0], tableName: names, unpaidTokens, groupTableIds: uniqueIds });
            return false;
        }
        setLoadingTable(uniqueIds[0]);
        try {
            const results = await Promise.allSettled(uniqueIds.map(id => api.clearLine(queueId, id)));
            const succeededIds: number[] = [];
            let firstError: string | null = null;
            results.forEach((res, idx) => {
                if (res.status === "fulfilled") {
                    succeededIds.push(uniqueIds[idx]);
                } else if (!firstError) {
                    firstError = res.reason instanceof ApiError ? res.reason.detail : "Failed to clear joined tables";
                }
            });
            if (succeededIds.length > 0) {
                setTableStatusOverrides(prev => {
                    const copy = { ...prev };
                    for (const id of succeededIds) {
                        delete copy[id];
                    }
                    return copy;
                });
                onUpdate();
            }
            if (succeededIds.length === uniqueIds.length) {
                const names = uniqueIds.map(id => tables.find(t => t.id === id)?.name || `T${id}`).join(" + ");
                toast.success(`Cleared joined tables [${names}]`);
                setFreeMergedConfirm(null);
                return true;
            }
            toast.error(
                succeededIds.length > 0
                    ? `Cleared ${succeededIds.length}/${uniqueIds.length} joined tables. ${firstError ?? ""}`
                    : (firstError ?? "Failed to clear joined tables")
            );
            return false;
        } finally {
            setLoadingTable(null);
        }
    };

    // Free an individual party on a shared/joined table (Bill must be Paid first)
    const handleFreeSingleParty = async (token: ServingToken, tableId: number, tableName: string): Promise<boolean> => {
        if (isReadOnly) return false;
        const tbl = tables.find(t => t.id === tableId);
        const occ = getTableOccupancy(tableId, tbl?.capacity ?? 0);
        if (token.payment_status !== "paid") {
            setUnpaidWarningModal({
                tableId,
                tableName,
                unpaidTokens: [token],
                groupTableIds: occ.groupTableIds,
            });
            return false;
        }
        setLoadingTable(tableId);
        try {
            if (token.id) {
                await api.completeToken(token.id);
            } else if (occ.tokens.length <= 1) {
                await api.clearLine(queueId, tableId);
            } else {
                toast.error(`Cannot individually complete Party #${prefix}${token.token_number} without a token ID.`);
                return false;
            }
            const remainingTokens = occ.tokens.filter((item) => getTokenKey(item) !== getTokenKey(token));
            const remainingHasBill = remainingTokens.some(
                (item) => item.payment_status === "unpaid" || item.payment_status === "paid"
            );
            if (remainingTokens.length === 0 || !remainingHasBill) {
                setTableStatusOverrides(prev => {
                    const copy = { ...prev };
                    for (const id of occ.groupTableIds) {
                        delete copy[id];
                    }
                    return copy;
                });
            }
            toast.success(`Completed Party #${prefix}${token.token_number} at ${tableName}`);
            onUpdate();
            return true;
        } catch (err: unknown) {
            const msg = err instanceof ApiError ? err.detail : `Failed to complete Party #${prefix}${token.token_number}`;
            toast.error(msg);
            return false;
        } finally {
            setLoadingTable(null);
        }
    };

    const handleRequestFreeTable = (tableId: number, tableName: string) => {
        if (isReadOnly || loadingTable !== null) return;
        const tbl = tables.find(t => t.id === tableId);
        const occ = getTableOccupancy(tableId, tbl?.capacity ?? 0);
        const tokens = occ.tokens;
        if (tokens.some((token) => updatingPaymentTokenIds.has(getTokenKey(token)))) return;
        if (tokens.length === 0) {
            void freeSingleTable(tableId, tableName);
            return;
        }
        // If multiple separate parties share this table or joined group, let staff choose which party is leaving
        if (tokens.length > 1) {
            setFreeSharedConfirm({ tableId, tableName, tokens });
            return;
        }
        // Single party (normal or joined): block if bill is not marked Paid yet
        const unpaidTokens = getUnpaidTokens(tokens);
        if (unpaidTokens.length > 0) {
            const label = occ.groupTableIds.length > 1
                ? occ.groupTableIds.map(id => tables.find(t => t.id === id)?.name || `T${id}`).join(" + ")
                : tableName;
            setUnpaidWarningModal({ tableId, tableName: label, unpaidTokens, groupTableIds: occ.groupTableIds });
            return;
        }
        // If any token spans multiple tables (merged table), ask for merged clear confirmation
        const mergedToken = tokens.find(t => getTokenAllActiveTables(t).length > 1);
        if (mergedToken) {
            const activeLines = getTokenAllActiveTables(mergedToken);
            setFreeMergedConfirm({ token: mergedToken, clickedTableId: tableId, clickedTableName: tableName, tableIds: activeLines });
            return;
        }
        void freeSingleTable(tableId, tableName);
    };

    const getClearTableLabel = (tokens: ServingToken[]) => {
        if (tokens.length > 1) return "Clear parties";
        if (tokens.some((token) => getTokenAllActiveTables(token).length > 1)) return "Clear joined tables";
        return "Clear table";
    };

    // Unified Seating Handler (Seats single table OR merges multiple tables)
    const handleConfirmUnifiedSeating = async () => {
        if (!assignTableToken || modalSelectedTableIds.length === 0 || isReadOnly || isPaused || isSubmittingSeating) return;
        const token = assignTableToken;
        const selectedIds = Array.from(new Set(modalSelectedTableIds));
        const partyPax = getTokenPax(token);

        let allVacant = true;
        for (const id of selectedIds) {
            const tbl = tables.find(t => t.id === id);
            const ov = tableStatusOverrides[id];
            const label = tbl?.name || `Table ${id}`;
            if (ov === "blocked" || ov === "held") {
                toast.error(`${label} is currently ${ov} and cannot seat guests.`);
                return;
            }
            const occ = getTableOccupancy(id, tbl?.capacity ?? 0);
            if (!occ.isVacant) allVacant = false;
            if (selectedIds.length > 1 && !occ.isVacant) {
                toast.error(`${label} is no longer vacant for multi-table joining.`);
                return;
            }
            if (selectedIds.length === 1 && !occ.isVacant && partyPax > occ.spareSeats) {
                if (occ.isBenchFull) {
                    toast.error(`${label} bench is marked Full and cannot seat additional guests.`);
                    return;
                }
                const isGroup = occ.groupTableIds.length > 1;
                const grpName = isGroup
                    ? occ.groupTableIds.map((id) => tables.find((t) => t.id === id)?.name || `T${id}`).join(" + ")
                    : label;
                const isBooth = !isGroup && getTableShape(selectedIds[0]) === "booth";
                setExtraChairConfirm({
                    token,
                    tableIds: occ.groupTableIds,
                    tableName: grpName,
                    baseCapacity: occ.spareSeats,
                    partyPax,
                    isBooth,
                    preJoinedGroup: isGroup
                        ? preJoinedGroups.find((g) => g.tableIds.includes(selectedIds[0])) ?? null
                        : null,
                });
                return;
            }
        }
        if (selectedIds.length === 1 && allVacant) {
            const singleTbl = tables.find(t => t.id === selectedIds[0]);
            const singleOcc = getTableOccupancy(selectedIds[0], singleTbl?.capacity ?? 0);
            if (partyPax > singleOcc.groupCapacity) {
                const isGroup = singleOcc.groupTableIds.length > 1;
                const grpName = isGroup
                    ? singleOcc.groupTableIds.map((id) => tables.find((t) => t.id === id)?.name || `T${id}`).join(" + ")
                    : (singleTbl?.name || `Table ${selectedIds[0]}`);
                const isBooth = !isGroup && getTableShape(selectedIds[0]) === "booth";
                setExtraChairConfirm({
                    token,
                    tableIds: singleOcc.groupTableIds,
                    tableName: grpName,
                    baseCapacity: singleOcc.groupCapacity,
                    partyPax,
                    isBooth,
                    preJoinedGroup: isGroup
                        ? preJoinedGroups.find((g) => g.tableIds.includes(selectedIds[0])) ?? null
                        : null,
                });
                return;
            }
        }
        if (selectedIds.length > 1) {
            const totalCap = selectedIds.reduce((sum, id) => sum + (tables.find(t => t.id === id)?.capacity ?? 0), 0);
            if (partyPax > totalCap) {
                const grpName = selectedIds.map((id) => tables.find((t) => t.id === id)?.name || `T${id}`).join(" + ");
                setExtraChairConfirm({
                    token,
                    tableIds: selectedIds,
                    tableName: grpName,
                    baseCapacity: totalCap,
                    partyPax,
                    isBooth: false,
                    preJoinedGroup: {
                        groupId: `merge_${selectedIds.join("_")}`,
                        tableIds: selectedIds,
                        tables: [],
                        totalCapacity: totalCap,
                        floorId: "",
                    },
                });
                return;
            }
        }

        setIsSubmittingSeating(true);
        let seatedPrimary = false;
        try {
            if (selectedIds.length === 1) {
                const targetId = selectedIds[0];
                const matchingPreGroup = preJoinedGroups.find(
                    (g) => g.tableIds.includes(targetId) && g.tableIds.every((id) => vacantTables.some((vt) => vt.id === id))
                ) ?? null;
                const ok = await handleSeatWaitingToken(token, targetId, matchingPreGroup);
                if (ok) {
                    closeSelectTableModal();
                }
            } else {
                const primaryId = selectedIds[0];
                const additionalIds = selectedIds.slice(1);

                await api.serveSpecificToken(queueId, token.token_number, primaryId, true);
                seatedPrimary = true;
                for (const addId of additionalIds) {
                    await api.shareToken(queueId, token.token_number, addId);
                }

                setTableStatusOverrides(prev => {
                    const copy = { ...prev };
                    for (const id of selectedIds) {
                        delete copy[id];
                    }
                    return copy;
                });

                const names = selectedIds.map(id => tables.find(t => t.id === id)?.name || `Table ${id}`).join(" + ");
                toast.success(`Seated Party #${prefix}${token.token_number} (${partyPax}p) across joined [${names}]`);
                setAssignTableToken(null);
                setModalSelectedTableIds([]);
                setLockedBaseTableIds([]);
                onUpdate();
            }
        } catch (err: unknown) {
            if (seatedPrimary) {
                onUpdate();
                toast.error(
                    err instanceof ApiError
                        ? `Seated at primary table, but joining extra table failed: ${err.detail}`
                        : "Seated at primary table, but joining extra table failed."
                );
                setAssignTableToken(null);
                setModalSelectedTableIds([]);
            } else {
                const msg = err instanceof ApiError ? err.detail : "Failed to seat party";
                toast.error(msg);
            }
        } finally {
            setIsSubmittingSeating(false);
        }
    };

    // Join extra vacant neighboring table (works both for seated parties & pre-joining empty tables)
    const handleConfirmJoinTable = async () => {
        if (!joinTargetTable || !selectedJoinTableId || isReadOnly || isPaused || isSubmittingJoin) return;
        if (!joinTargetTable.token && !canEditLayout) {
            toast.error("You do not have permission to edit the floor layout.");
            return;
        }
        if (!vacantTables.some(vt => vt.id === selectedJoinTableId)) {
            toast.error("Selected table is no longer vacant.");
            return;
        }
        setIsSubmittingJoin(true);
        try {
            const addedName = tables.find(t => t.id === selectedJoinTableId)?.name || `Table ${selectedJoinTableId}`;
            if (joinTargetTable.token) {
                await api.shareToken(queueId, joinTargetTable.token.token_number, selectedJoinTableId);
                toast.success(`Joined ${addedName} to Party #${prefix}${joinTargetTable.token.token_number} (${joinTargetTable.currentTableName})`);
            } else {
                const pairIds = [joinTargetTable.currentTableId, selectedJoinTableId];
                const groupId = `joined_${Math.min(...pairIds)}_${Math.max(...pairIds)}`;
                const layout = currentLayout ?? readLegacyFloorLayout(queueId) ?? parseLayout(null, tables);
                const updatedTables = tables.map((t) => {
                    if (!pairIds.includes(t.id)) return t;
                    const partnerIds = pairIds.filter((id) => id !== t.id);
                    const mergedPartners = Array.from(new Set([...(t.joinedWith ?? []), ...partnerIds]));
                    return { ...t, joinedWith: mergedPartners, joinedGroupId: t.joinedGroupId || groupId };
                });
                const reconciled = reconcileTables(layout, updatedTables);
                const updatedLayout = {
                    ...reconciled,
                    floors: reconciled.floors.map((fl) => ({
                        ...fl,
                        tables: fl.tables.map((t) => {
                            if (!pairIds.includes(t.id)) return t;
                            const partnerIds = pairIds.filter((id) => id !== t.id);
                            const mergedPartners = Array.from(new Set([...(t.joinedWith ?? []), ...partnerIds]));
                            return { ...t, joinedWith: mergedPartners, joinedGroupId: t.joinedGroupId || groupId };
                        }),
                    })),
                };
                await api.updateQueue(queueId, { table_config: updatedTables, floor_layout: updatedLayout });
                setPendingZoneLayout(updatedLayout);
                toast.success(`Joined neighboring ${joinTargetTable.currentTableName} + ${addedName}`);
            }
            setJoinTargetTable(null);
            setSelectedJoinTableId(null);
            onUpdate();
        } catch (err: unknown) {
            const msg = err instanceof ApiError ? err.detail : "Failed to join table";
            toast.error(msg);
        } finally {
            setIsSubmittingJoin(false);
        }
    };

    const handleSplitJoinedGroup = async (group: JoinedTableGroup) => {
        if (!canEditLayout || isReadOnly) return;
        const hasOccupied = group.tableIds.some((id) => {
            const tbl = tables.find(t => t.id === id);
            return !getTableOccupancy(id, tbl?.capacity ?? 0).isVacant;
        });
        if (hasOccupied) {
            toast.error("Free all guests seated at this joined group before splitting tables.");
            return;
        }
        const layout = currentLayout ?? readLegacyFloorLayout(queueId) ?? parseLayout(null, tables);
        const groupIdSet = new Set(group.tableIds);
        const updatedTables = tables.map((t) =>
            groupIdSet.has(t.id) ? { ...t, joinedWith: [], joinedGroupId: null } : t
        );
        const reconciled = reconcileTables(layout, updatedTables);
        const updatedLayout = {
            ...reconciled,
            floors: reconciled.floors.map((fl) => ({
                ...fl,
                tables: fl.tables.map((t) =>
                    groupIdSet.has(t.id) ? { ...t, joinedWith: [], joinedGroupId: null } : t
                ),
            })),
        };
        try {
            await api.updateQueue(queueId, { table_config: updatedTables, floor_layout: updatedLayout });
            setPendingZoneLayout(updatedLayout);
            toast.success(`Split joined tables (${group.tableIds.map((id) => tables.find(t => t.id === id)?.name || `T${id}`).join(" + ")})`);
            onUpdate();
        } catch {
            toast.error("Failed to split joined tables");
        }
    };

    // Skip current party on table
    const skipTable = async (tableId: number) => {
        if (isReadOnly || isPaused) return;
        setLoadingTable(tableId);
        try {
            const res = await api.callNext(queueId, "skipped", tableId);
            if ("message" in res) {
                toast.info(res.message);
            } else {
                toast.success(`Skipped current and called next to Table ${tableId}`);
            }
            onUpdate();
        } catch {
            toast.error(`Failed to skip table ${tableId}`);
        } finally {
            setLoadingTable(null);
        }
    };

    // Seat specific waiting token (supports single vacant table, shared partially-occupied table/joined group, OR empty pre-joined multi-table group)
    const handleSeatWaitingToken = async (
        token: WaitingToken,
        tableId?: number,
        preJoinedGroup?: JoinedTableGroup | null,
        allowExtraChairs = false
    ) => {
        if (isReadOnly || isPaused) return false;
        if (seatingTokenId === token.id) return false;
        const partyPax = getTokenPax(token);
        const fallbackTable =
            vacantTables[0]?.id ??
            tables.find((t) => {
                const ov = tableStatusOverrides[t.id];
                if (ov === "blocked" || ov === "held") return false;
                const occ = getTableOccupancy(t.id, t.capacity);
                return occ.isVacant || occ.spareSeats >= partyPax;
            })?.id;

        const isPreJoinedAllVacant = Boolean(
            preJoinedGroup &&
            preJoinedGroup.tableIds.length >= 2 &&
            preJoinedGroup.tableIds.every((id) => {
                const tbl = tables.find((t) => t.id === id);
                const ov = tableStatusOverrides[id];
                if (ov === "blocked" || ov === "held") return false;
                return getTableOccupancy(id, tbl?.capacity ?? 0).isVacant;
            })
        );

        if (preJoinedGroup && preJoinedGroup.tableIds.length >= 2 && !isPreJoinedAllVacant && tableId == null) {
            toast.error("This joined table group is no longer completely vacant. Please pick another table.");
            return false;
        }

        const candidateId = tableId ?? selectedTableForToken[token.id] ?? preJoinedGroup?.tableIds[0] ?? fallbackTable;
        const targetIds = isPreJoinedAllVacant && preJoinedGroup
            ? preJoinedGroup.tableIds
            : candidateId != null
                ? [candidateId]
                : [];

        if (targetIds.length === 0) {
            toast.error("No table selected or available with enough seats");
            return false;
        }

        const isMultiJoinTarget = targetIds.length > 1;
        const blockingTarget = targetIds.find((id) => {
            const tbl = tables.find((t) => t.id === id);
            const occ = getTableOccupancy(id, tbl?.capacity ?? 0);
            const override = tableStatusOverrides[id];
            if (override === "blocked" || override === "held") return true;
            if (isMultiJoinTarget) return !occ.isVacant;
            return !occ.isVacant && (occ.isBenchFull || (!allowExtraChairs && occ.spareSeats < partyPax));
        });

        if (blockingTarget != null) {
            const tbl = tables.find((t) => t.id === blockingTarget);
            const occ = getTableOccupancy(blockingTarget, tbl?.capacity ?? 0);
            const label = tbl?.name || `Table ${blockingTarget}`;
            if (tableStatusOverrides[blockingTarget] === "blocked") {
                toast.error(`${label} is blocked and cannot seat guests.`);
                return false;
            } else if (tableStatusOverrides[blockingTarget] === "held") {
                toast.error(`${label} is currently on hold.`);
                return false;
            } else if (isMultiJoinTarget) {
                toast.error(`${label} is already occupied. Choose vacant tables for merged seating.`);
                return false;
            } else if (occ.isBenchFull) {
                toast.error(`${label} bench is marked Full and cannot seat additional guests.`);
                return false;
            } else {
                const isGroup = occ.groupTableIds.length > 1;
                const grpName = isGroup
                    ? occ.groupTableIds.map((id) => tables.find((t) => t.id === id)?.name || `T${id}`).join(" + ")
                    : label;
                const isBooth = !isGroup && getTableShape(blockingTarget) === "booth";
                setExtraChairConfirm({
                    token,
                    tableIds: occ.groupTableIds,
                    tableName: grpName,
                    baseCapacity: occ.spareSeats,
                    partyPax,
                    isBooth,
                    preJoinedGroup: isGroup
                        ? (preJoinedGroup ?? preJoinedGroups.find((g) => g.tableIds.includes(blockingTarget)) ?? null)
                        : null,
                });
                return false;
            }
        }

        if (isMultiJoinTarget) {
            const totalMultiCap = targetIds.reduce((sum, id) => sum + (tables.find((t) => t.id === id)?.capacity ?? 0), 0);
            if (partyPax > totalMultiCap && !allowExtraChairs) {
                const grpName = targetIds.map((id) => tables.find((t) => t.id === id)?.name || `T${id}`).join(" + ");
                setExtraChairConfirm({
                    token,
                    tableIds: targetIds,
                    tableName: grpName,
                    baseCapacity: totalMultiCap,
                    partyPax,
                    isBooth: false,
                    preJoinedGroup: preJoinedGroup ?? {
                        groupId: `merge_${targetIds.join("_")}`,
                        tableIds: targetIds,
                        tables: [],
                        totalCapacity: totalMultiCap,
                        floorId: "",
                    },
                });
                return false;
            }
        }

        const primaryId = targetIds[0];
        const primaryTbl = tables.find((t) => t.id === primaryId);
        const primaryOcc = getTableOccupancy(primaryId, primaryTbl?.capacity ?? 0);
        if (!isMultiJoinTarget && primaryOcc.isVacant && partyPax > primaryOcc.groupCapacity && !allowExtraChairs) {
            const isGroup = primaryOcc.groupTableIds.length > 1;
            const grpName = isGroup
                ? primaryOcc.groupTableIds.map((id) => tables.find((t) => t.id === id)?.name || `T${id}`).join(" + ")
                : (primaryTbl?.name || `Table ${primaryId}`);
            const isBooth = !isGroup && getTableShape(primaryId) === "booth";
            setExtraChairConfirm({
                token,
                tableIds: primaryOcc.groupTableIds,
                tableName: grpName,
                baseCapacity: primaryOcc.groupCapacity,
                partyPax,
                isBooth,
                preJoinedGroup: isGroup
                    ? (preJoinedGroup ?? preJoinedGroups.find((g) => g.tableIds.includes(primaryId)) ?? null)
                    : null,
            });
            return false;
        }
        const wasSharedBefore = !isMultiJoinTarget && primaryOcc.tokens.length > 0;

        setSeatingTokenId(token.id);
        let servedPrimary = false;
        try {
            await api.serveSpecificToken(queueId, token.token_number, primaryId, allowExtraChairs || isMultiJoinTarget);
            servedPrimary = true;
            for (const extraId of targetIds.slice(1)) {
                await api.shareToken(queueId, token.token_number, extraId);
            }
            setTableStatusOverrides(prev => {
                const copy = { ...prev };
                for (const id of targetIds) {
                    delete copy[id];
                }
                return copy;
            });
            const label = targetIds.length > 1
                ? targetIds.map(id => tables.find(t => t.id === id)?.name || `T${id}`).join(" + ")
                : (tables.find(t => t.id === primaryId)?.name || `Table ${primaryId}`);
            toast.success(
                wasSharedBefore
                    ? `Shared ${label} — seated #${prefix}${token.token_number} (${token.customer_name || "Guest"}, ${partyPax}p) alongside existing guests`
                    : `Seated #${prefix}${token.token_number} (${token.customer_name || "Guest"}) at ${label}`
            );
            onUpdate();
            return true;
        } catch (err: unknown) {
            if (servedPrimary) {
                onUpdate();
                toast.error(
                    err instanceof ApiError
                        ? `Seated at primary table, but joining extra table failed: ${err.detail}`
                        : "Seated at primary table, but joining extra table failed."
                );
                return false;
            }
            const msg = err instanceof ApiError ? err.detail : `Failed to seat customer at Table ${targetIds[0]}`;
            toast.error(msg);
            return false;
        } finally {
            setSeatingTokenId(null);
        }
    };

    // Open inline capacity, zone & name edit modal
    const handleOpenCapacityEdit = (
        tbl: TableConfig,
        e: React.MouseEvent,
        focusField: "name" | "capacity" | "section" = "name"
    ) => {
        e.stopPropagation();
        if (!canEditLayout) return;
        setEditingCapacityTable({
            id: tbl.id,
            name: tbl.name || `Table ${tbl.id}`,
            capacity: tbl.capacity,
            section: tbl.section || "Main Dining",
        });
        setNewTableNameInput(tbl.name || `Table ${tbl.id}`);
        setNewCapacityInput(tbl.capacity);
        setNewSectionInput(tbl.section || "Main Dining");
        setFocusFieldOnEdit(focusField);
    };

    // Save updated table name, capacity & zone
    const handleSaveCapacity = async () => {
        if (!editingCapacityTable || !canEditLayout || isReadOnly || isSavingCapacity) return;
        const trimmedName = newTableNameInput.trim();
        if (!trimmedName) {
            toast.error("Please enter a valid table name");
            return;
        }

        const capacityVal = Number(newCapacityInput);
        if (!Number.isInteger(capacityVal) || capacityVal < 1 || capacityVal > 50) {
            toast.error("Please enter a valid whole chair count between 1 and 50");
            return;
        }

        setIsSavingCapacity(true);
        try {
            const updatedTables = tables.map(t =>
                t.id === editingCapacityTable.id
                    ? {
                        ...t,
                        name: trimmedName,
                        capacity: capacityVal,
                        section: newSectionInput
                    }
                    : t
            );
            const layout = currentLayout ?? readLegacyFloorLayout(queueId) ?? parseLayout(null, tables);
            await api.updateQueue(queueId, { table_config: updatedTables, floor_layout: reconcileTables(layout, updatedTables) });
            toast.success(`Updated table to "${trimmedName}"`);
            setEditingCapacityTable(null);
            onUpdate();
        } catch (err: any) {
            toast.error(err?.message || "Failed to update table");
        } finally {
            setIsSavingCapacity(false);
        }
    };

    const handleUpdatePaymentStatus = async (tokenId: string, nextStatus: "pending" | "unpaid" | "paid") => {
        if (isReadOnly || !tokenId) {
            throw new Error("Cannot update payment status right now.");
        }
        try {
            await api.updatePaymentStatus(tokenId, nextStatus);
            if (nextStatus === "pending") {
                const tok = allServingTokens.find((t) => t.id === tokenId);
                if (tok) {
                    const activeTables = getTokenAllActiveTables(tok);
                    setTableStatusOverrides((prev) => {
                        const copy = { ...prev };
                        let changed = false;
                        for (const tid of activeTables) {
                            const tbl = tables.find((x) => x.id === tid);
                            const occ = getTableOccupancy(tid, tbl?.capacity ?? 0);
                            const otherBilled = occ.tokens.some(
                                (item) => item.id !== tokenId && (item.payment_status === "unpaid" || item.payment_status === "paid")
                            );
                            if (copy[tid] === "check_dropped" && !otherBilled) {
                                delete copy[tid];
                                changed = true;
                            }
                        }
                        return changed ? copy : prev;
                    });
                }
            }
            syncTokenPaymentInModals(tokenId, nextStatus);
            toast.success(
                nextStatus === "paid"
                    ? "Payment marked as Paid"
                    : nextStatus === "unpaid"
                    ? "Bill marked as Unpaid"
                    : "Payment reset to Pending"
            );
            onUpdate();
        } catch (err: any) {
            toast.error(err instanceof ApiError ? err.detail : (err?.message || "Failed to update payment status"));
            throw err;
        }
    };

    const handleGiveBillSingleParty = async (token: ServingToken, tableId: number, tableName: string) => {
        if (isReadOnly || !token.id) return;
        const tbl = tables.find(t => t.id === tableId);
        const occ = getTableOccupancy(tableId, tbl?.capacity ?? 0);
        try {
            await api.updatePaymentStatus(token.id, "unpaid");
            const allOthersBilled = occ.tokens.every(
                (t) => t.id === token.id || t.payment_status === "unpaid" || t.payment_status === "paid"
            );
            if (allOthersBilled) {
                setTableStatusOverrides(prev => {
                    const next = { ...prev };
                    for (const id of occ.groupTableIds) {
                        next[id] = "check_dropped";
                    }
                    return next;
                });
            }
            syncTokenPaymentInModals(token.id, "unpaid");
            toast.success(`Bill given for Party #${prefix}${token.token_number} at ${tableName}`);
            onUpdate();
        } catch (err: any) {
            toast.error(err instanceof ApiError ? err.detail : (err?.message || `Failed to give bill for Party #${prefix}${token.token_number}`));
        }
    };

    const handleAdvanceTableStatus = async (tableId: number, nextStatus: TableLifecycleStatus) => {
        if (isReadOnly) return;
        const tbl = tables.find(t => t.id === tableId);
        const name = tbl?.name || `Table ${tableId}`;
        const occ = getTableOccupancy(tableId, tbl?.capacity ?? 0);

        if (nextStatus === "check_dropped") {
            const unbilledTokens = occ.tokens.filter((t) => t.id && (!t.payment_status || t.payment_status === "pending"));
            if (unbilledTokens.length > 0) {
                const results = await Promise.allSettled(
                    unbilledTokens.map((t) => api.updatePaymentStatus(t.id, "unpaid"))
                );
                const fulfilledTokens: ServingToken[] = [];
                let firstError: string | null = null;
                results.forEach((res, idx) => {
                    if (res.status === "fulfilled") {
                        fulfilledTokens.push(unbilledTokens[idx]);
                    } else if (!firstError) {
                        firstError = res.reason instanceof ApiError ? res.reason.detail : (res.reason?.message || null);
                    }
                });
                for (const t of fulfilledTokens) {
                    syncTokenPaymentInModals(t.id, "unpaid");
                }
                if (fulfilledTokens.length > 0) {
                    onUpdate();
                }
                if (fulfilledTokens.length === unbilledTokens.length) {
                    setTableStatusOverrides(prev => {
                        const next = { ...prev };
                        for (const id of occ.groupTableIds) {
                            next[id] = "check_dropped";
                        }
                        return next;
                    });
                    toast.success(`${name}: Bill Given (${fulfilledTokens.length} ${fulfilledTokens.length === 1 ? "party" : "parties"})`);
                } else {
                    toast.error(
                        fulfilledTokens.length > 0
                            ? `${name}: Bill given for ${fulfilledTokens.length}/${unbilledTokens.length} parties. ${firstError ?? ""}`
                            : (firstError ?? `Failed to give bill for ${name}`)
                    );
                }
            } else if (occ.tokens.length > 0 && occ.tokens.every((t) => t.payment_status === "unpaid" || t.payment_status === "paid")) {
                setTableStatusOverrides(prev => {
                    const next = { ...prev };
                    for (const id of occ.groupTableIds) {
                        next[id] = "check_dropped";
                    }
                    return next;
                });
                toast.success(`${name}: Bill Given (Settling)`);
            }
        } else if (nextStatus === "available") {
            const unpaidTokens = getUnpaidTokens(occ.tokens);
            if (unpaidTokens.length > 0) {
                setUnpaidWarningModal({ tableId, tableName: name, unpaidTokens, groupTableIds: occ.groupTableIds });
                return;
            }
            setTableStatusOverrides(prev => {
                const copy = { ...prev };
                delete copy[tableId];
                return copy;
            });
            toast.success(`${name} is Clean & Ready for seating`);
            onUpdate();
        } else {
            setTableStatusOverrides(prev => ({ ...prev, [tableId]: nextStatus }));
        }
    };

    const handleQuickWalkInSubmit = async (payload: QuickWalkInPayload, allowExtraChairs = false) => {
        if (isReadOnly || isPaused || isSubmittingWalkIn) return;
        setWalkInError(null);
        const requestedIds = Array.from(
            new Set(
                payload.immediateTableIds && payload.immediateTableIds.length > 0
                    ? payload.immediateTableIds
                    : payload.immediateTableId != null
                        ? [payload.immediateTableId]
                        : []
            )
        );

        for (const id of requestedIds) {
            const ov = tableStatusOverrides[id];
            if (ov === "blocked" || ov === "held") {
                const tblName = tables.find(t => t.id === id)?.name || `Table ${id}`;
                const msg = `${tblName} is currently ${ov} and cannot seat guests.`;
                setWalkInError(msg);
                toast.error(msg);
                return;
            }
        }

        if (requestedIds.length === 1) {
            const targetId = requestedIds[0];
            const targetTbl = tables.find(t => t.id === targetId);
            const occ = getTableOccupancy(targetId, targetTbl?.capacity ?? 0);
            const tblName = targetTbl?.name || `Table ${targetId}`;
            if (!occ.isVacant && payload.pax > occ.spareSeats && !allowExtraChairs) {
                if (occ.isBenchFull) {
                    const msg = `${tblName} bench is marked Full and cannot seat additional guests.`;
                    setWalkInError(msg);
                    toast.error(msg);
                    return;
                }
                const isGroup = occ.groupTableIds.length > 1;
                const grpName = isGroup
                    ? occ.groupTableIds.map((id) => tables.find((t) => t.id === id)?.name || `T${id}`).join(" + ")
                    : tblName;
                setExtraChairConfirm({
                    token: null,
                    walkInPayload: payload,
                    tableIds: occ.groupTableIds,
                    tableName: grpName,
                    baseCapacity: occ.spareSeats,
                    partyPax: payload.pax,
                    isBooth: !isGroup && getTableShape(targetId) === "booth",
                    preJoinedGroup: isGroup
                        ? preJoinedGroups.find((g) => g.tableIds.includes(targetId)) ?? null
                        : null,
                });
                return;
            }
            if (occ.isVacant && payload.pax > occ.groupCapacity && !allowExtraChairs) {
                const isGroup = occ.groupTableIds.length > 1;
                const grpName = isGroup
                    ? occ.groupTableIds.map((id) => tables.find((t) => t.id === id)?.name || `T${id}`).join(" + ")
                    : tblName;
                setExtraChairConfirm({
                    token: null,
                    walkInPayload: payload,
                    tableIds: occ.groupTableIds,
                    tableName: grpName,
                    baseCapacity: occ.groupCapacity,
                    partyPax: payload.pax,
                    isBooth: !isGroup && getTableShape(targetId) === "booth",
                    preJoinedGroup: isGroup
                        ? preJoinedGroups.find((g) => g.tableIds.includes(targetId)) ?? null
                        : null,
                });
                return;
            }
        } else if (requestedIds.length > 1) {
            const busy = requestedIds.find((id) => !getTableOccupancy(id, tables.find(t => t.id === id)?.capacity ?? 0).isVacant);
            if (busy != null) {
                const msg = `${tables.find(t => t.id === busy)?.name || `Table ${busy}`} is no longer vacant for joining.`;
                setWalkInError(msg);
                toast.error(msg);
                return;
            }
            const combinedCap = requestedIds.reduce((sum, id) => sum + (tables.find(t => t.id === id)?.capacity ?? 0), 0);
            if (payload.pax > combinedCap && !allowExtraChairs) {
                const grpName = requestedIds.map((id) => tables.find((t) => t.id === id)?.name || `T${id}`).join(" + ");
                setExtraChairConfirm({
                    token: null,
                    walkInPayload: payload,
                    tableIds: requestedIds,
                    tableName: grpName,
                    baseCapacity: combinedCap,
                    partyPax: payload.pax,
                    isBooth: false,
                    preJoinedGroup: null,
                });
                return;
            }
        }

        setIsSubmittingWalkIn(true);
        let joinedCreatedToken: number | null = null;
        let seatedPrimary = false;
        try {
            const rawPhone = (payload.customerPhone || "").trim();
            const resolvedPhone = rawPhone || "+910000000000";
            const wasSharedBefore = Boolean(
                requestedIds.length === 1 && (tableTokensMap.get(requestedIds[0])?.length ?? 0) > 0
            );
            const res = await api.adminJoin(queueId, {
                name: payload.customerName || "Walk-in Guest",
                phone: resolvedPhone,
                pax_count: payload.pax,
                entry_type: "manual",
                custom_data: {
                    preferences: payload.preferences,
                    notes: payload.notes,
                    pax: payload.pax,
                },
            });
            joinedCreatedToken = res.token_number;

            if (requestedIds.length > 0) {
                const primaryId = requestedIds[0];
                await api.serveSpecificToken(queueId, res.token_number, primaryId, allowExtraChairs || requestedIds.length > 1);
                seatedPrimary = true;
                setTableStatusOverrides(prev => {
                    const copy = { ...prev };
                    for (const id of requestedIds) delete copy[id];
                    return copy;
                });
                for (const extraId of requestedIds.slice(1)) {
                    await api.shareToken(queueId, res.token_number, extraId);
                }
                if (requestedIds.length > 1) {
                    const names = requestedIds.map(id => tables.find(t => t.id === id)?.name || `T${id}`).join(" + ");
                    toast.success(`Walk-in Party #${prefix}${res.token_number} (${payload.pax}p) joined & seated at [${names}]`);
                } else {
                    const tbl = tables.find(t => t.id === primaryId);
                    const tblLabel = tbl?.name || `Table ${primaryId}`;
                    toast.success(
                        wasSharedBefore
                            ? `Walk-in Party #${prefix}${res.token_number} (${payload.pax}p) shared at ${tblLabel}`
                            : `Walk-in Party #${prefix}${res.token_number} (${payload.pax}p) seated at ${tblLabel}`
                    );
                }
            } else {
                toast.success(`Walk-in Party #${prefix}${res.token_number} (${payload.pax}p) added to Waitlist`);
            }
            setIsWalkInModalOpen(false);
            setWalkInTargetTableId(null);
            setAssigningTargetTable(null);
            setWalkInError(null);
            onUpdate();
        } catch (err: unknown) {
            const detail = err instanceof ApiError ? err.detail : "Failed to seat walk-in";
            if (joinedCreatedToken !== null) {
                onUpdate();
                setIsWalkInModalOpen(false);
                setWalkInTargetTableId(null);
                setAssigningTargetTable(null);
                setWalkInError(null);
                toast.error(
                    seatedPrimary
                        ? `Walk-in #${prefix}${joinedCreatedToken} seated at primary table, but joining extra table failed: ${detail}`
                        : `Walk-in #${prefix}${joinedCreatedToken} added to waitlist, but seating failed: ${detail}`
                );
            } else {
                setWalkInError(detail);
                toast.error(detail);
            }
        } finally {
            setIsSubmittingWalkIn(false);
        }
    };

    const openWalkIn = () => {
        if (isReadOnly || isPaused) return;
        setWalkInTargetTableId(null);
        setWalkInError(null);
        setIsWalkInModalOpen(true);
    };

    const renderTableCard = (tbl: EnhancedTableConfig) => {
        const occ = getTableOccupancy(tbl.id, tbl.capacity);
        const tokens = occ.tokens;
        const isOccupied = tokens.length > 0;
        const elapsedMins = isOccupied
            ? tokens.reduce((max, t) => Math.max(max, getElapsedMinutes(t.served_at)), 0)
            : 0;
        const match = matcher.getMatchForTable(tbl.id);

        return (
            <DineTableCard
                key={tbl.id}
                table={tbl}
                tokens={tokens}
                prefix={prefix}
                match={match}
                hasWaitingParties={waitingTokens.length > 0}
                elapsedMins={elapsedMins}
                isLoading={loadingTable === tbl.id}
                isReadOnly={isReadOnly}
                isPaused={isPaused}
                canEditLayout={canEditLayout}
                groupCapacity={occ.groupCapacity}
                isBenchFull={occ.isBenchFull}
                onViewDetails={setDetailTableId}
                clearTableLabel={getClearTableLabel(tokens)}
                onClearTable={loadingTable === null && !tokens.some((token) => updatingPaymentTokenIds.has(getTokenKey(token)))
                    ? () => handleRequestFreeTable(tbl.id, tbl.name || `Table ${tbl.id}`)
                    : undefined}
                onGiveBill={(id) => void handleAdvanceTableStatus(id, "check_dropped")}
                onSeatMatch={async (tableId, waitingTokenId) => {
                    const token = waitingTokens.find((t) => t.id === waitingTokenId);
                    if (token) {
                        await handleSeatWaitingToken(token, tableId);
                    }
                }}
                onAssignParty={() => {
                    setWalkInError(null);
                    setAssignDrawerInitialTab("auto");
                    setAssigningTargetTable(tbl);
                }}
                onAdvanceStatus={handleAdvanceTableStatus}
                onOpenCapacityEdit={(t, e, field) => {
                    handleOpenCapacityEdit(t, e, field);
                }}
                onUpdatePaymentStatus={handleUpdatePaymentStatus}
                onOpenPaymentPicker={(tableId) => {
                    setDetailTableId(tableId);
                }}
            />
        );
    };

    const occupiedCount = tables.filter(t => !getTableOccupancy(t.id, t.capacity).isVacant).length;
    const hasWaitingParties = waitingTokens.length > 0;

    const totalSeatedGuests = useMemo(() => {
        const seen = new Set<string>();
        let sum = 0;
        for (const t of tables) {
            const toks = occupancyTokensMap.get(t.id) || [];
            for (const tk of toks) {
                const k = getTokenKey(tk);
                if (!seen.has(k)) {
                    seen.add(k);
                    sum += getTokenPax(tk);
                }
            }
        }
        return sum;
    }, [tables, occupancyTokensMap]);

    const sectionScopedTables = useMemo(() => {
        if (section === "all") return enhancedTables;
        return enhancedTables.filter(t => {
            const sec = t.section && t.section.trim() ? t.section.trim() : "Main Dining";
            return sec.toLowerCase() === section.toLowerCase();
        });
    }, [enhancedTables, section]);

    const statusCounts = useMemo(() => {
        const counts = {
            all: sectionScopedTables.length,
            available: 0,
            seated: 0,
            check_dropped: 0,
            unpaid: 0,
            held: 0,
            blocked: 0,
        };
        for (const t of sectionScopedTables) {
            const toks = occupancyTokensMap.get(t.id) || [];
            const st = resolveTableStatus(t, toks);
            if (st in counts) {
                counts[st as keyof typeof counts] += 1;
            }
            if (toks.some(tok => tok.payment_status === "unpaid")) {
                counts.unpaid += 1;
            }
        }
        return counts;
    }, [sectionScopedTables, occupancyTokensMap]);

    const detailTable = enhancedTables.find((table) => table.id === detailTableId);
    const detailOccupancy = detailTable ? getTableOccupancy(detailTable.id, detailTable.capacity) : null;
    const closeTableDetails = () => setDetailTableId(null);

    const floorSummary = (
        <p className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] leading-5 tabular-nums text-slate-600 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-400">
                <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
                {vacantTables.length} ready
            </span>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
            <span><strong className="font-semibold text-slate-800 dark:text-slate-100">{occupiedCount}</strong> of {tables.length} occupied</span>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
            <span><strong className="font-semibold text-slate-800 dark:text-slate-100">{totalSeatedGuests}</strong> {totalSeatedGuests === 1 ? "guest" : "guests"} seated</span>
        </p>
    );

    const walkInAction = viewMode !== "paper" && (
        <button
            type="button"
            onClick={openWalkIn}
            disabled={isReadOnly || isPaused}
            aria-keyshortcuts="W"
            className="inline-flex h-11 items-center gap-2 rounded-lg bg-indigo-600 px-3 @min-[32rem]/floor:h-9 @min-[32rem]/floor:px-3.5 text-[13px] font-medium text-white shadow-2xs transition-colors enabled:hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
        >
            <UserPlus size={15} aria-hidden="true" className="shrink-0" />
            <span className="hidden min-[380px]:inline">Add walk-in</span>
            <span className="min-[380px]:hidden">Walk-in</span>
            <kbd
                aria-hidden="true"
                className="ml-1 hidden @min-[60rem]/floor:inline-flex h-[18px] min-w-[18px] items-center justify-center rounded bg-white/20 px-1.5 font-sans text-[10.5px] font-semibold leading-none text-indigo-50"
            >
                W
            </kbd>
        </button>
    );

    const primaryStatusPills = [
        { id: "all", label: "All", count: statusCounts.all, dot: null },
        { id: "available", label: "Ready", count: statusCounts.available, dot: "bg-emerald-500" },
        { id: "seated", label: "Dining", count: statusCounts.seated, dot: "bg-indigo-500" },
        { id: "check_dropped", label: "Billing", count: statusCounts.check_dropped, dot: "bg-amber-500" },
    ] as const;

    const secondaryStatusItems = [
        { id: "unpaid", label: "Unpaid", count: statusCounts.unpaid, dot: "bg-rose-500" },
        { id: "held", label: "Held", count: statusCounts.held, dot: "bg-amber-400" },
        { id: "blocked", label: "Blocked", count: statusCounts.blocked, dot: "bg-slate-400" },
    ] as const;

    const allStatusOptions = [...primaryStatusPills, ...secondaryStatusItems];
    const isSecondaryFilterActive = secondaryStatusItems.some(opt => opt.id === activeStatusFilter);
    const toolbarControl = "h-11 min-w-0 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 @min-[32rem]/floor:h-10";
    const waitlistCount = (
        <span className={`rounded-full px-1.5 py-0.5 text-xs tabular-nums ${hasWaitingParties ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"}`}>
            {waitingTokens.length}
        </span>
    );
    const mobileWaitlistAction = viewMode === "2d" && (
        <button type="button" onClick={() => setIsWaitlistOpen(true)}
            className={`${toolbarControl} inline-flex items-center gap-1.5 @min-[32rem]/floor:hidden`}>
            <PanelRightOpen size={16} aria-hidden="true" />
            Waitlist {waitlistCount}
        </button>
    );

    return (
        <div className="@container/floor group/dine-workspace flex w-full min-w-0 flex-1 flex-col pb-1">
            {renderSessionHeader ? renderSessionHeader({
                summary: floorSummary,
                walkInAction,
                mobileWaitlistAction,
                openFloorSetup: canEditLayout && !isReadOnly ? () => setFloorSetupOpen(true) : undefined,
            }) : (
                <header className="flex flex-wrap items-center justify-between gap-2">
                    <div><h2 className="text-lg font-semibold">Floor tables</h2>{floorSummary}</div>
                    <div className="flex flex-wrap items-center gap-2">{walkInAction}{mobileWaitlistAction}</div>
                </header>
            )}

            {viewMode !== "paper" && (
                <div className="mb-4 mt-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-slate-200 pb-3 dark:border-slate-800">
                    <div className="grid w-full min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] items-center gap-2 @min-[32rem]/floor:flex @min-[32rem]/floor:w-auto @min-[32rem]/floor:flex-wrap">
                        <div role="group" aria-label="Floor view" className="hidden h-9 shrink-0 items-center rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800 @min-[32rem]/floor:flex">
                            {([{ id: "2d", label: "Tables", Icon: LayoutGrid }, { id: "3d", label: "3D Floor Plan", Icon: Box }] as const).map(({ id, label, Icon }) => (
                                <button key={id} type="button" aria-pressed={viewMode === id} onClick={() => selectView(id)}
                                    className={`flex h-full items-center gap-2 rounded-md px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-indigo-500 ${viewMode === id ? "bg-white text-slate-950 shadow-sm dark:bg-slate-700 dark:text-white" : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"}`}>
                                    <Icon size={16} aria-hidden="true" /> {label}
                                </button>
                            ))}
                        </div>
                        <select aria-label="Floor view" value={viewMode} onChange={event => selectView(event.target.value as "2d" | "3d")} className={`${toolbarControl} @min-[32rem]/floor:hidden`}>
                            <option value="2d">Tables</option>
                            <option value="3d">3D Floor Plan</option>
                        </select>
                        {availableSections.length > 1 && (
                            <select aria-label="Dining zone" value={section} onChange={event => setSelectedSection(event.target.value)} className={`${toolbarControl} @min-[32rem]/floor:max-w-36`}>
                                <option value="all">All zones</option>
                                {availableSections.map(zone => <option key={zone} value={zone}>{resolveFloorFullName(zone, currentLayout?.floors ?? [])}</option>)}
                            </select>
                        )}
                        {viewMode === "2d" && (
                            <>
                                <select aria-label="Table status" value={activeStatusFilter} onChange={event => setActiveStatusFilter(event.target.value as typeof activeStatusFilter)} className={`${toolbarControl} @min-[60rem]/floor:hidden`}>
                                    {allStatusOptions.map(option => <option key={option.id} value={option.id}>{option.id === "all" ? "All statuses" : `${option.label} (${option.count})`}</option>)}
                                </select>
                                <div role="group" aria-label="Filter tables by status" className="ml-2 hidden min-w-0 items-center gap-1 @min-[60rem]/floor:flex">
                                    {primaryStatusPills.map(({ id, label, count, dot }) => (
                                        <button key={id} type="button" aria-pressed={activeStatusFilter === id}
                                            onClick={() => setActiveStatusFilter(activeStatusFilter === id ? "all" : id)}
                                            className={`inline-flex h-9 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-medium focus-visible:outline-2 focus-visible:outline-indigo-500 ${activeStatusFilter === id ? "bg-slate-200/70 text-slate-900 dark:bg-slate-800 dark:text-white" : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"}`}>
                                            {dot && <span aria-hidden="true" className={`size-1.5 rounded-full ${dot}`} />}
                                            {label}
                                            <span className="text-xs tabular-nums text-slate-500 dark:text-slate-400">{count}</span>
                                        </button>
                                    ))}
                                    <StatusOverflow
                                        options={secondaryStatusItems}
                                        selected={isSecondaryFilterActive ? activeStatusFilter : ""}
                                        onSelect={(value) => setActiveStatusFilter(value as typeof activeStatusFilter)}
                                    />
                                </div>
                            </>
                        )}
                    </div>
                    {viewMode === "2d" && <div className="ml-auto hidden shrink-0 @min-[32rem]/floor:block">
                        {viewMode === "2d" && (
                            <button ref={waitlistToggleRef} type="button" aria-controls={waitlistDockId} aria-expanded={isWaitlistDockOpen}
                                onClick={() => setIsWaitlistDockOpen(open => !open)}
                                className={`${toolbarControl} hidden items-center gap-2 @min-[49.75rem]/floor:inline-flex ${isWaitlistDockOpen ? "border-indigo-200 bg-indigo-50 text-indigo-800 dark:border-indigo-800 dark:bg-indigo-950 dark:text-indigo-200" : ""}`}>
                                {isWaitlistDockOpen ? <PanelRightClose size={16} aria-hidden="true" /> : <PanelRightOpen size={16} aria-hidden="true" />}
                                Waitlist {waitlistCount}
                            </button>
                        )}
                        <button type="button" onClick={() => setIsWaitlistOpen(true)}
                            className={`${toolbarControl} inline-flex items-center gap-2 ${viewMode === "2d" ? "@min-[49.75rem]/floor:hidden" : ""}`}>
                            <PanelRightOpen size={16} aria-hidden="true" />
                            Waitlist {waitlistCount}
                        </button>
                    </div>}
                </div>
            )}
            {floorSetupOpen && canEditLayout && !isReadOnly && (
                <ModalPortal>
                    <FloorSetupDialog
                        saving={savingZone}
                        zones={availableSections.map(zone => {
                            const tableCount = tables.filter(table => (table.section?.trim() || "Main Dining").toLowerCase() === zone.toLowerCase()).length;
                            return { id: zone, name: resolveFloorFullName(zone, currentLayout?.floors ?? []), tableCount, canRemove: tableCount === 0 && zone.toLowerCase() !== "main dining" && availableSections.length > 1 };
                        })}
                        onAddZone={name => changeZone(name, false)}
                        onRemoveZone={name => changeZone(name, true)}
                        onClose={() => setFloorSetupOpen(false)}
                    />
                </ModalPortal>
            )}
            {viewMode === "3d" && (
                <section aria-label="Live dining hall" className="min-w-0 space-y-2">
                <DineFloor3D
                    queueId={queueId}
                    sharedLayout={currentLayout}
                    skippedTokens={skippedTokens}
                    removedTokens={removedTokens}
                    onRecall={(tokenNumber) => {
                        const skipped = skippedTokens.find((t) => t.token_number === tokenNumber);
                        if (skipped) {
                            openSelectTableForToken(skipped);
                        } else {
                            onRecall(tokenNumber);
                        }
                    }}
                    onRecallToken={(token) => openSelectTableForToken(token)}
                    onViewToken={(token, status) => {
                        setPaperDetailToken({
                            ...token,
                            status,
                            prefix,
                        } as TokenDetailData);
                    }}
                    onUndoRemoveToken={async (token) => {
                        if (isReadOnly || isPaused || !token.id) return;
                        try {
                            await api.undoRemoveToken(token.id);
                            toast.success(`Restored Party #${prefix}${token.token_number} back to queue`);
                            onUpdate();
                        } catch (err: unknown) {
                            toast.error(err instanceof ApiError ? err.detail : "Failed to restore token");
                        }
                    }}
                    blockedTableIds={new Set(enhancedTables.filter((table) => table.status === "held" || table.status === "blocked").map((table) => table.id))}
                    benchFullTableIds={benchFullTableIds}
                    onToggleBenchFull={handleToggleBenchFull}
                    recommendedTableIds={new Set(vacantTables.filter((table) => matcher.getMatchForTable(table.id)).map((table) => table.id))}
                    selectedSection={section}
                    onSelectSection={setSelectedSection}
                    canEditLayout={canEditLayout}
                    onFallback={() => selectView("2d")}
                    onAssignTable={(table) => {
                        const base = enhancedTables.find((item) => item.id === table.id) ?? table;
                        setWalkInError(null);
                        setAssignDrawerInitialTab("auto");
                        setAssigningTargetTable(base);
                    }}
                    onWalkIn={(tableId) => {
                        const base = enhancedTables.find((item) => item.id === tableId);
                        setWalkInError(null);
                        if (base) {
                            setAssignDrawerInitialTab("walkin");
                            setAssigningTargetTable(base);
                        } else {
                            setWalkInTargetTableId(tableId);
                            setIsWalkInModalOpen(true);
                        }
                    }}
                    tables={enhancedTables}
                    allServingTokens={allServingTokens}
                    prefix={prefix}
                    onUpdate={onUpdate}
                    isPaused={isPaused}
                    isReadOnly={isReadOnly}
                    waitingTokens={waitingTokens}
                    onFreeTable={(tableId, tableName) =>
                        handleRequestFreeTable(tableId, tableName)
                    }
                    onFreeSingleParty={(token, tableId, tableName) =>
                        handleFreeSingleParty(token, tableId, tableName)
                    }
                    onSkipTable={(tableId) => skipTable(tableId)}
                    onSeatNext={(tableId, capacity, grp) =>
                        seatNextToTable(tableId, capacity, grp)
                    }
                    onSeatWaitingParty={(token, tableId, grp) =>
                        handleSeatWaitingToken(token, tableId, grp)
                    }
                    onOpenAssignModal={(token) => {
                        setAssignTableToken(token);
                        setModalSelectedTableIds([]);
                        setLockedBaseTableIds([]);
                        setModalTableFilter("vacant");
                        setModalTableSearch("");
                    }}
                    onJoinTable={(token, currentTableId, currentTableName) => {
                        setJoinTargetTable({ token, currentTableId, currentTableName });
                        const sortedNeighbors = getSortedNeighborCandidates(currentTableId, vacantTables, currentLayout?.floors ?? []);
                        setSelectedJoinTableId(sortedNeighbors[0]?.id ?? null);
                    }}
                    onSplitJoinedGroup={handleSplitJoinedGroup}
                    onOpenCapacityEdit={handleOpenCapacityEdit}
                    tableStatusOverrides={tableStatusOverrides}
                    onGiveBill={(tableId) => handleAdvanceTableStatus(tableId, "check_dropped")}
                    onGiveBillSingleParty={handleGiveBillSingleParty}
                    onUpdatePaymentStatus={handleUpdatePaymentStatus}
                    onOpenPaymentPicker={(tableId, tableName, toks) => {
                        setPaymentPickerModal({ tableId, tableName, tokens: toks });
                    }}
                />
                </section>
            )}

            {/* ========================================================================= */}
            {/* VIEW MODE 1B: 2D PLAIN CARD GRID VIEW */}
            {/* ========================================================================= */}
            {/* Two 16rem cards, their gap, and a 17rem rail fit at this workspace width. */}
            {viewMode === "2d" && (
                <div className={`grid min-w-0 items-start transition-[grid-template-columns] duration-200 ease-in-out motion-reduce:transition-none ${isWaitlistDockOpen
                    ? "@min-[49.75rem]/floor:grid-cols-[minmax(0,1fr)_17rem]"
                    : "@min-[49.75rem]/floor:grid-cols-[minmax(0,1fr)_0rem]"}`}>
                    <div
                        id={waitlistDockId}
                        inert={!isWaitlistDockOpen}
                        aria-hidden={!isWaitlistDockOpen}
                        className="hidden min-w-0 overflow-hidden @min-[49.75rem]/floor:sticky @min-[49.75rem]/floor:top-4 @min-[49.75rem]/floor:col-start-2 @min-[49.75rem]/floor:row-start-1 @min-[49.75rem]/floor:block"
                    >
                        <aside aria-label="Waiting list" className={`ml-4 w-64 rounded-xl border border-slate-200 bg-white transition-[transform,opacity] duration-200 ease-in-out motion-reduce:transition-none dark:border-slate-700 dark:bg-slate-900 ${isWaitlistDockOpen ? "translate-x-0 opacity-100" : "translate-x-full opacity-0"}`}>
                            <header className="flex items-center justify-between gap-2 border-b border-slate-100 px-3.5 py-3 dark:border-slate-800">
                                <div className="flex min-w-0 items-center gap-2">
                                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Waiting list</h3>
                                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium tabular-nums text-slate-600 dark:bg-slate-800 dark:text-slate-300">{waitingTokens.length}</span>
                                </div>
                                <button
                                    type="button"
                                    aria-label="Collapse waiting list"
                                    onClick={() => {
                                        setIsWaitlistDockOpen(false);
                                        waitlistToggleRef.current?.focus();
                                    }}
                                    className="grid size-8 shrink-0 place-items-center rounded-md text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                                >
                                    <PanelRightClose size={16} aria-hidden="true" />
                                </button>
                            </header>
                            {hasWaitingParties ? (
                                <ol className="max-h-[min(60vh,36rem)] divide-y divide-slate-100 overflow-y-auto overscroll-contain dark:divide-slate-800">
                                    {waitingTokens.map((token) => {
                                        const pax = getTokenPax(token);
                                        const eligible = vacantTables.filter((table) => table.capacity >= pax);
                                        const name = token.customer_name?.trim();
                                        const initial = name ? Array.from(name)[0].toLocaleUpperCase() : null;
                                        return (
                                            <li key={token.id} className="flex items-start gap-2.5 px-3.5 py-3.5">
                                                <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full bg-indigo-50 text-sm font-semibold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-200">
                                                    {initial || <UserRound size={16} />}
                                                </span>
                                                <div className="min-w-0 flex-1">
                                                    <p className="text-sm font-semibold leading-5 text-slate-900 [overflow-wrap:anywhere] dark:text-slate-100">{name || "Guest"}</p>
                                                    <p className="mt-1 text-xs leading-5 text-slate-600 [overflow-wrap:anywhere] dark:text-slate-400">
                                                        #{prefix}{token.token_number} · {pax} {pax === 1 ? "guest" : "guests"} · {formatMinutes(getElapsedMinutes(token.created_at))} waiting
                                                    </p>
                                                    <p className="mt-1 text-xs leading-5 text-slate-600 dark:text-slate-400">
                                                        {eligible.length > 0
                                                            ? `${eligible.length} suitable ${eligible.length === 1 ? "table" : "tables"} available`
                                                            : "No suitable single tables available"}
                                                    </p>
                                                    <button
                                                    type="button"
                                                    aria-label={`Choose table for party #${prefix}${token.token_number}`}
                                                    onClick={() => openSelectTableForToken(token)}
                                                    disabled={isReadOnly || isPaused || loadingTable !== null}
                                                    className="mt-2 min-h-10 rounded-md border border-slate-200 px-3 text-xs font-medium text-indigo-700 enabled:hover:bg-indigo-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 disabled:opacity-50 dark:border-slate-700 dark:text-indigo-300 dark:enabled:hover:bg-slate-800"
                                                >
                                                    Choose table
                                                </button>
                                                </div>
                                            </li>
                                        );
                                    })}
                                </ol>
                            ) : (
                                <p className="px-3.5 py-4 text-sm text-slate-600 dark:text-slate-400">No parties waiting.</p>
                            )}
                            {hasWaitingParties && (
                                <div className="border-t border-slate-100 px-3.5 py-3 dark:border-slate-800">
                                    <button type="button" onClick={() => setIsWaitlistOpen(true)} className="text-xs font-medium text-indigo-700 hover:underline dark:text-indigo-300">
                                        Manage waitlist
                                    </button>
                                </div>
                            )}
                        </aside>
                    </div>
                    <div className="col-start-1 row-start-1 min-w-0">
                        {/* Zone-Grouped Layout or Empty State */}
                        {displayZones.length === 0 ? (
                            <div className="py-12 flex flex-col items-center justify-center text-center p-6 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/30 mb-6">
                                <div className="w-10 h-10 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mb-3">
                                    <Layers size={18} />
                                </div>
                                <h4 className="text-sm font-bold text-slate-800 dark:text-slate-200">
                                    No zones or tables configured
                                </h4>
                                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mt-1">
                                    Open Floor setup from Session actions to add dining zones.
                                </p>
                            </div>
                        ) : activeStatusFilter !== "all" && filteredTables.length === 0 ? (
                            <div className="mb-6 rounded-xl border border-dashed border-slate-200 p-6 text-center dark:border-slate-700">
                                <p className="text-sm font-medium text-slate-700 dark:text-slate-200">No tables match this status in the selected zones.</p>
                                <button type="button" onClick={() => setActiveStatusFilter("all")} className="mt-2 text-sm font-medium text-indigo-700 dark:text-indigo-300">
                                    Clear status filter
                                </button>
                            </div>
                        ) : (
                            <div className="space-y-5 mb-6">
                                {displayZones.filter((zoneName) => activeStatusFilter === "all" || filteredTables.some((table) => (table.section?.trim() || "Main Dining").toLowerCase() === zoneName.toLowerCase())).map((zoneName, index) => {
                                    const zoneTables = filteredTables.filter((tbl) => {
                                        const sec = tbl.section && tbl.section.trim() ? tbl.section.trim() : "Main Dining";
                                        return sec.toLowerCase() === zoneName.toLowerCase();
                                    });

                                    const showZoneCounts = availableSections.length > 1 || activeStatusFilter !== "all";
                                    const zoneAvailable = zoneTables.filter((t) => {
                                        const tokens = occupancyTokensMap.get(t.id) || [];
                                        return resolveTableStatus(t, tokens) === "available";
                                    }).length;

                                    const zoneSeenTokens = new Set<string>();
                                    const zoneCovers = zoneTables.reduce((sum, t) => {
                                        const tokens = occupancyTokensMap.get(t.id) || [];
                                        let added = 0;
                                        for (const tk of tokens) {
                                            const k = getTokenKey(tk);
                                            if (!zoneSeenTokens.has(k)) {
                                                zoneSeenTokens.add(k);
                                                added += getTokenPax(tk);
                                            }
                                        }
                                        return sum + added;
                                    }, 0);

                                    return (
                                        <div key={zoneName} className="space-y-3">
                                            {/* Divider line before zone (for zones after the first) */}
                                            {index > 0 && (
                                                <div className="pt-1.5 pb-0.5 border-t border-slate-200/70 dark:border-slate-800/70" />
                                            )}

                                            {/* Minimal Zone Section Header */}
                                            <div className="flex items-center justify-between gap-2 flex-wrap">
                                                <div className="flex items-center gap-2 min-w-0 flex-wrap">
                                                    <Layers size={13} className="text-slate-400 shrink-0" />
                                                    <h3 className="text-[15px] font-semibold text-slate-900 dark:text-white tracking-tight">
                                                        {resolveFloorFullName(zoneName, currentLayout?.floors ?? [])}
                                                        <span className="ml-1.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#F0EEFF] dark:bg-indigo-950/60 text-[#513BFA] dark:text-indigo-300">
                                                            {getFloorAbbreviation(zoneName, currentLayout?.floors ?? [])}
                                                        </span>
                                                    </h3>
                                                    <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                                        {showZoneCounts && `${zoneTables.length} ${zoneTables.length === 1 ? "table" : "tables"}`}
                                                        {showZoneCounts && activeStatusFilter === "all" && zoneAvailable > 0 && (
                                                            <>
                                                                <span className="mx-1.5 text-slate-300 dark:text-slate-700">·</span>
                                                                <span className="text-emerald-600 dark:text-emerald-400 font-semibold">{zoneAvailable} available</span>
                                                            </>
                                                        )}
                                                        {zoneCovers > 0 && (availableSections.length > 1 || activeStatusFilter !== "all") && (
                                                            <>
                                                                {showZoneCounts && <span className="mx-1.5 text-slate-300 dark:text-slate-700">·</span>}
                                                                <span className="text-[#513BFA] dark:text-indigo-400 font-semibold">{zoneCovers} {zoneCovers === 1 ? "guest" : "guests"}</span>
                                                            </>
                                                        )}
                                                    </span>
                                                </div>

                                                {selectedSection !== "all" && (
                                                    <button
                                                        type="button"
                                                        onClick={() => setSelectedSection("all")}
                                                        className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 transition-colors cursor-pointer"
                                                    >
                                                        Show all zones
                                                    </button>
                                                )}
                                            </div>

                                            {/* Zone Table Cards or Empty State */}
                                            {zoneTables.length === 0 ? (
                                                <div className="py-8 px-6 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/30 flex flex-col items-center justify-center text-center">
                                                    <div className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center mb-2">
                                                        <Layers size={16} />
                                                    </div>
                                                    <h4 className="text-xs font-bold text-slate-700 dark:text-slate-300">
                                                        No tables in {resolveFloorFullName(zoneName, currentLayout?.floors ?? [])}
                                                    </h4>
                                                    <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5 max-w-xs">
                                                        {canEditLayout ? "Open Details on a table and use Edit zone to move it here." : "Tables will appear here when assigned to this zone."}
                                                    </p>
                                                </div>
                                            ) : (
                                                <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,16rem),1fr))] gap-3">
                                                    {zoneTables.map(renderTableCard)}
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* ========================================================================= */}
            {/* VIEW MODE 2: PAPER VIEW (HOST STAND WAITLIST MANIFEST) */}
            {/* ========================================================================= */}
            {viewMode === "paper" && (
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm overflow-hidden">
                    {/* Filter & Search Bar */}
                    <div className="p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800/80 bg-slate-50/40 dark:bg-slate-900/40 flex flex-col gap-3">
                        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
                            {/* Search input */}
                            <div className="flex items-center gap-2 flex-1 max-w-lg">
                                <div className="relative flex-1">
                                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                                    <input
                                        type="text"
                                        value={searchQuery}
                                        onChange={(e) => setSearchQuery(e.target.value)}
                                        placeholder="Search by token #, guest name, or phone..."
                                        className="w-full pl-9 pr-8 py-2 text-xs sm:text-sm bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-400 dark:focus:ring-white/10 dark:focus:border-slate-500 text-slate-900 dark:text-white placeholder-slate-400 transition-all shadow-2xs"
                                    />
                                    {searchQuery && (
                                        <button
                                            type="button"
                                            onClick={() => setSearchQuery("")}
                                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5"
                                        >
                                            <X size={14} />
                                        </button>
                                    )}
                                </div>
                            </div>

                            {/* Main Pax Range Chips */}
                            <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-[11px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mr-1 flex items-center gap-1">
                                    <Users size={12} /> Pax:
                                </span>
                                <div className="flex items-center gap-1 flex-wrap bg-slate-100 dark:bg-slate-800/80 p-0.5 rounded-xl border border-slate-200/80 dark:border-slate-700/80">
                                    {[
                                        { key: "all", label: "All", count: waitingTokens.length },
                                        { key: "1-4", label: "1-4p", count: paxStats.p1_4 },
                                        { key: "5-6", label: "5-6p", count: paxStats.p5_6 },
                                        { key: "7-9", label: "7-9p", count: paxStats.p7_9 },
                                        { key: "10-12", label: "10-12p", count: paxStats.p10_12 },
                                        { key: "12-15", label: "12-15p", count: paxStats.p12_15 },
                                        { key: "15+", label: "15+p", count: paxStats.p15plus },
                                    ].map((opt) => {
                                        const isActive = paxFilter === opt.key;
                                        return (
                                            <button
                                                key={opt.key}
                                                type="button"
                                                onClick={() => setPaxFilter(opt.key as any)}
                                                className={`h-7 px-2.5 text-xs rounded-lg transition-all cursor-pointer flex items-center gap-1.5 font-medium ${
                                                    isActive
                                                        ? "bg-indigo-600 text-white font-bold shadow-sm shadow-indigo-500/20"
                                                        : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-white/50 dark:hover:bg-slate-700/50"
                                                }`}
                                            >
                                                <span>{opt.label}</span>
                                                <span
                                                    className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${
                                                        isActive
                                                            ? "bg-white/20 text-white"
                                                            : opt.count > 0
                                                            ? "bg-slate-200/80 dark:bg-slate-700 text-slate-700 dark:text-slate-300"
                                                            : "text-slate-300 dark:text-slate-600"
                                                    }`}
                                                >
                                                    {opt.count}
                                                </span>
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Waiting Guests Manifest List */}
                    {filteredWaitingTokens.length === 0 ? (
                        <div className="py-12 px-4 text-center">
                            <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 flex items-center justify-center mx-auto mb-3">
                                <UtensilsCrossed size={22} />
                            </div>
                            <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200">
                                No waiting parties found
                            </h3>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
                                {searchQuery || paxFilter !== "all"
                                    ? "No parties match the selected search query or pax count filters."
                                    : "The dining waitlist is currently empty. Guests will appear here as they register."}
                            </p>
                            {(searchQuery || paxFilter !== "all") && (
                                <button
                                    type="button"
                                    onClick={() => { setSearchQuery(""); setPaxFilter("all"); }}
                                    className="mt-3 px-3 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors border border-slate-200 dark:border-slate-700"
                                >
                                    Reset Filters
                                </button>
                            )}
                        </div>
                    ) : (
                        <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                            {/* Table Column Headers */}
                            <div className="hidden md:grid grid-cols-12 gap-4 px-6 py-2.5 bg-slate-50/70 dark:bg-slate-800/40 border-b border-slate-100 dark:border-slate-800/80 text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 select-none">
                                <div className="col-span-12 md:col-span-3">Guest & Token</div>
                                <div className="col-span-6 md:col-span-2">Party Size</div>
                                <div className="col-span-6 md:col-span-3">Contact</div>
                                <div className="col-span-6 md:col-span-2">Wait Time</div>
                                <div className="col-span-6 md:col-span-2 text-right">Action</div>
                            </div>

                            {filteredWaitingTokens.map((token) => {
                                const partyPax = getTokenPax(token);
                                const waitInfo = formatPaperWaitDuration(token.created_at);
                                const isSeating = seatingTokenId === token.id;
                                const initial = getContactInitial(token.customer_name);
                                const avatarColor = getContactAvatarColor(token.customer_name || String(token.token_number));

                                const fittingVacantTables = vacantTables
                                    .filter(t => t.capacity >= partyPax)
                                    .sort((a, b) => a.capacity - b.capacity);
                                const bestVacantTable = fittingVacantTables[0] || null;
                                const bestSharedTable = !bestVacantTable
                                    ? tables
                                        .filter((t) => {
                                            const ov = tableStatusOverrides[t.id];
                                            if (ov === "blocked" || ov === "held") return false;
                                            const occ = getTableOccupancy(t.id, t.capacity);
                                            return occ.isPartiallyOccupied && occ.spareSeats >= partyPax;
                                        })
                                        .sort((a, b) => getTableOccupancy(a.id, a.capacity).spareSeats - getTableOccupancy(b.id, b.capacity).spareSeats)[0] || null
                                    : null;
                                const fittingPreJoinedGroup = !bestVacantTable && !bestSharedTable
                                    ? preJoinedGroups
                                        .filter((grp) => grp.totalCapacity >= partyPax && grp.tableIds.every((id) => vacantTables.some((vt) => vt.id === id)))
                                        .sort((a, b) => a.totalCapacity - b.totalCapacity)[0] || null
                                    : null;

                                const hasAnyCompatibleTable = Boolean(bestVacantTable || bestSharedTable || fittingPreJoinedGroup) || tables.some(t => {
                                    const ov = tableStatusOverrides[t.id];
                                    if (ov === "blocked" || ov === "held") return false;
                                    const occ = getTableOccupancy(t.id, t.capacity);
                                    return occ.isVacant || occ.spareSeats >= partyPax;
                                });
                                const displayPhone = formatDisplayPhone(token.customer_phone);

                                return (
                                    <div
                                        key={token.id}
                                        className="px-4 sm:px-6 py-3.5 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors grid grid-cols-12 gap-4 items-center"
                                    >
                                        {/* 1. Guest & Token */}
                                        <div className="col-span-12 md:col-span-3 flex items-center gap-2.5 min-w-0">
                                            {/* Token Number Badge */}
                                            <div className="h-9 min-w-[52px] px-2.5 rounded-xl flex items-center justify-center font-mono font-extrabold text-xs leading-none bg-[#F0EEFF] dark:bg-[#513BFA]/20 text-[#513BFA] dark:text-[#C4B5FD] select-none shrink-0">
                                                #{prefix}{token.token_number}
                                            </div>

                                            {/* Identity Stack */}
                                            <div className="min-w-0 flex flex-col justify-center">
                                                <div className="flex items-center gap-1.5 flex-wrap leading-tight">
                                                    <span className="text-sm font-bold text-slate-900 dark:text-white truncate leading-tight">
                                                        {token.customer_name || "Guest"}
                                                    </span>
                                                    {token.entry_type && token.entry_type !== "manual" && (
                                                        <span className="text-[9px] uppercase font-bold tracking-wider text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/60 px-1.5 py-0.2 rounded">
                                                            {token.entry_type}
                                                        </span>
                                                    )}
                                                </div>
                                            </div>
                                        </div>

                                        {/* 2. Party Size */}
                                        <div className="col-span-6 md:col-span-2 flex items-center">
                                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700/80">
                                                <Users size={12} className="text-slate-400 dark:text-slate-500" />
                                                <span>{partyPax} Pax</span>
                                            </span>
                                        </div>

                                        {/* 3. Contact */}
                                        <div className="col-span-6 md:col-span-3 flex items-center">
                                            {displayPhone ? (
                                                <a
                                                    href={`tel:${displayPhone}`}
                                                    className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 font-medium transition-colors"
                                                >
                                                    <Phone size={12} className="text-slate-400" />
                                                    <span>{displayPhone}</span>
                                                </a>
                                            ) : (
                                                <span className="text-xs text-slate-400">No phone</span>
                                            )}
                                        </div>

                                        {/* 4. Wait Time */}
                                        <div className="col-span-6 md:col-span-2 flex items-center">
                                            <span className="inline-flex items-center gap-1.5 text-xs font-medium">
                                                <span className={`w-1.5 h-1.5 rounded-full ${
                                                    waitInfo.severity === "high"
                                                        ? "bg-rose-500"
                                                        : waitInfo.severity === "medium"
                                                        ? "bg-amber-500"
                                                        : "bg-emerald-500"
                                                }`} />
                                                <Clock size={12} className="text-slate-400" />
                                                <span className={
                                                    waitInfo.severity === "high"
                                                        ? "text-rose-600 dark:text-rose-400 font-semibold"
                                                        : waitInfo.severity === "medium"
                                                        ? "text-amber-600 dark:text-amber-400 font-semibold"
                                                        : "text-slate-600 dark:text-slate-300"
                                                }>
                                                    {waitInfo.text}
                                                </span>
                                            </span>
                                        </div>

                                        {/* 5. Action */}
                                        {/* 5. Action */}
                                        <div className="col-span-6 md:col-span-2 flex items-center justify-end gap-1.5">
                                            {fittingPreJoinedGroup ? (
                                                <button
                                                    type="button"
                                                    onClick={() => void handleSeatWaitingToken(token, fittingPreJoinedGroup.tableIds[0], fittingPreJoinedGroup)}
                                                    disabled={isSeating || isReadOnly || isPaused}
                                                    className="h-9 px-3 bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white rounded-xl text-xs font-bold shadow-sm shadow-indigo-500/25 transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50 select-none whitespace-nowrap"
                                                >
                                                    {isSeating ? (
                                                        <>
                                                            <Loader2 size={13} className="animate-spin" />
                                                            <span>Seating...</span>
                                                        </>
                                                    ) : (
                                                        <>
                                                            <Link2 size={13} />
                                                            <span>Seat {fittingPreJoinedGroup.tableIds.map((id) => `T${id}`).join("+")} ({fittingPreJoinedGroup.totalCapacity}p)</span>
                                                        </>
                                                    )}
                                                </button>
                                            ) : hasAnyCompatibleTable ? (
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        const defaultTable = bestVacantTable || bestSharedTable;
                                                        setAssignTableToken(token);
                                                        setModalSelectedTableIds(defaultTable ? [defaultTable.id] : []);
                                                        setLockedBaseTableIds([]);
                                                        setModalTableFilter(defaultTable ? "vacant" : "all");
                                                        setModalTableSearch("");
                                                    }}
                                                    disabled={isSeating || isReadOnly || isPaused}
                                                    className={`h-9 px-3.5 active:scale-[0.98] text-white rounded-xl text-xs font-bold shadow-sm transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50 select-none whitespace-nowrap ${
                                                        !bestVacantTable && bestSharedTable
                                                            ? "bg-teal-600 hover:bg-teal-700 shadow-teal-500/25"
                                                            : "bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 shadow-indigo-500/25 hover:shadow-indigo-500/35"
                                                    }`}
                                                >
                                                    {isSeating ? (
                                                        <>
                                                            <Loader2 size={13} className="animate-spin" />
                                                            <span>Seating...</span>
                                                        </>
                                                    ) : !bestVacantTable && bestSharedTable ? (
                                                        <>
                                                            <Users size={13} />
                                                            <span>Share Table</span>
                                                        </>
                                                    ) : (
                                                        <>
                                                            <UtensilsCrossed size={13} />
                                                            <span>Choose Table</span>
                                                        </>
                                                    )}
                                                </button>
                                            ) : (
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setAssignTableToken(token);
                                                        setModalSelectedTableIds([]);
                                                        setLockedBaseTableIds([]);
                                                        setModalTableFilter("all");
                                                        setModalTableSearch("");
                                                    }}
                                                    disabled={isSeating || isReadOnly || isPaused}
                                                    className="h-9 px-3 bg-amber-50 hover:bg-amber-100/80 dark:bg-amber-950/40 dark:hover:bg-amber-900/50 text-amber-800 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/60 rounded-xl text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer shadow-2xs select-none whitespace-nowrap"
                                                    title="All tables are occupied. Click to inspect turns or join tables."
                                                >
                                                    <Clock size={13} className="text-amber-600 dark:text-amber-400" />
                                                    <span>Join / View Tables</span>
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            )}

            {/* ========================================================================= */}
            {/* ========================================================================= */}
            {/* INLINE TABLE CAPACITY EDIT MODAL */}
            {/* ========================================================================= */}
            {editingCapacityTable && (
                <TablePaymentDialog busy={isSavingCapacity} onClose={() => setEditingCapacityTable(null)} titleId="edit-table-title">
                    <div className="flex items-start justify-between gap-4">
                        <div className="min-w-0">
                            <h2 id="edit-table-title" className="text-lg font-semibold tracking-tight text-slate-900 dark:text-white">Edit table details</h2>
                            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Update the name, zone and seating capacity.</p>
                        </div>
                        <button type="button" aria-label="Close edit table details" disabled={isSavingCapacity} onClick={() => setEditingCapacityTable(null)}
                            className="grid size-10 shrink-0 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-indigo-500 disabled:opacity-50 dark:text-slate-400 dark:hover:bg-slate-800">
                            <X size={18} aria-hidden="true" />
                        </button>
                    </div>

                    <form className="mt-6 space-y-5" onSubmit={(event) => { event.preventDefault(); void handleSaveCapacity(); }}>
                        <div>
                            <label htmlFor="edit-table-name" className="block text-sm font-medium text-slate-700 dark:text-slate-200">Table name</label>
                            <input id="edit-table-name" ref={tableNameInputRef} type="text" value={newTableNameInput}
                                onChange={(event) => setNewTableNameInput(event.target.value)} placeholder={`e.g. Table ${editingCapacityTable.id}`} maxLength={30}
                                className="mt-2 h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:border-slate-600 dark:bg-slate-800 dark:text-white" />
                        </div>

                        <fieldset>
                            <legend id="dine-zone-options-label" className="text-sm font-medium text-slate-700 dark:text-slate-200">Dining zone</legend>
                            <div ref={zoneOptionsRef} role="group" aria-labelledby="dine-zone-options-label" className="mt-2 flex flex-wrap gap-2">
                                {availableSections.map((sec) => {
                                    const floorName = resolveFloorFullName(sec, currentLayout?.floors ?? []);
                                    const shortCode = getFloorAbbreviation(sec, currentLayout?.floors ?? []);
                                    return (
                                        <button key={sec} type="button" onClick={() => setNewSectionInput(sec)}
                                            aria-pressed={newSectionInput.toLowerCase() === sec.toLowerCase()} title={floorName}
                                            className={`min-h-10 rounded-lg border px-3 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 ${newSectionInput.toLowerCase() === sec.toLowerCase()
                                                ? "border-indigo-600 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950 dark:text-indigo-200"
                                                : "border-slate-300 text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800"}`}>
                                            {floorName} ({shortCode})
                                        </button>
                                    );
                                })}
                            </div>
                        </fieldset>

                        <fieldset>
                            <legend className="text-sm font-medium text-slate-700 dark:text-slate-200">Seating capacity</legend>
                            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Choose a preset or enter a value from 1 to 50.</p>
                            <div role="group" aria-label="Capacity presets" className="mt-3 grid grid-cols-4 gap-2">
                                {[2, 4, 6, 8, 10, 12, 14, 16].map((preset) => (
                                    <button key={preset} type="button" onClick={() => setNewCapacityInput(preset)} aria-pressed={newCapacityInput === preset}
                                        className={`min-h-10 rounded-lg border text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 ${newCapacityInput === preset
                                            ? "border-indigo-600 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950 dark:text-indigo-200"
                                            : "border-slate-300 text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800"}`}>
                                        {preset}
                                    </button>
                                ))}
                            </div>
                            <div className="mt-3 flex items-center gap-2">
                                <button type="button" aria-label="Decrease seating capacity" disabled={newCapacityInput <= 1}
                                    onClick={() => setNewCapacityInput((prev) => Math.max(1, prev - 1))}
                                    className="grid size-11 shrink-0 place-items-center rounded-lg border border-slate-300 text-lg text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800">−</button>
                                <input ref={capacityInputRef} aria-label="Seating capacity" type="number" min={1} max={50} value={newCapacityInput}
                                    onChange={(event) => setNewCapacityInput(Math.max(1, parseInt(event.target.value) || 1))}
                                    className="h-11 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 text-center text-sm font-semibold tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:border-slate-600 dark:bg-slate-800 dark:text-white" />
                                <button type="button" aria-label="Increase seating capacity" disabled={newCapacityInput >= 50}
                                    onClick={() => setNewCapacityInput((prev) => Math.min(50, prev + 1))}
                                    className="grid size-11 shrink-0 place-items-center rounded-lg border border-slate-300 text-lg text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800">+</button>
                            </div>
                        </fieldset>

                        <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-700">
                            <button type="button" disabled={isSavingCapacity} onClick={() => setEditingCapacityTable(null)}
                                className="min-h-11 rounded-lg px-4 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:text-slate-200 dark:hover:bg-slate-800">Cancel</button>
                            <button type="submit" disabled={isSavingCapacity}
                                className="min-h-11 rounded-lg bg-indigo-600 px-4 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">
                                {isSavingCapacity ? "Saving…" : "Save changes"}
                            </button>
                        </div>
                    </form>
                </TablePaymentDialog>
            )}

            {/* ========================================================================= */}
            {/* JOIN NEIGHBORING TABLE MODAL                                               */}
            {/* ========================================================================= */}
            {joinTargetTable && (
                <ModalPortal>
                    <div
                        className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-slate-950/70 dark:bg-black/80 backdrop-blur-md transition-all animate-in fade-in duration-200"
                        onClick={() => { setJoinTargetTable(null); setSelectedJoinTableId(null); }}
                    >
                        <div
                            className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/90 dark:border-slate-800 max-w-sm w-full p-6 shadow-[0_25px_50px_-12px_rgba(0,0,0,0.35)] animate-in zoom-in-95 duration-200"
                            onClick={(e) => e.stopPropagation()}
                        >
                            <div className="flex items-center justify-between mb-3.5">
                                <div className="flex items-center gap-2">
                                    <div className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                                        <Link2 size={16} />
                                    </div>
                                    <div>
                                        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                                            Join Neighboring Table
                                        </h3>
                                        <p className="text-xs text-slate-500 dark:text-slate-400">
                                            {joinTargetTable.token
                                                ? <>Connect to <strong>{joinTargetTable.currentTableName}</strong> (Party #{prefix}{joinTargetTable.token.token_number})</>
                                                : <>Join adjacent table to <strong>{joinTargetTable.currentTableName}</strong></>}
                                        </p>
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => { setJoinTargetTable(null); setSelectedJoinTableId(null); }}
                                    className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1 rounded-lg"
                                >
                                    <X size={16} />
                                </button>
                            </div>

                            {(() => {
                                const candidates = getSortedNeighborCandidates(
                                    joinTargetTable.currentTableId,
                                    vacantTables,
                                    currentLayout?.floors ?? []
                                );
                                const isSelectionValid = Boolean(selectedJoinTableId && candidates.some(c => c.id === selectedJoinTableId));
                                return (
                                    <>
                                        <div className="mb-4">
                                            <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-2">
                                                Neighboring Vacant Tables (Closest First):
                                            </label>
                                            {candidates.length === 0 ? (
                                                <div className="p-4 rounded-xl border border-dashed border-slate-200 dark:border-slate-700 text-center text-xs text-slate-500 dark:text-slate-400">
                                                    No vacant tables available on this floor to join right now.
                                                </div>
                                            ) : (
                                                <div className="grid grid-cols-2 gap-2 max-h-48 overflow-y-auto pr-1">
                                                    {candidates.map(vt => (
                                                        <button
                                                            key={vt.id}
                                                            type="button"
                                                            onClick={() => setSelectedJoinTableId(vt.id)}
                                                            className={`p-2.5 rounded-xl border text-left transition-all ${selectedJoinTableId === vt.id
                                                                ? "bg-indigo-50 dark:bg-indigo-950/50 border-indigo-500 ring-2 ring-indigo-500/20 shadow-xs"
                                                                : "bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-slate-300"
                                                                }`}
                                                        >
                                                            <div className="flex items-center justify-between gap-1">
                                                                <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                                                    {vt.name || `Table ${vt.id}`}
                                                                </span>
                                                                {vt.isNeighbor && (
                                                                    <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 shrink-0">
                                                                        Neighbor
                                                                    </span>
                                                                )}
                                                            </div>
                                                            <div className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-0.5">
                                                                {vt.capacity} Chairs · {getFloorAbbreviation(vt.section, currentLayout?.floors ?? [])}
                                                            </div>
                                                        </button>
                                                    ))}
                                                </div>
                                            )}
                                        </div>

                                        <div className="flex items-center gap-2">
                                            <button
                                                type="button"
                                                onClick={() => { setJoinTargetTable(null); setSelectedJoinTableId(null); }}
                                                className="flex-1 py-2 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors"
                                            >
                                                Cancel
                                            </button>
                                            <button
                                                type="button"
                                                onClick={handleConfirmJoinTable}
                                                disabled={!isSelectionValid || isSubmittingJoin || isReadOnly || isPaused || (!joinTargetTable.token && !canEditLayout)}
                                                className="flex-1 py-2 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl shadow-xs transition-all disabled:opacity-50"
                                            >
                                                {isSubmittingJoin ? "Joining..." : "Join Tables"}
                                            </button>
                                        </div>
                                    </>
                                );
                            })()}
                        </div>
                    </div>
                </ModalPortal>
            )}

            {/* ========================================================================= */}
            {/* SHARED TABLE PARTY FREE PICKER MODAL                                      */}
            {/* ========================================================================= */}
            {freeSharedConfirm && (
                <ModalPortal>
                    <div
                        className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-slate-950/70 dark:bg-black/80 backdrop-blur-md transition-all animate-in fade-in duration-200"
                        onClick={() => setFreeSharedConfirm(null)}
                    >
                        <div
                            className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/90 dark:border-slate-800 max-w-md w-full p-6 shadow-[0_25px_50px_-12px_rgba(0,0,0,0.35)] animate-in zoom-in-95 duration-200"
                            onClick={(e) => e.stopPropagation()}
                        >
                            <div className="flex items-center justify-between mb-3.5">
                                <div>
                                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                                        Clear parties from {freeSharedConfirm.tableName}
                                    </h3>
                                    <p className="text-xs text-slate-500 dark:text-slate-400">
                                        Select the departing party so other seated guests remain on this table.
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setFreeSharedConfirm(null)}
                                    className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1 rounded-lg"
                                >
                                    <X size={16} />
                                </button>
                            </div>

                            {(() => {
                                const liveTbl = tables.find(t => t.id === freeSharedConfirm.tableId);
                                const liveOcc = getTableOccupancy(freeSharedConfirm.tableId, liveTbl?.capacity ?? 0);
                                const liveTokens = liveOcc.tokens;
                                const freeColors = assignGroupColors(liveTokens);
                                return (
                                    <>
                                        <div className="space-y-2.5 max-h-72 overflow-y-auto mb-4 pr-0.5">
                                            {liveTokens.length === 0 ? (
                                                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/70 text-center text-xs font-semibold text-slate-500 dark:text-slate-400">
                                                    All parties at this table have already been freed.
                                                </div>
                                            ) : liveTokens.map((tok) => {
                                                const phoneText = formatDisplayPhone(tok.customer_phone);
                                                const minsSeated = tok.served_at ? getElapsedMinutes(tok.served_at) : 0;
                                                const isPaid = tok.payment_status === "paid";
                                                const partyColor = freeColors[getTokenKey(tok)] || PARTY_GROUP_COLORS[0];
                                                return (
                                                    <div
                                                        key={getTokenKey(tok)}
                                                        className="flex items-center justify-between gap-2.5 p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80"
                                                    >
                                                        <div className="min-w-0 flex-1">
                                                            <div className="flex items-center gap-1.5 flex-wrap">
                                                                <span
                                                                    className="inline-flex items-center gap-1.5 font-mono text-xs font-black text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950 px-2 py-0.5 rounded-md"
                                                                    style={{ borderLeft: `3px solid ${partyColor}` }}
                                                                >
                                                                    <span
                                                                        className="w-2 h-2 rounded-full shrink-0"
                                                                        style={{ backgroundColor: partyColor }}
                                                                        aria-hidden="true"
                                                                    />
                                                                    #{prefix}{tok.token_number}
                                                                </span>
                                                                <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                                                    {tok.customer_name || "Guest"}
                                                                </span>
                                                                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                                                                    · {getTokenPax(tok)} Pax
                                                                </span>
                                                            </div>
                                                            <div className="mt-1 flex items-center gap-2 flex-wrap text-[10.5px] font-semibold text-slate-500 dark:text-slate-400">
                                                                {phoneText && (
                                                                    <span className="inline-flex items-center gap-1 font-mono">
                                                                        <Phone size={10} />
                                                                        {phoneText}
                                                                    </span>
                                                                )}
                                                                {minsSeated > 0 && (
                                                                    <span className="inline-flex items-center gap-1">
                                                                        <Clock size={10} />
                                                                        {formatMinutes(minsSeated)} seated
                                                                    </span>
                                                                )}
                                                                {isPaid ? (
                                                                    <span className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
                                                                        Bill Paid
                                                                    </span>
                                                                ) : tok.payment_status === "unpaid" ? (
                                                                    <span className="px-1.5 py-0.5 rounded bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300">
                                                                        Bill Unpaid
                                                                    </span>
                                                                ) : (
                                                                    <span className="px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300">
                                                                        No Bill Given
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </div>
                                                        <button
                                                            type="button"
                                                            disabled={isReadOnly || loadingTable !== null}
                                                            onClick={async () => {
                                                                const tblId = freeSharedConfirm.tableId;
                                                                const tblName = freeSharedConfirm.tableName;
                                                                const ok = await handleFreeSingleParty(tok, tblId, tblName);
                                                                if (!ok) return;
                                                                const remaining = liveTokens.filter((item) => getTokenKey(item) !== getTokenKey(tok));
                                                                setFreeSharedConfirm(remaining.length > 0 ? { tableId: tblId, tableName: tblName, tokens: remaining } : null);
                                                            }}
                                                            className={`px-3 py-1.5 rounded-xl text-white text-xs font-bold shrink-0 cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                                                                isPaid
                                                                    ? "bg-emerald-600 hover:bg-emerald-700"
                                                                    : "bg-slate-400 hover:bg-rose-600 dark:bg-slate-600 dark:hover:bg-rose-600"
                                                            }`}
                                                        >
                                                            Clear #{prefix}{tok.token_number}
                                                        </button>
                                                    </div>
                                                );
                                            })}
                                        </div>

                                        <div className="flex flex-col gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                                            {liveTokens.length > 1 && (
                                                <button
                                                    type="button"
                                                    disabled={isReadOnly || loadingTable !== null}
                                                    onClick={() => {
                                                        const { tableId, tableName } = freeSharedConfirm;
                                                        const unpaidTokens = getUnpaidTokens(liveTokens);
                                                        if (unpaidTokens.length > 0) {
                                                            setUnpaidWarningModal({
                                                                tableId,
                                                                tableName: liveOcc.groupTableIds.length > 1
                                                                    ? liveOcc.groupTableIds.map(id => tables.find(t => t.id === id)?.name || `T${id}`).join(" + ")
                                                                    : tableName,
                                                                unpaidTokens,
                                                                groupTableIds: liveOcc.groupTableIds,
                                                            });
                                                            return;
                                                        }
                                                        setFreeSharedConfirm(null);
                                                        if (liveOcc.groupTableIds.length > 1) {
                                                            void freeAllJoinedTables(liveOcc.groupTableIds);
                                                        } else {
                                                            void freeSingleTable(tableId, tableName);
                                                        }
                                                    }}
                                                    className="w-full py-2 px-3 text-xs font-bold text-rose-700 dark:text-rose-300 bg-rose-50 hover:bg-rose-800 dark:bg-rose-950/40 dark:hover:bg-rose-900/50 rounded-xl transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                                                >
                                                    Clear entire table ({liveTokens.length} parties)
                                                </button>
                                            )}
                                            <button
                                                type="button"
                                                onClick={() => setFreeSharedConfirm(null)}
                                                className="w-full py-1.5 text-xs font-semibold text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
                                            >
                                                {liveTokens.length <= 1 ? "Done — Keep Remaining Guests" : "Cancel"}
                                            </button>
                                        </div>
                                    </>
                                );
                            })()}
                        </div>
                    </div>
                </ModalPortal>
            )}

            {/* ========================================================================= */}
            {/* SHARED TABLE BILL PAYMENT PICKER MODAL ("WHO PAID?")                     */}
            {/* ========================================================================= */}
            {paymentPickerModal && (
                <ModalPortal>
                    <TablePaymentDialog busy={updatingPaymentTokenIds.size > 0} onClose={() => setPaymentPickerModal(null)}>
                        <div className="flex items-center justify-between mb-3.5">
                            <div className="flex items-center gap-2">
                                <div className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                                    <CreditCard size={16} />
                                </div>
                                <div>
                                    <h3 id="table-payment-title" className="text-sm font-bold text-slate-900 dark:text-white">
                                        Who Paid the Bill? — {paymentPickerModal.tableName}
                                    </h3>
                                    <p className="text-xs text-slate-500 dark:text-slate-400">
                                        Mark bill payment individually for each party at this table.
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                aria-label="Close payment dialog"
                                disabled={updatingPaymentTokenIds.size > 0}
                                onClick={(event) => event.currentTarget.closest("dialog")?.close()}
                                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1 rounded-lg"
                            >
                                <X size={16} />
                            </button>
                        </div>

                        <div className="space-y-2.5 max-h-72 overflow-y-auto mb-4 pr-0.5">
                            {(() => {
                                const liveTbl = tables.find(t => t.id === paymentPickerModal.tableId);
                                const liveOcc = getTableOccupancy(paymentPickerModal.tableId, liveTbl?.capacity ?? 0);
                                const liveTokens = liveOcc.tokens;
                                const payColors = assignGroupColors(liveTokens);
                                if (liveTokens.length === 0) {
                                    return (
                                        <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/70 text-center text-xs font-semibold text-slate-500 dark:text-slate-400">
                                            No active parties remaining at this table.
                                        </div>
                                    );
                                }
                                return liveTokens.map((tok) => {
                                const tokKey = getTokenKey(tok);
                                const isPaid = tok.payment_status === "paid";
                                const isBusy = updatingPaymentTokenIds.has(tokKey);
                                const phoneText = formatDisplayPhone(tok.customer_phone);
                                const minsSeated = tok.served_at ? getElapsedMinutes(tok.served_at) : 0;
                                const partyColor = payColors[tokKey] || PARTY_GROUP_COLORS[0];
                                return (
                                    <div
                                        key={tokKey}
                                        className="flex items-center justify-between gap-2.5 p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80"
                                    >
                                        <div className="min-w-0 flex-1">
                                            <div className="flex items-center gap-1.5 flex-wrap">
                                                <span
                                                    className="inline-flex items-center gap-1.5 font-mono text-xs font-black text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950 px-2 py-0.5 rounded-md"
                                                    style={{ borderLeft: `3px solid ${partyColor}` }}
                                                >
                                                    <span
                                                        className="w-2 h-2 rounded-full shrink-0"
                                                        style={{ backgroundColor: partyColor }}
                                                        aria-hidden="true"
                                                    />
                                                    #{prefix}{tok.token_number}
                                                </span>
                                                <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                                    {tok.customer_name || "Guest"}
                                                </span>
                                                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                                                    · {getTokenPax(tok)} Pax
                                                </span>
                                            </div>
                                            <div className="mt-1 flex items-center gap-2 flex-wrap text-[10.5px] font-bold">
                                                {isPaid ? (
                                                    <span className="text-emerald-600 dark:text-emerald-400">Paid</span>
                                                ) : tok.payment_status === "unpaid" ? (
                                                    <span className="text-rose-600 dark:text-rose-400">Unpaid</span>
                                                ) : (
                                                    <span className="text-amber-600 dark:text-amber-400">No Bill Given</span>
                                                )}
                                                {phoneText && (
                                                    <span className="font-normal font-mono text-slate-500 dark:text-slate-400">
                                                        · {phoneText}
                                                    </span>
                                                )}
                                                {minsSeated > 0 && (
                                                    <span className="font-normal text-slate-500 dark:text-slate-400">
                                                        · {formatMinutes(minsSeated)} seated
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                        {!isPaid && tok.payment_status !== "unpaid" ? (
                                            <button
                                                type="button"
                                                disabled={isBusy || isReadOnly || !tok.id}
                                                onClick={async () => {
                                                    setPaymentTokenBusy(tokKey, true);
                                                    try {
                                                        await handleGiveBillSingleParty(tok, paymentPickerModal.tableId, paymentPickerModal.tableName);
                                                    } finally {
                                                        setPaymentTokenBusy(tokKey, false);
                                                    }
                                                }}
                                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold shrink-0 cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed bg-indigo-600 hover:bg-indigo-700 text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500"
                                            >
                                                <Receipt size={14} aria-hidden="true" />
                                                {isBusy ? "Saving..." : "Give bill"}
                                            </button>
                                        ) : (
                                            <button
                                                type="button"
                                                disabled={isBusy || isReadOnly || !tok.id}
                                                onClick={async () => {
                                                    const nextStatus: "paid" | "unpaid" = isPaid ? "unpaid" : "paid";
                                                    setPaymentTokenBusy(tokKey, true);
                                                    try {
                                                        await handleUpdatePaymentStatus(tok.id, nextStatus);
                                                    } finally {
                                                        setPaymentTokenBusy(tokKey, false);
                                                    }
                                                }}
                                                className={`inline-flex items-center gap-1.5 border px-3 py-1.5 rounded-xl text-xs font-bold shrink-0 cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 ${isPaid ? "border-slate-300 text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800" : "border-rose-700 bg-rose-700 text-white hover:bg-rose-800 dark:border-rose-400 dark:bg-rose-400 dark:text-slate-950 dark:hover:bg-rose-300"}`}
                                            >
                                                {!isPaid && <Check size={14} aria-hidden="true" />}
                                                {isBusy ? "Saving..." : isPaid ? "Undo paid" : "Mark paid"}
                                            </button>
                                        )}
                                    </div>
                                );
                            });
                            })()}
                        </div>

                        <button
                            type="button"
                            disabled={updatingPaymentTokenIds.size > 0}
                            onClick={(event) => event.currentTarget.closest("dialog")?.close()}
                            className="w-full py-2 text-xs font-bold text-slate-700 dark:text-slate-200 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 rounded-xl transition-colors cursor-pointer"
                        >
                            Done
                        </button>
                    </TablePaymentDialog>
                </ModalPortal>
            )}

            {/* ========================================================================= */}
            {/* ========================================================================= */}
            {/* BILL NOT PAID WARNING MODAL (Blocks freeing until all bills are Paid)     */}
            {/* ========================================================================= */}
            {unpaidWarningModal && (
                <ModalPortal>
                    <div
                        className="fixed inset-0 z-[100000] flex items-center justify-center p-4 bg-[#151B35]/60 dark:bg-black/80 backdrop-blur-sm transition-all animate-in fade-in duration-200"
                        onClick={() => setUnpaidWarningModal(null)}
                    >
                        <div
                            role="alertdialog"
                            aria-labelledby="unpaid-bill-title"
                            className="bg-white dark:bg-slate-900 rounded-3xl border border-[#E6E4F8] dark:border-slate-800 max-w-md w-full p-6 shadow-[0_25px_50px_-12px_rgba(21,27,53,0.3)] animate-in zoom-in-95 duration-200"
                            onClick={(e) => e.stopPropagation()}
                        >
                            {(() => {
                                const liveByKey = new Map<string, ServingToken>();
                                for (const gid of unpaidWarningModal.groupTableIds) {
                                    const t = tables.find(x => x.id === gid);
                                    for (const tok of getTableOccupancy(gid, t?.capacity ?? 0).tokens) {
                                        liveByKey.set(getTokenKey(tok), tok);
                                    }
                                }
                                const combinedWarningTokens: ServingToken[] = [];
                                const seenWarn = new Set<string>();
                                for (const snapTok of unpaidWarningModal.unpaidTokens) {
                                    const k = getTokenKey(snapTok);
                                    seenWarn.add(k);
                                    combinedWarningTokens.push(liveByKey.get(k) ?? snapTok);
                                }
                                for (const [k, liveTok] of liveByKey.entries()) {
                                    if (!seenWarn.has(k) && liveTok.payment_status !== "paid") {
                                        combinedWarningTokens.push(liveTok);
                                    }
                                }
                                const allSettled = combinedWarningTokens.every((tok) => tok.payment_status === "paid");
                                const warnColors = assignGroupColors(combinedWarningTokens);
                                return (
                                    <>
                                        <div className="flex items-start justify-between gap-3 mb-4">
                                            <div className="flex items-start gap-3">
                                                <div className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
                                                    allSettled
                                                        ? "bg-emerald-50 dark:bg-emerald-950/60 text-[#10B981]"
                                                        : "bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400"
                                                }`}>
                                                    {allSettled ? <CheckCircle2 size={20} /> : <AlertTriangle size={20} />}
                                                </div>
                                                <div>
                                                    <h3 id="unpaid-bill-title" className="text-base font-extrabold text-[#151B35] dark:text-white">
                                                        {allSettled ? "All Bills Paid" : "Bill Has Not Been Paid"}
                                                    </h3>
                                                    <p className="text-xs text-[#71809F] dark:text-slate-400 mt-0.5 leading-relaxed">
                                                        {allSettled
                                                            ? `All parties at ${unpaidWarningModal.tableName} are marked Paid. You can now free this table.`
                                                            : `${unpaidWarningModal.tableName} cannot be freed yet. Please give the bill and mark payment as Paid first.`}
                                                    </p>
                                                </div>
                                            </div>
                                            <button
                                                type="button"
                                                aria-label="Close warning"
                                                onClick={() => setUnpaidWarningModal(null)}
                                                className="text-[#71809F] hover:text-[#151B35] dark:text-slate-400 dark:hover:text-white p-1.5 rounded-xl hover:bg-[#F0EEFF] dark:hover:bg-slate-800 cursor-pointer"
                                            >
                                                <X size={16} />
                                            </button>
                                        </div>

                                        <div className="space-y-2 max-h-64 overflow-y-auto mb-5 pr-0.5">
                                            {combinedWarningTokens.map((tok) => {
                                                const tokKey = getTokenKey(tok);
                                                const isPaid = tok.payment_status === "paid";
                                                const isUnpaid = tok.payment_status === "unpaid";
                                                const isBusy = updatingPaymentTokenIds.has(tokKey);
                                                const partyColor = warnColors[tokKey] || PARTY_GROUP_COLORS[0];
                                                return (
                                                    <div
                                                        key={tokKey}
                                                        className="flex items-center justify-between gap-2.5 p-3 rounded-2xl bg-[#F7F8FC] dark:bg-slate-800/70 border border-[#E6E8F5] dark:border-slate-700/80"
                                                    >
                                                        <div className="min-w-0 flex-1">
                                                            <div className="flex items-center gap-1.5 flex-wrap">
                                                                <span
                                                                    className="inline-flex items-center gap-1.5 font-mono text-xs font-extrabold text-[#513BFA] dark:text-[#C4B5FD] bg-[#F0EEFF] dark:bg-[#513BFA]/20 px-2 py-0.5 rounded-md"
                                                                    style={{ borderLeft: `3px solid ${partyColor}` }}
                                                                >
                                                                    <span
                                                                        className="w-2 h-2 rounded-full shrink-0"
                                                                        style={{ backgroundColor: partyColor }}
                                                                        aria-hidden="true"
                                                                    />
                                                                    #{prefix}{tok.token_number}
                                                                </span>
                                                                <span className="text-xs font-bold text-[#151B35] dark:text-white truncate">
                                                                    {tok.customer_name || "Guest"}
                                                                </span>
                                                                <span className="text-[11px] font-semibold text-[#71809F] dark:text-slate-400">
                                                                    · {getTokenPax(tok)} Pax
                                                                </span>
                                                            </div>
                                                            <div className="mt-1 text-[10.5px] font-bold">
                                                                {isPaid ? (
                                                                    <span className="text-[#10B981]">Bill Paid</span>
                                                                ) : isUnpaid ? (
                                                                    <span className="text-rose-600 dark:text-rose-400">Bill Unpaid</span>
                                                                ) : (
                                                                    <span className="text-amber-600 dark:text-amber-400">No Bill Given Yet</span>
                                                                )}
                                                            </div>
                                                        </div>
                                                        {isPaid ? (
                                                            <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-[#10B981] text-xs font-bold shrink-0">
                                                                <Check size={12} strokeWidth={3} />
                                                                Paid
                                                            </span>
                                                        ) : !isUnpaid ? (
                                                            <button
                                                                type="button"
                                                                disabled={isBusy || isReadOnly || !tok.id}
                                                                onClick={async () => {
                                                                    setPaymentTokenBusy(tokKey, true);
                                                                    try {
                                                                        await handleGiveBillSingleParty(tok, unpaidWarningModal.tableId, unpaidWarningModal.tableName);
                                                                    } finally {
                                                                        setPaymentTokenBusy(tokKey, false);
                                                                    }
                                                                }}
                                                                className="px-3 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold shrink-0 cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                                            >
                                                                {isBusy ? "Saving..." : "Give Bill"}
                                                            </button>
                                                        ) : (
                                                            <button
                                                                type="button"
                                                                disabled={isBusy || isReadOnly || !tok.id}
                                                                onClick={async () => {
                                                                    setPaymentTokenBusy(tokKey, true);
                                                                    try {
                                                                        await handleUpdatePaymentStatus(tok.id, "paid");
                                                                    } finally {
                                                                        setPaymentTokenBusy(tokKey, false);
                                                                    }
                                                                }}
                                                                className="px-3 py-1.5 rounded-xl bg-[#10B981] hover:bg-[#059669] text-white text-xs font-bold shrink-0 cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                                            >
                                                                {isBusy ? "Saving..." : "Mark Paid"}
                                                            </button>
                                                        )}
                                                    </div>
                                                );
                                            })}
                                        </div>

                                        <button
                                            type="button"
                                            onClick={() => setUnpaidWarningModal(null)}
                                            className={`w-full py-2.5 text-xs font-bold rounded-xl transition-colors cursor-pointer ${
                                                allSettled
                                                    ? "bg-[#513BFA] hover:bg-[#432EE0] text-white"
                                                    : "bg-[#F4F5FB] hover:bg-[#ECEEF7] dark:bg-slate-800 dark:hover:bg-slate-700 text-[#151B35] dark:text-slate-200"
                                            }`}
                                        >
                                            {allSettled ? "Done — Ready to Free" : "Close"}
                                        </button>
                                    </>
                                );
                            })()}
                        </div>
                    </div>
                </ModalPortal>
            )}

            {/* ========================================================================= */}
            {/* FREE JOINED TABLES CONFIRMATION MODAL */}
            {/* ========================================================================= */}
            {freeMergedConfirm && (() => {
                const liveMergedToken =
                    allServingTokens.find((t) => getTokenKey(t) === getTokenKey(freeMergedConfirm.token)) ??
                    freeMergedConfirm.token;
                const liveTableIds = getTokenAllActiveTables(liveMergedToken);
                const resolvedIds = liveTableIds.length > 0 ? liveTableIds : freeMergedConfirm.tableIds;
                return (
                <ModalPortal>
                    <div
                        className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-slate-950/70 dark:bg-black/80 backdrop-blur-md transition-all animate-in fade-in duration-200"
                        onClick={() => setFreeMergedConfirm(null)}
                    >
                        <div
                            className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/90 dark:border-slate-800 max-w-sm w-full p-6 shadow-[0_25px_50px_-12px_rgba(0,0,0,0.35)] animate-in zoom-in-95 duration-200"
                            onClick={(e) => e.stopPropagation()}
                        >
                            <div className="flex items-center gap-3 mb-3">
                                <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                                    <Utensils size={18} />
                                </div>
                                <div>
                                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                                        Clear joined tables?
                                    </h3>
                                    <p className="text-xs text-slate-500 dark:text-slate-400">
                                        Party #{prefix}{liveMergedToken.token_number} is seated across tables:{" "}
                                        <strong>{resolvedIds.map(id => tables.find(t => t.id === id)?.name || `T${id}`).join(" + ")}</strong>
                                    </p>
                                </div>
                            </div>

                            <p className="text-xs text-slate-600 dark:text-slate-300 mb-4">
                                Would you like to clear and free all joined tables together, or only this table?
                            </p>

                            <div className="flex flex-col gap-2">
                                <button
                                    type="button"
                                    disabled={isReadOnly || loadingTable !== null}
                                    onClick={() => freeAllJoinedTables(resolvedIds)}
                                    className="w-full py-2.5 px-3 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl shadow-xs transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                                >
                                    Free All Joined Tables ({resolvedIds.map(id => `T${id}`).join("+")})
                                </button>
                                <button
                                    type="button"
                                    disabled={isReadOnly || loadingTable !== null}
                                    onClick={() => {
                                        const tblId = freeMergedConfirm.clickedTableId;
                                        const tblName = freeMergedConfirm.clickedTableName;
                                        setFreeMergedConfirm(null);
                                        freeSingleTable(tblId, tblName);
                                    }}
                                    className="w-full py-2 px-3 text-xs font-bold text-slate-700 dark:text-slate-200 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 rounded-xl transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                                >
                                    Free Only {freeMergedConfirm.clickedTableName}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setFreeMergedConfirm(null)}
                                    className="w-full py-1.5 text-xs font-semibold text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 transition-colors cursor-pointer"
                                >
                                    Cancel
                                </button>
                            </div>
                        </div>
                    </div>
                </ModalPortal>
                );
            })()}

            {/* ========================================================================= */}
            {/* UNIFIED TABLE SEATING & CUSTOM MERGE MODAL (SCENARIO 2 - METHOD 2) */}
            {/* ========================================================================= */}
            {assignTableToken && (() => {
                const partyPax = getTokenPax(assignTableToken);
                const selectedTables = tables.filter(t => modalSelectedTableIds.includes(t.id));
                const totalChairs = selectedTables.reduce((sum, t) => sum + t.capacity, 0);
                const isMerged = selectedTables.length > 1;
                const fits = totalChairs >= partyPax;

                const hasLockedBase = lockedBaseTableIds.length > 0;
                const lockedLabels = lockedBaseTableIds
                    .map((id) => tables.find((t) => t.id === id)?.name || `Table ${id}`)
                    .join(" + ");

                // Intelligent Filtering & Sorting with Shared & Blocked/Held Table Awareness
                const rawFiltered = tables.filter(t => {
                    const isLocked = lockedBaseTableIds.includes(t.id);
                    const ov = tableStatusOverrides[t.id];
                    const isBlockedOrHeld = ov === "blocked" || ov === "held";
                    const occ = getTableOccupancy(t.id, t.capacity);
                    if (modalTableFilter === "vacant") {
                        if (isLocked) return true;
                        // In "Available" tab: exclude blocked/held, include vacant OR (when not locked-joining) non-bench-full partially occupied tables (extra chairs allowed!)
                        if (isBlockedOrHeld) return false;
                        if (hasLockedBase) return occ.isVacant;
                        if (!occ.isVacant && (!occ.isPartiallyOccupied || occ.isBenchFull)) return false;
                    }
                    if (modalTableFilter === "occupied") {
                        if (occ.isVacant) return false;
                    }
                    if (modalTableSearch.trim()) {
                        const q = modalTableSearch.trim().toLowerCase().replace(/^#/, "");
                        const name = (t.name || `Table ${t.id}`).toLowerCase();
                        const idStr = String(t.id);
                        const shortTag = `t${t.id}`;
                        if (!name.includes(q) && !idStr.includes(q) && !shortTag.includes(q)) return false;
                    }
                    return true;
                });

                // Sort: Pinned/locked base tables first, then available matching tables, blocked/held last
                const modalTables = [...rawFiltered].sort((a, b) => {
                    const aLocked = lockedBaseTableIds.includes(a.id);
                    const bLocked = lockedBaseTableIds.includes(b.id);
                    if (aLocked !== bLocked) return aLocked ? -1 : 1;

                    const aOv = tableStatusOverrides[a.id];
                    const bOv = tableStatusOverrides[b.id];
                    const aBlocked = aOv === "blocked" || aOv === "held";
                    const bBlocked = bOv === "blocked" || bOv === "held";
                    if (aBlocked !== bBlocked) return aBlocked ? 1 : -1;

                    const aOcc = getTableOccupancy(a.id, a.capacity);
                    const bOcc = getTableOccupancy(b.id, b.capacity);
                    const aAvailableSeats = aOcc.isVacant ? a.capacity : aOcc.spareSeats;
                    const bAvailableSeats = bOcc.isVacant ? b.capacity : bOcc.spareSeats;
                    const aFits = !aBlocked && aAvailableSeats >= partyPax;
                    const bFits = !bBlocked && bAvailableSeats >= partyPax;

                    if (aFits && !bFits) return -1;
                    if (!aFits && bFits) return 1;

                    if (aFits && bFits) {
                        const aExact = aAvailableSeats === partyPax;
                        const bExact = bAvailableSeats === partyPax;
                        if (aExact && !bExact) return -1;
                        if (!aExact && bExact) return 1;
                        return aAvailableSeats - bAvailableSeats; // Closest fit first
                    }

                    if (aOcc.isVacant && !bOcc.isVacant) return -1;
                    if (!aOcc.isVacant && bOcc.isVacant) return 1;

                    return a.id - b.id;
                });

                const availableForPartyCount = tables.filter(t => {
                    if (lockedBaseTableIds.includes(t.id)) return true;
                    const ov = tableStatusOverrides[t.id];
                    if (ov === "blocked" || ov === "held") return false;
                    const occ = getTableOccupancy(t.id, t.capacity);
                    if (hasLockedBase) return occ.isVacant;
                    return occ.isVacant || (occ.isPartiallyOccupied && !occ.isBenchFull);
                }).length;
                const occupiedCount = tables.filter(t => {
                    const occ = getTableOccupancy(t.id, t.capacity);
                    return !occ.isVacant;
                }).length;

                return (
                    <ModalPortal>
                        <div
                            className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-[#151B35]/55 dark:bg-black/80 backdrop-blur-sm transition-all animate-in fade-in duration-200"
                            onClick={(e) => {
                                if (e.target === e.currentTarget) {
                                    closeSelectTableModal();
                                }
                            }}
                        >
                        <div
                            className="bg-white dark:bg-slate-900 rounded-3xl border border-[#E6E4F8] dark:border-slate-800 max-w-2xl w-full p-5 sm:p-6 shadow-[0_24px_60px_-12px_rgba(21,27,53,0.25)] flex flex-col max-h-[90vh] animate-in zoom-in-95 duration-200"
                            onClick={(e) => e.stopPropagation()}
                        >
                            {/* Modal Header */}
                            <div className="flex items-center justify-between pb-4 border-b border-[#ECEEF7] dark:border-slate-800">
                                <div className="flex items-center gap-3 min-w-0">
                                    <span className="h-9 min-w-[52px] px-2.5 rounded-xl bg-[#F0EEFF] dark:bg-[#513BFA]/20 text-[#513BFA] dark:text-[#C4B5FD] font-mono text-xs font-extrabold flex items-center justify-center shrink-0">
                                        #{prefix}{assignTableToken.token_number}
                                    </span>
                                    <div className="min-w-0">
                                        <div className="flex items-center gap-2 flex-wrap">
                                            <h3 className="text-base sm:text-lg font-extrabold tracking-tight text-[#151B35] dark:text-white">
                                                {hasLockedBase
                                                    ? `Join Tables with ${lockedLabels}`
                                                    : "Select Table"}
                                            </h3>
                                            <span className="inline-flex items-center gap-1 text-[11px] font-bold bg-[#F0EEFF] dark:bg-[#513BFA]/20 text-[#513BFA] dark:text-[#C4B5FD] px-2.5 py-0.5 rounded-full">
                                                <Users size={11} />
                                                {partyPax} Pax
                                            </span>
                                        </div>
                                        <p className="text-xs font-medium text-[#71809F] dark:text-slate-400 mt-0.5 truncate">
                                            {assignTableToken.customer_name || "Guest"}
                                            {formatDisplayPhone(assignTableToken.customer_phone) && ` • ${formatDisplayPhone(assignTableToken.customer_phone)}`}
                                            {` • Waiting ${formatMinutes(getElapsedMinutes(assignTableToken.created_at))}`}
                                        </p>
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    aria-label="Close modal"
                                    onClick={closeSelectTableModal}
                                    className="text-[#71809F] hover:text-[#151B35] dark:text-slate-400 dark:hover:text-white p-2 rounded-xl hover:bg-[#F0EEFF] dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
                                >
                                    <X size={18} />
                                </button>
                            </div>

                            {/* Filter Tabs and Search Bar */}
                            <div className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                                {/* Status Segmented Tabs */}
                                <div className="inline-flex p-1 bg-[#F4F5FB] dark:bg-slate-800/80 rounded-xl text-xs font-semibold">
                                    <button
                                        type="button"
                                        onClick={() => setModalTableFilter("vacant")}
                                        className={`px-3.5 py-1.5 rounded-lg transition-all flex items-center gap-1.5 cursor-pointer ${modalTableFilter === "vacant"
                                            ? "bg-white dark:bg-slate-700 text-[#10B981] dark:text-emerald-400 shadow-xs font-bold"
                                            : "text-[#71809F] dark:text-slate-400 hover:text-[#151B35] dark:hover:text-white"
                                            }`}
                                    >
                                        <span className="w-1.5 h-1.5 rounded-full bg-[#10B981]"></span>
                                        Available ({availableForPartyCount})
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setModalTableFilter("all")}
                                        className={`px-3.5 py-1.5 rounded-lg transition-all cursor-pointer ${modalTableFilter === "all"
                                            ? "bg-white dark:bg-slate-700 text-[#151B35] dark:text-white shadow-xs font-bold"
                                            : "text-[#71809F] dark:text-slate-400 hover:text-[#151B35] dark:hover:text-white"
                                            }`}
                                    >
                                        All ({tables.length})
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setModalTableFilter("occupied")}
                                        className={`px-3.5 py-1.5 rounded-lg transition-all flex items-center gap-1.5 cursor-pointer ${modalTableFilter === "occupied"
                                            ? "bg-white dark:bg-slate-700 text-amber-600 dark:text-amber-400 shadow-xs font-bold"
                                            : "text-[#71809F] dark:text-slate-400 hover:text-[#151B35] dark:hover:text-white"
                                            }`}
                                    >
                                        <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
                                        Occupied ({occupiedCount})
                                    </button>
                                </div>

                                {/* Quick Search Box */}
                                <div className="relative">
                                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#94A3B8]" />
                                    <input
                                        type="text"
                                        placeholder="Search tables..."
                                        value={modalTableSearch}
                                        onChange={(e) => setModalTableSearch(e.target.value)}
                                        className="w-full sm:w-48 pl-9 pr-7 py-2 bg-[#F7F8FC] dark:bg-slate-800/60 border border-[#E5E7F2] dark:border-slate-700 rounded-xl text-xs font-medium text-[#151B35] dark:text-slate-200 placeholder-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#513BFA]/15 focus:border-[#513BFA] transition-all"
                                    />
                                    {modalTableSearch && (
                                        <button
                                            type="button"
                                            onClick={() => setModalTableSearch("")}
                                            className="absolute right-2 top-1/2 -translate-y-1/2 text-[#94A3B8] hover:text-[#151B35] p-0.5 cursor-pointer"
                                        >
                                            <X size={12} />
                                        </button>
                                    )}
                                </div>
                            </div>

                            {/* Already-Joined Neighbor Group Ready Option (hidden when joining from a locked base table that isn't in the group) */}
                            {(() => {
                                const matchingPreJoined = preJoinedGroups
                                    .filter(
                                        (grp) =>
                                            grp.totalCapacity >= partyPax &&
                                            grp.tableIds.every((id) => vacantTables.some((vt) => vt.id === id)) &&
                                            (!hasLockedBase || lockedBaseTableIds.every((id) => grp.tableIds.includes(id)))
                                    )
                                    .sort((a, b) => a.totalCapacity - b.totalCapacity);
                                if (matchingPreJoined.length === 0) return null;
                                return (
                                    <div className="mb-3 p-3 rounded-2xl bg-[#F0EEFF] dark:bg-[#513BFA]/15 border border-[#DDD8FB] dark:border-[#513BFA]/30 space-y-2">
                                        <div className="text-[11px] font-bold text-[#513BFA] dark:text-[#C4B5FD] flex items-center gap-1.5">
                                            <Link2 size={13} />
                                            Already-Joined Tables Available for {partyPax} Guests
                                        </div>
                                        <div className="flex flex-wrap gap-1.5">
                                            {matchingPreJoined.map((grp) => (
                                                <button
                                                    key={grp.groupId}
                                                    type="button"
                                                    disabled={isSubmittingSeating || isReadOnly || isPaused}
                                                    onClick={() => setModalSelectedTableIds(grp.tableIds)}
                                                    className="px-3 py-1.5 rounded-xl bg-[#513BFA] hover:bg-[#432EE0] text-white text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-50"
                                                >
                                                    <Check size={13} />
                                                    <span>
                                                        Use {grp.tableIds.map((id) => tables.find((t) => t.id === id)?.name || `T${id}`).join(" + ")} ({grp.totalCapacity} Seats)
                                                    </span>
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                );
                            })()}

                            {/* Tables List */}
                            <div className="flex-1 flex flex-col border border-[#E6E8F5] dark:border-slate-800 rounded-2xl overflow-hidden min-h-[240px] max-h-[390px] bg-white dark:bg-slate-900/60">
                                {modalTables.length === 0 ? (
                                    <div className="flex flex-col items-center justify-center py-12 text-center my-auto">
                                        <Utensils size={28} className="text-[#CBD5E1] dark:text-slate-600 mb-2" />
                                        <p className="text-xs font-semibold text-[#71809F] dark:text-slate-400">
                                            No tables match your filter
                                        </p>
                                    </div>
                                ) : (
                                    <>
                                        {/* Table Header Bar */}
                                        <div className="grid grid-cols-12 gap-3 px-4 py-2.5 bg-[#F7F8FC] dark:bg-slate-800/80 text-[11px] font-bold text-[#71809F] dark:text-slate-400 uppercase tracking-[0.06em] border-b border-[#ECEEF7] dark:border-slate-700/80 shrink-0">
                                            <div className="col-span-7 sm:col-span-6 flex items-center">
                                                <span>Table</span>
                                            </div>
                                            <div className="col-span-5 sm:col-span-3 flex items-center">
                                                <span>Capacity</span>
                                            </div>
                                            <div className="hidden sm:block sm:col-span-3 text-right">
                                                <span>Action</span>
                                            </div>
                                        </div>

                                        {/* Scrollable Table Rows */}
                                        <div className="flex-1 overflow-y-auto divide-y divide-[#ECEEF7] dark:divide-slate-800/80">
                                            {modalTables.map(tbl => {
                                                const occ = getTableOccupancy(tbl.id, tbl.capacity);
                                                const tblOverride = tableStatusOverrides[tbl.id];
                                                const isBlockedOrHeld = tblOverride === "blocked" || tblOverride === "held";
                                                const isSelected = modalSelectedTableIds.includes(tbl.id);
                                                const isLocked = lockedBaseTableIds.includes(tbl.id);
                                                const canSharedSeat = !hasLockedBase && !isBlockedOrHeld && occ.isPartiallyOccupied && !occ.isBenchFull;

                                                // State 1: Blocked/Held OR Fully occupied OR partially occupied with insufficient spare seats
                                                if (isBlockedOrHeld || (!occ.isVacant && !canSharedSeat)) {
                                                    return (
                                                        <div
                                                            key={tbl.id}
                                                            className="grid grid-cols-12 gap-3 px-4 py-3.5 items-center bg-[#F7F8FC]/60 dark:bg-slate-900/30 opacity-60 select-none cursor-not-allowed"
                                                        >
                                                            {/* Table Name */}
                                                            <div className="col-span-7 sm:col-span-6 flex items-center gap-3 min-w-0">
                                                                <div className="w-5 h-5 rounded-full border-2 border-[#CBD5E1] dark:border-slate-700 bg-[#F1F5F9] dark:bg-slate-800 flex items-center justify-center shrink-0">
                                                                    <span className="w-1.5 h-0.5 bg-slate-400 rounded-full"></span>
                                                                </div>
                                                                <div className="w-8 h-8 rounded-xl bg-slate-200/70 dark:bg-slate-800 flex items-center justify-center font-extrabold text-xs text-slate-500 shrink-0">
                                                                    T{tbl.id}
                                                                </div>
                                                                <div className="min-w-0">
                                                                    <div className="text-xs font-bold text-slate-600 dark:text-slate-400 truncate">
                                                                        {tbl.name || `Table ${tbl.id}`}
                                                                    </div>
                                                                    <div className="text-[10px] text-slate-400 truncate">
                                                                        {isBlockedOrHeld
                                                                            ? (tblOverride === "held" ? "Held / Paged" : "Blocked / Out of service")
                                                                            : `${occ.tokens.map(t => `#${prefix}${t.token_number}`).join(", ")} (${occ.seatedPax}p seated)`}
                                                                    </div>
                                                                </div>
                                                            </div>

                                                            {/* Capacity */}
                                                            <div className="col-span-5 sm:col-span-3 text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                                                                <Users size={12} className="text-slate-400" />
                                                                <span>{occ.groupCapacity} Chairs</span>
                                                            </div>

                                                            {/* Action */}
                                                            <div className="hidden sm:block sm:col-span-3 text-right">
                                                                <span className="text-[10.5px] font-semibold text-slate-400">
                                                                    {tblOverride === "held" ? "Held" : tblOverride === "blocked" ? "Blocked" : "Unavailable"}
                                                                </span>
                                                            </div>
                                                        </div>
                                                    );
                                                }

                                                // State 2: Partially occupied WITH ENOUGH SPARE SEATS (Shared Seating Candidate!)
                                                if (canSharedSeat) {
                                                    return (
                                                        <div
                                                            key={tbl.id}
                                                            onClick={() => {
                                                                if (isSubmittingSeating || isReadOnly || isPaused) return;
                                                                setModalSelectedTableIds(prev =>
                                                                    prev.includes(tbl.id)
                                                                        ? prev.filter(id => id !== tbl.id)
                                                                        : [tbl.id]
                                                                );
                                                            }}
                                                            onDoubleClick={async () => {
                                                                if (isSubmittingSeating || isReadOnly || isPaused) return;
                                                                if (occ.spareSeats < partyPax) {
                                                                    setModalSelectedTableIds([tbl.id]);
                                                                    return;
                                                                }
                                                                setIsSubmittingSeating(true);
                                                                try {
                                                                    const ok = await handleSeatWaitingToken(assignTableToken, tbl.id);
                                                                    if (ok) {
                                                                        closeSelectTableModal();
                                                                    }
                                                                } finally {
                                                                    setIsSubmittingSeating(false);
                                                                }
                                                            }}
                                                            className={`grid grid-cols-12 gap-3 px-4 py-3.5 items-center transition-colors cursor-pointer group ${isSelected
                                                                ? "bg-teal-50/90 dark:bg-teal-950/60 border-l-4 border-l-teal-600"
                                                                : "hover:bg-teal-50/40 dark:hover:bg-teal-950/20"
                                                                }`}
                                                        >
                                                            {/* Table Name */}
                                                            <div className="col-span-7 sm:col-span-6 flex items-center gap-3 min-w-0">
                                                                <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${isSelected
                                                                    ? "bg-teal-600 border-teal-600 text-white"
                                                                    : "border-teal-300 dark:border-teal-700 bg-white dark:bg-slate-800"
                                                                    }`}>
                                                                    {isSelected && <Check size={11} strokeWidth={3} />}
                                                                </div>
                                                                <div className="w-8 h-8 rounded-xl bg-teal-100/80 dark:bg-teal-900/60 text-teal-800 dark:text-teal-200 flex items-center justify-center font-extrabold text-xs shrink-0">
                                                                    T{tbl.id}
                                                                </div>
                                                                <div className="min-w-0">
                                                                    <div className="text-xs font-bold text-slate-900 dark:text-white truncate flex items-center gap-1.5">
                                                                        <button type="button" aria-pressed={isSelected} disabled={isSubmittingSeating || isReadOnly || isPaused} className="truncate text-left focus-visible:outline-2 focus-visible:outline-indigo-500">
                                                                            {tbl.name || `Table ${tbl.id}`}
                                                                        </button>
                                                                        <span className="text-[9px] font-extrabold text-teal-700 dark:text-teal-300 bg-teal-100 dark:bg-teal-900/60 px-1.5 py-0.2 rounded">
                                                                            Shared
                                                                        </span>
                                                                    </div>
                                                                    <div className="text-[10px] text-teal-700 dark:text-teal-300/90 truncate">
                                                                        {occ.seatedPax} seated ({occ.tokens.map(t => `#${prefix}${t.token_number}`).join(", ")})
                                                                    </div>
                                                                </div>
                                                            </div>

                                                            {/* Capacity */}
                                                            <div className="col-span-5 sm:col-span-3 text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                                                                <Users size={12} className="text-teal-500" />
                                                                <span>{occ.groupCapacity}p <strong className="text-teal-700 dark:text-teal-300 font-bold">({occ.spareSeats} left)</strong></span>
                                                            </div>

                                                            {/* Action */}
                                                            <div className="hidden sm:flex sm:col-span-3 items-center justify-end">
                                                                {isSelected ? (
                                                                    <span className="inline-flex items-center gap-1 text-xs font-extrabold text-teal-700 dark:text-teal-300 bg-teal-100 dark:bg-teal-900/60 px-2.5 py-1 rounded-lg">
                                                                        <Check size={11} strokeWidth={3} />
                                                                        Selected
                                                                    </span>
                                                                ) : occ.spareSeats < partyPax ? (
                                                                    <span className="text-xs font-semibold text-teal-700 dark:text-teal-300 group-hover:underline">
                                                                        +{partyPax - occ.spareSeats} chair{partyPax - occ.spareSeats === 1 ? "" : "s"} →
                                                                    </span>
                                                                ) : (
                                                                    <span className="text-xs font-semibold text-teal-700 dark:text-teal-300 group-hover:underline">
                                                                        Share Table →
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </div>
                                                    );
                                                }

                                                // State 3: Completely vacant table
                                                return (
                                                    <div
                                                        key={tbl.id}
                                                        onClick={() => {
                                                            if (isSubmittingSeating || isReadOnly || isPaused || isLocked) return;
                                                            setModalSelectedTableIds(prev => {
                                                                if (prev.includes(tbl.id)) {
                                                                    if (lockedBaseTableIds.includes(tbl.id)) return prev;
                                                                    return prev.filter(id => id !== tbl.id);
                                                                }
                                                                const vacantPrev = prev.filter(id => {
                                                                    if (lockedBaseTableIds.includes(id)) return true;
                                                                    const pt = tables.find(x => x.id === id);
                                                                    const ov = tableStatusOverrides[id];
                                                                    if (!pt || ov === "blocked" || ov === "held") return false;
                                                                    return getTableOccupancy(id, pt.capacity).isVacant;
                                                                });
                                                                return Array.from(new Set([...lockedBaseTableIds, ...vacantPrev, tbl.id]));
                                                            });
                                                        }}
                                                        onDoubleClick={async () => {
                                                            if (isSubmittingSeating || isReadOnly || isPaused || isLocked) return;
                                                            if (hasLockedBase) {
                                                                setModalSelectedTableIds(prev =>
                                                                    prev.includes(tbl.id)
                                                                        ? prev.filter(id => id !== tbl.id)
                                                                        : Array.from(new Set([...lockedBaseTableIds, ...prev, tbl.id]))
                                                                );
                                                                return;
                                                            }
                                                            const preGroup = preJoinedGroups.find(
                                                                g => g.tableIds.includes(tbl.id) && g.tableIds.every(id => vacantTables.some(vt => vt.id === id))
                                                            ) ?? null;
                                                            const effectiveCap = preGroup ? Math.max(tbl.capacity, preGroup.totalCapacity) : tbl.capacity;
                                                            if (effectiveCap < partyPax) {
                                                                const combo = findSuggestedJoinCombo(tbl, partyPax, vacantTables, currentLayout?.floors ?? []);
                                                                setModalSelectedTableIds(combo ? combo.tableIds : [tbl.id]);
                                                                return;
                                                            }
                                                            setIsSubmittingSeating(true);
                                                            try {
                                                                const ok = await handleSeatWaitingToken(assignTableToken, tbl.id, preGroup);
                                                                if (ok) {
                                                                    closeSelectTableModal();
                                                                }
                                                            } finally {
                                                                setIsSubmittingSeating(false);
                                                            }
                                                        }}
                                                        className={`grid grid-cols-12 gap-3 px-4 py-3.5 items-center transition-colors group ${isLocked ? "cursor-default" : "cursor-pointer"} ${isSelected
                                                            ? "bg-[#F0EEFF]/80 dark:bg-[#513BFA]/15 border-l-4 border-l-[#513BFA]"
                                                            : "hover:bg-[#F7F8FC] dark:hover:bg-slate-800/50"
                                                            }`}
                                                    >
                                                        {/* Table Name */}
                                                        <div className="col-span-7 sm:col-span-6 flex items-center gap-3 min-w-0">
                                                            <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${isSelected
                                                                ? "bg-[#513BFA] border-[#513BFA] text-white"
                                                                : "border-[#CBD5E1] dark:border-slate-600 bg-white dark:bg-slate-800 group-hover:border-[#513BFA]/60"
                                                                }`}>
                                                                {isLocked ? <Lock size={10} strokeWidth={2.5} /> : isSelected && <Check size={11} strokeWidth={3} />}
                                                            </div>
                                                            <div className={`w-8 h-8 rounded-xl flex items-center justify-center font-extrabold text-xs shrink-0 ${isSelected
                                                                ? "bg-[#513BFA] text-white"
                                                                : "bg-[#F0EEFF] dark:bg-slate-800 text-[#513BFA] dark:text-slate-200"
                                                                }`}>
                                                                T{tbl.id}
                                                            </div>
                                                            <div className="min-w-0">
                                                                <div className="text-xs sm:text-[13px] font-bold text-[#151B35] dark:text-white truncate">
                                                                    <button type="button" aria-pressed={isSelected} disabled={isSubmittingSeating || isReadOnly || isPaused || isLocked} className="max-w-full truncate text-left focus-visible:outline-2 focus-visible:outline-indigo-500">
                                                                        {tbl.name || `Table ${tbl.id}`}
                                                                    </button>
                                                                </div>
                                                                <div className={`text-[11px] font-semibold truncate ${isLocked ? "text-[#513BFA] dark:text-[#C4B5FD]" : "text-[#10B981] dark:text-emerald-400"}`}>
                                                                    {isLocked ? "Selected table (locked)" : "Vacant & Ready"}
                                                                </div>
                                                            </div>
                                                        </div>

                                                        {/* Capacity */}
                                                        <div className="col-span-5 sm:col-span-3 text-xs font-semibold text-[#151B35] dark:text-slate-300 flex items-center gap-1.5">
                                                            <Users size={12} className="text-[#94A3B8]" />
                                                            <span>{tbl.capacity} Chairs</span>
                                                        </div>

                                                        {/* Action */}
                                                        <div className="hidden sm:flex sm:col-span-3 items-center justify-end">
                                                            {isLocked ? (
                                                                <span className="inline-flex items-center gap-1 text-xs font-bold text-[#513BFA] dark:text-[#C4B5FD] bg-[#F0EEFF] dark:bg-[#513BFA]/25 px-2.5 py-1 rounded-lg">
                                                                    <Lock size={11} />
                                                                    Locked
                                                                </span>
                                                            ) : isSelected ? (
                                                                <span className="inline-flex items-center gap-1 text-xs font-bold text-[#513BFA] dark:text-[#C4B5FD] bg-[#F0EEFF] dark:bg-[#513BFA]/25 px-2.5 py-1 rounded-lg">
                                                                    <Check size={11} strokeWidth={3} />
                                                                    Selected
                                                                </span>
                                                            ) : (
                                                                <span className="text-xs font-bold text-[#71809F] dark:text-slate-400 group-hover:text-[#513BFA] dark:group-hover:text-[#C4B5FD] transition-colors">
                                                                    {modalSelectedTableIds.length > 0 ? "+ Add Table" : "Select →"}
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </>
                                )}
                            </div>

                            {/* Modal Footer */}
                            {(() => {
                                const isSingleSel = selectedTables.length === 1;
                                const singleOcc = isSingleSel ? getTableOccupancy(selectedTables[0].id, selectedTables[0].capacity) : null;
                                const allSelectedAvailable = selectedTables.every(t => {
                                    const ov = tableStatusOverrides[t.id];
                                    if (ov === "blocked" || ov === "held") return false;
                                    const occ = getTableOccupancy(t.id, t.capacity);
                                    if (selectedTables.length > 1) return occ.isVacant;
                                    return occ.isVacant || (occ.isPartiallyOccupied && !occ.isBenchFull);
                                });
                                const isAllVacantSel = selectedTables.length > 0 && selectedTables.every(t => getTableOccupancy(t.id, t.capacity).isVacant);
                                const isSharedOverCap = Boolean(isSingleSel && singleOcc && !singleOcc.isVacant && !singleOcc.isBenchFull && partyPax > singleOcc.spareSeats);
                                const effectiveSingleAvail = singleOcc ? (singleOcc.isVacant ? singleOcc.groupCapacity : singleOcc.spareSeats) : totalChairs;
                                const effectiveGroupCap = isSingleSel && singleOcc ? singleOcc.groupCapacity : totalChairs;
                                const extraNeeded = isAllVacantSel
                                    ? Math.max(0, partyPax - effectiveGroupCap)
                                    : isSharedOverCap && singleOcc
                                    ? Math.max(0, partyPax - singleOcc.spareSeats)
                                    : 0;
                                const needsExtraChairs = (isAllVacantSel || isSharedOverCap) && extraNeeded > 0;
                                const singleIsBooth = isSingleSel && singleOcc && singleOcc.groupTableIds.length === 1 && getTableShape(selectedTables[0].id) === "booth";
                                const canConfirmUnified =
                                    selectedTables.length > 0 &&
                                    !isReadOnly &&
                                    !isPaused &&
                                    allSelectedAvailable &&
                                    (isAllVacantSel ? true : isSingleSel ? !singleOcc?.isBenchFull : fits);
                                const hasOtherVacantForJoin = vacantTables.some(t => !modalSelectedTableIds.includes(t.id));
                                return (
                            <div className="pt-3.5 mt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2.5 flex-wrap">
                                <div className="text-xs text-slate-500 dark:text-slate-400">
                                    {selectedTables.length === 0 ? (
                                        <span>Tap a table to seat, or tap multiple tables to join</span>
                                    ) : !allSelectedAvailable ? (
                                        <span className="text-rose-600 dark:text-rose-400 font-bold">
                                            Selected table status changed and is no longer available
                                        </span>
                                    ) : needsExtraChairs ? (
                                        null
                                    ) : isMerged ? (
                                        <span className="font-bold flex items-center gap-1 text-indigo-600 dark:text-indigo-400">
                                            <Link2 size={13} />
                                            {`Joining ${selectedTables.length} tables (${totalChairs}p) for Party #${prefix}${assignTableToken.token_number}`}
                                        </span>
                                    ) : (() => {
                                        if (singleOcc && !singleOcc.isVacant) {
                                            return (
                                                <span className="text-teal-700 dark:text-teal-300 font-bold flex items-center gap-1">
                                                    🤝 Seating party at shared {selectedTables[0].name || `Table ${selectedTables[0].id}`} ({partyPax}p · {singleOcc.spareSeats} left)
                                                </span>
                                            );
                                        }
                                        return <span>Seating at single table {selectedTables[0].name || `Table ${selectedTables[0].id}`}</span>;
                                    })()}
                                </div>

                                <div className="flex items-center gap-2 ml-auto">
                                    <button
                                        type="button"
                                        onClick={closeSelectTableModal}
                                        className="px-4 py-2 text-xs font-bold text-[#71809F] dark:text-slate-300 hover:text-[#151B35] hover:bg-[#F0EEFF]/70 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
                                    >
                                        Cancel
                                    </button>
                                    {needsExtraChairs && !isSharedOverCap && !hasLockedBase && hasOtherVacantForJoin && (
                                        <button
                                            type="button"
                                            disabled={isReadOnly || isPaused || isSubmittingSeating}
                                            onClick={() => {
                                                setLockedBaseTableIds(modalSelectedTableIds);
                                                setModalTableFilter("vacant");
                                                setModalTableSearch("");
                                            }}
                                            className="px-4 py-2.5 text-xs font-bold text-white bg-[#513BFA] hover:bg-[#432EE0] disabled:opacity-55 disabled:cursor-not-allowed rounded-xl shadow-[0_4px_14px_rgba(81,59,250,0.24)] transition-all flex items-center gap-1.5 cursor-pointer"
                                        >
                                            <Link2 size={13} />
                                            <span>Join</span>
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        onClick={handleConfirmUnifiedSeating}
                                        disabled={!canConfirmUnified || isSubmittingSeating}
                                        className={`px-5 py-2.5 text-xs font-bold text-white disabled:opacity-55 disabled:cursor-not-allowed rounded-xl transition-all flex items-center gap-2 cursor-pointer ${
                                            needsExtraChairs
                                                ? "bg-[#10B981] hover:bg-[#059669] shadow-[0_4px_14px_rgba(16,185,129,0.24)]"
                                                : "bg-[#513BFA] hover:bg-[#432EE0] shadow-[0_4px_14px_rgba(81,59,250,0.24)]"
                                        }`}
                                    >
                                        {isSubmittingSeating ? (
                                            <>
                                                <Loader2 size={13} className="animate-spin" />
                                                <span>Seating...</span>
                                            </>
                                        ) : (
                                            <>
                                                <CheckCircle2 size={14} />
                                                <span>
                                                    {selectedTables.length === 0
                                                        ? "Select a Table to Seat"
                                                        : !allSelectedAvailable
                                                            ? "Selection Unavailable"
                                                            : !canConfirmUnified
                                                                ? `Need ${Math.max(1, partyPax - effectiveSingleAvail)} More Seats`
                                                                : needsExtraChairs
                                                                    ? singleIsBooth
                                                                        ? `Seat ${partyPax} on Booth (+${extraNeeded} Flex)`
                                                                        : `Add +${extraNeeded} Chair${extraNeeded === 1 ? "" : "s"} & Seat`
                                                                    : isMerged
                                                                        ? `Confirm Join & Seat (${totalChairs} Seats)`
                                                                        : singleOcc && !singleOcc.isVacant
                                                                            ? `Seat at ${selectedTables[0].name || `Table ${selectedTables[0].id}`} (Shared • ${partyPax}p)`
                                                                            : `Seat at ${selectedTables[0].name || `Table ${selectedTables[0].id}`} (${totalChairs}p)`}
                                                </span>
                                            </>
                                        )}
                                    </button>
                                </div>
                            </div>
                                );
                            })()}
                        </div>
                    </div>
                </ModalPortal>
            );
        })()}

            {detailTable && detailOccupancy && (() => {
                const tableName = detailTable.name || `Table ${detailTable.id}`;
                const status = resolveTableStatus(detailTable, detailOccupancy.tokens);
                const canSeat = !isReadOnly && !isPaused && loadingTable === null &&
                    (status === "available" || (status !== "held" && status !== "blocked" && detailOccupancy.isPartiallyOccupied));
                const canManage = !isReadOnly && loadingTable === null && detailOccupancy.tokens.length > 0;
                const joinParty = status === "seated" && detailOccupancy.tokens.length === 1 ? detailOccupancy.tokens[0] : null;
                const joinCandidates = joinParty && !isReadOnly && !isPaused && loadingTable === null
                    ? getSortedNeighborCandidates(detailTable.id, vacantTables, currentLayout?.floors ?? [])
                    : [];
                const isBooth = getTableShape(detailTable.id) === "booth";
                const joinedTableIds = detailOccupancy.groupTableIds.length > 1
                    ? detailOccupancy.groupTableIds.filter((id) => id !== detailTable.id)
                    : detailTable.mergedWithTableIds ?? [];
                const canToggleBench = isBooth && detailOccupancy.tokens.length > 0 &&
                    !isReadOnly && !isPaused && loadingTable === null &&
                    (detailOccupancy.isPartiallyOccupied || detailOccupancy.isBenchFull);
                const elapsedMins = detailOccupancy.tokens.reduce((longest, token) => Math.max(longest, getElapsedMinutes(token.served_at)), 0);
                return (
                    <FloorTableDetails
                        name={tableName}
                        zoneName={resolveFloorFullName(detailTable.section, currentLayout?.floors ?? [])}
                        onEditZone={canEditLayout && !isReadOnly ? (event) => {
                            closeTableDetails();
                            handleOpenCapacityEdit(detailTable, event, "section");
                        } : undefined}
                        status={status === "check_dropped" ? detailOccupancy.tokens.length > 0 && detailOccupancy.tokens.every((token) => token.payment_status === "paid") ? "Paid" : detailOccupancy.tokens.some((token) => token.payment_status === "unpaid") ? "Settling" : "Pending" : TABLE_STATUS_METADATA[status].shortLabel}
                        summary={`${detailOccupancy.seatedPax} seated · ${detailOccupancy.groupCapacity} seats`}
                        prefix={prefix}
                        parties={detailOccupancy.tokens}
                        suggestedParty={status === "available" ? matcher.getMatchForTable(detailTable.id) : undefined}
                        joinedTableIds={detailOccupancy.tokens.length > 0 ? joinedTableIds : undefined}
                        extraSeats={detailOccupancy.tokens.length > 0 ? detailOccupancy.extraChairs : 0}
                        isBooth={isBooth}
                        isBenchFull={detailOccupancy.isBenchFull}
                        serverName={detailOccupancy.tokens.length > 0 ? detailTable.serverName : undefined}
                        onToggleBench={canToggleBench ? () => handleToggleBenchFull(detailTable.id) : undefined}
                        durationNotice={elapsedMins >= LINGERING_THRESHOLD_MINS ? `Longest seated party: ${formatMinutes(elapsedMins)}. Check that the seating record is current.` : undefined}
                        onClose={closeTableDetails}
                        onAssignParty={canSeat ? () => {
                            closeTableDetails();
                            setWalkInError(null);
                            setAssignDrawerInitialTab("auto");
                            setAssigningTargetTable(detailTable);
                        } : undefined}
                        assignPartyLabel={status === "available" ? (hasWaitingParties ? "Seat party" : "Seat walk-in") : "Seat another party"}
                        onJoinTable={joinParty && joinCandidates.length > 0 ? () => {
                            closeTableDetails();
                            setJoinTargetTable({ token: joinParty, currentTableId: detailTable.id, currentTableName: tableName });
                            setSelectedJoinTableId(joinCandidates[0].id);
                        } : undefined}
                        busyPartyIds={updatingPaymentTokenIds}
                        clearTableLabel={getClearTableLabel(detailOccupancy.tokens)}
                        onPartyPayment={canManage ? (party) => {
                            const key = getTokenKey(party);
                            setPaymentTokenBusy(key, true);
                            const update = party.payment_status === "paid"
                                ? handleUpdatePaymentStatus(party.id, "unpaid")
                                : party.payment_status === "unpaid"
                                    ? handleUpdatePaymentStatus(party.id, "paid")
                                    : handleGiveBillSingleParty(party, detailTable.id, tableName);
                            void update.catch(() => {}).finally(() => setPaymentTokenBusy(key, false));
                        } : undefined}
                        onClearTable={canManage && !detailOccupancy.tokens.some((token) => updatingPaymentTokenIds.has(getTokenKey(token))) ? () => {
                            closeTableDetails();
                            handleRequestFreeTable(detailTable.id, tableName);
                        } : undefined}
                    />
                );
            })()}

            {/* Waitlist Peek Slide-Over Drawer */}
            <WaitlistPeekDrawer
                isOpen={isWaitlistOpen}
                onClose={() => setIsWaitlistOpen(false)}
                waitingTokens={waitingTokens}
                tables={enhancedTables}
                tableTokensMap={occupancyTokensMap}
                floors={currentLayout?.floors ?? []}
                prefix={prefix}
                onSeatParty={async (token, tableId) => {
                    const ok = await handleSeatWaitingToken(token, tableId);
                    if (ok) {
                        setIsWaitlistOpen(false);
                    }
                    return ok;
                }}
                onOpenJoinModal={(token) => {
                    setIsWaitlistOpen(false);
                    const partyPax = getTokenPax(token);
                    const matchingPre = preJoinedGroups
                        .filter((g) => g.totalCapacity >= partyPax && g.tableIds.every((id) => vacantTables.some((vt) => vt.id === id)))
                        .sort((a, b) => a.totalCapacity - b.totalCapacity)[0];
                    let comboIds: number[] = matchingPre ? matchingPre.tableIds : [];
                    if (comboIds.length === 0) {
                        const sortedVacant = [...vacantTables].sort((a, b) => b.capacity - a.capacity);
                        for (const anchor of sortedVacant) {
                            const combo = findSuggestedJoinCombo(anchor, partyPax, vacantTables, currentLayout?.floors ?? []);
                            if (combo && combo.totalCapacity >= partyPax) {
                                comboIds = combo.tableIds;
                                break;
                            }
                        }
                    }
                    setAssignTableToken(token);
                    setModalSelectedTableIds(comboIds);
                    setLockedBaseTableIds([]);
                    setModalTableFilter("vacant");
                    setModalTableSearch("");
                }}
                onPageParty={async (token) => {
                    toast.info(`Paging reminder noted for Party #${prefix}${token.token_number} (${token.customer_name || "Guest"}) — call guest inside the lobby`);
                }}
                onNoShowParty={async (token) => {
                    if (isReadOnly || isPaused) return;
                    try {
                        await api.skipToken(token.id);
                        toast.info(`Marked Party #${prefix}${token.token_number} as No-Show`);
                        onUpdate();
                    } catch (err: unknown) {
                        toast.error(err instanceof ApiError ? err.detail : "Failed to mark no-show");
                    }
                }}
                onOpenWalkInModal={() => {
                    if (isReadOnly || isPaused) return;
                    setIsWaitlistOpen(false);
                    setWalkInTargetTableId(null);
                    setWalkInError(null);
                    setIsWalkInModalOpen(true);
                }}
                isReadOnly={isReadOnly}
                isPaused={isPaused}
            />

            {/* Quick Walk-In Modal */}
            <QuickWalkInModal
                isOpen={isWalkInModalOpen}
                onClose={() => {
                    setIsWalkInModalOpen(false);
                    setWalkInTargetTableId(null);
                    setWalkInError(null);
                }}
                tables={enhancedTables}
                floors={currentLayout?.floors ?? []}
                initialTableId={walkInTargetTableId}
                onSubmit={handleQuickWalkInSubmit}
                onClearError={() => setWalkInError(null)}
                isSubmitting={isSubmittingWalkIn}
                submitError={walkInError}
            />

            {/* ========================================================================= */}
            {/* UNIFIED SEAT TABLE SLIDE-OVER DRAWER (WAITLIST + WALK-IN)                 */}
            {/* ========================================================================= */}
            {assigningTargetTable && (() => {
                const liveTargetTable = enhancedTables.find((t) => t.id === assigningTargetTable.id) ?? assigningTargetTable;
                const tableOcc = getTableOccupancy(liveTargetTable.id, liveTargetTable.capacity);
                const isSharingTarget = !tableOcc.isVacant;
                const targetStatusOverride = tableStatusOverrides[liveTargetTable.id];
                const canSeatTargetTable =
                    targetStatusOverride !== "blocked" &&
                    targetStatusOverride !== "held" &&
                    (tableOcc.isVacant || tableOcc.spareSeats > 0);
                const targetPreJoinedGroup = !isSharingTarget
                    ? (preJoinedGroups.find(
                          (g) => g.tableIds.includes(liveTargetTable.id) && g.tableIds.every((id) => vacantTables.some((vt) => vt.id === id))
                      ) || null)
                    : null;
                const effectiveCapacity = isSharingTarget
                    ? tableOcc.spareSeats
                    : Math.max(
                          liveTargetTable.capacity,
                          targetPreJoinedGroup?.totalCapacity ?? 0
                      );
                const targetTableIds = isSharingTarget
                    ? tableOcc.groupTableIds
                    : targetPreJoinedGroup
                        ? targetPreJoinedGroup.tableIds
                        : [liveTargetTable.id];

                return (
                    <SeatTableDrawer
                        targetTable={liveTargetTable}
                        initialTab={assignDrawerInitialTab}
                        tables={enhancedTables}
                        vacantTables={vacantTables}
                        floors={currentLayout?.floors ?? []}
                        waitingTokens={waitingTokens}
                        prefix={prefix}
                        isSharingTarget={isSharingTarget}
                        isBenchFull={tableOcc.isBenchFull}
                        canSeatTargetTable={canSeatTargetTable}
                        targetStatusOverride={targetStatusOverride}
                        targetTableIds={targetTableIds}
                        targetPreJoinedGroup={targetPreJoinedGroup}
                        effectiveCapacity={effectiveCapacity}
                        tableShape={getTableShape(liveTargetTable.id)}
                        isReadOnly={isReadOnly}
                        isPaused={isPaused}
                        seatingTokenId={seatingTokenId}
                        isSubmittingWalkIn={isSubmittingWalkIn}
                        walkInError={walkInError}
                        onClearWalkInError={() => setWalkInError(null)}
                        onClose={() => {
                            setAssigningTargetTable(null);
                            setWalkInError(null);
                        }}
                        onSeatWaitingToken={handleSeatWaitingToken}
                        onRequestExtraChairsForToken={({ token, tableIds, tableName, baseCapacity, partyPax, isBooth, preJoinedGroup }) => {
                            setExtraChairConfirm({
                                token,
                                tableIds,
                                tableName,
                                baseCapacity,
                                partyPax,
                                isBooth,
                                preJoinedGroup: isSharingTarget
                                    ? (tableOcc.groupTableIds.length > 1
                                        ? preJoinedGroups.find((g) => g.tableIds.includes(liveTargetTable.id)) ?? null
                                        : null)
                                    : preJoinedGroup,
                            });
                        }}
                        onOpenJoinTablesForToken={(token, baseTableIds) => {
                            setAssigningTargetTable(null);
                            setWalkInError(null);
                            setAssignTableToken(token);
                            setModalSelectedTableIds(baseTableIds);
                            setLockedBaseTableIds(baseTableIds);
                            setModalTableFilter("vacant");
                            setModalTableSearch("");
                        }}
                        onSubmitWalkIn={handleQuickWalkInSubmit}
                    />
                );
            })()}
            {/* ========================================================================= */}
            {/* EXTRA CHAIRS / TIGHT BOOTH CONFIRMATION POPUP (Idea 1 — Fullscreen-safe)  */}
            {/* ========================================================================= */}
            {extraChairConfirm && (() => {
                const { token, walkInPayload, tableIds, tableName, baseCapacity, partyPax, isBooth, preJoinedGroup } = extraChairConfirm;
                const extra = Math.max(1, partyPax - baseCapacity);

                const handleConfirmAddChairs = async () => {
                    if (isConfirmingExtraChairs) return;
                    setIsConfirmingExtraChairs(true);
                    try {
                        if (walkInPayload) {
                            await handleQuickWalkInSubmit(walkInPayload, true);
                            setExtraChairConfirm(null);
                        } else if (token) {
                            const ok = await handleSeatWaitingToken(
                                token,
                                tableIds[0],
                                preJoinedGroup ?? (tableIds.length > 1
                                    ? { groupId: `merge_${tableIds.join("_")}`, tableIds, tables: [], totalCapacity: baseCapacity, floorId: "" }
                                    : null),
                                true
                            );
                            if (ok) {
                                setExtraChairConfirm(null);
                                setAssigningTargetTable(null);
                                closeSelectTableModal();
                            }
                        }
                    } finally {
                        setIsConfirmingExtraChairs(false);
                    }
                };

                return (
                    <ModalPortal>
                        <ExtraChairNativeDialog
                            isBooth={isBooth}
                            tableName={tableName}
                            partyPax={partyPax}
                            extra={extra}
                            isConfirming={isConfirmingExtraChairs}
                            disabled={isReadOnly || isPaused || isConfirmingExtraChairs}
                            onCancel={() => { if (!isConfirmingExtraChairs) setExtraChairConfirm(null); }}
                            onConfirm={() => void handleConfirmAddChairs()}
                        />
                    </ModalPortal>
                );
            })()}

            {/* Token Details Modal (fullscreen-safe for Paper View Eye button) */}
            <TokenDetailModal
                token={paperDetailToken}
                onClose={() => setPaperDetailToken(null)}
                onRecall={
                    paperDetailToken && !isReadOnly && !isPaused
                        ? () => {
                              const found =
                                  skippedTokens.find(
                                      (t) =>
                                          (paperDetailToken.id && t.id === paperDetailToken.id) ||
                                          t.token_number === paperDetailToken.token_number
                                  ) ?? null;
                              setPaperDetailToken(null);
                              if (found) {
                                  openSelectTableForToken(found);
                              } else {
                                  onRecall(paperDetailToken.token_number);
                              }
                          }
                        : undefined
                }
                onRemove={
                    paperDetailToken && !isReadOnly && !isPaused
                        ? () => {
                              const targetId =
                                  paperDetailToken.id ||
                                  waitingTokens.find((w) => w.token_number === paperDetailToken.token_number)?.id;
                              if (targetId) {
                                  setPaperTokenToRemove({ id: targetId, number: paperDetailToken.token_number });
                              }
                          }
                        : undefined
                }
                onUndo={
                    paperDetailToken && !isReadOnly && !isPaused
                        ? async () => {
                              const targetId =
                                  paperDetailToken.id ||
                                  removedTokens.find((d) => d.token_number === paperDetailToken.token_number)?.id;
                              if (!targetId) return;
                              try {
                                  await api.undoRemoveToken(targetId);
                                  toast.success(`Restored Party #${prefix}${paperDetailToken.token_number} back to queue`);
                                  setPaperDetailToken(null);
                                  onUpdate();
                              } catch (err: unknown) {
                                  toast.error(err instanceof ApiError ? err.detail : "Failed to restore token");
                              }
                          }
                        : undefined
                }
                isDineMode
                readOnly={isReadOnly || isPaused}
                tables={enhancedTables}
                onUpdatePaymentStatus={isReadOnly || isPaused ? undefined : handleUpdatePaymentStatus}
            />

            {/* Remove Token Confirmation Modal (fullscreen-safe) */}
            {paperTokenToRemove && (
                <ModalPortal>
                    <div
                        className="fixed inset-0 z-[100002] flex items-center justify-center p-4 bg-[#151B35]/65 dark:bg-black/80 backdrop-blur-sm animate-in fade-in duration-150"
                        onClick={() => { if (!isRemovingPaperToken) setPaperTokenToRemove(null); }}
                    >
                        <div
                            role="dialog"
                            aria-modal="true"
                            className="bg-white dark:bg-slate-900 rounded-2xl border border-[#E6E4F8] dark:border-slate-700 max-w-sm w-full p-5 shadow-2xl space-y-4"
                            onClick={(e) => e.stopPropagation()}
                        >
                            <h3 className="text-base font-extrabold text-[#151B35] dark:text-white">
                                Remove #{prefix}{paperTokenToRemove.number}?
                            </h3>
                            <div className="flex items-center justify-end gap-2">
                                <button
                                    type="button"
                                    disabled={isRemovingPaperToken}
                                    onClick={() => setPaperTokenToRemove(null)}
                                    className="px-3.5 py-2 rounded-xl text-xs font-bold text-[#71809F] hover:bg-[#F0EEFF] dark:hover:bg-slate-800 cursor-pointer disabled:opacity-45"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="button"
                                    disabled={isRemovingPaperToken}
                                    onClick={async () => {
                                        setIsRemovingPaperToken(true);
                                        try {
                                            await api.removeToken(paperTokenToRemove.id);
                                            toast.success(`Token #${prefix}${paperTokenToRemove.number} removed`);
                                            setPaperTokenToRemove(null);
                                            onUpdate();
                                        } catch (err: unknown) {
                                            toast.error(err instanceof ApiError ? err.detail : "Failed to remove token");
                                        } finally {
                                            setIsRemovingPaperToken(false);
                                        }
                                    }}
                                    className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                                >
                                    {isRemovingPaperToken ? <><Loader2 size={13} className="animate-spin" /> Removing...</> : "Remove"}
                                </button>
                            </div>
                        </div>
                    </div>
                </ModalPortal>
            )}

            <DineFloatingViewToggle
                onToggleWalkIn={openWalkIn}
                showWalkIn={viewMode === "paper"}
                showViewToggle={false}
                isReadOnly={isReadOnly}
                isPaused={isPaused}
            />
        </div>
    );
}

/**
 * Native <dialog> opened via showModal() so Extra Chairs / Tight Booth confirmation
 * always stacks ABOVE QuickWalkInModal (<dialog>.showModal() top layer) and fullscreen 3D.
 */
function ExtraChairNativeDialog({
    isBooth,
    tableName,
    partyPax,
    extra,
    isConfirming,
    disabled,
    onCancel,
    onConfirm,
}: {
    isBooth: boolean;
    tableName: string;
    partyPax: number;
    extra: number;
    isConfirming: boolean;
    disabled: boolean;
    onCancel: () => void;
    onConfirm: () => void;
}) {
    const dialogRef = useRef<HTMLDialogElement>(null);
    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog) return;
        if (!dialog.open) {
            dialog.showModal();
        }
        return () => {
            if (dialog.open) dialog.close();
        };
    }, []);

    return (
        <dialog
            ref={dialogRef}
            aria-labelledby="extra-chair-title"
            onCancel={(e) => {
                e.preventDefault();
                if (!isConfirming) onCancel();
            }}
            onClick={(e) => {
                if (e.target === e.currentTarget && !isConfirming) onCancel();
            }}
            className="fixed inset-0 m-auto max-w-md w-[calc(100%-2rem)] rounded-3xl border border-[#E6E4F8] dark:border-slate-700 bg-white dark:bg-slate-900 p-6 shadow-[0_25px_50px_-12px_rgba(21,27,53,0.35)] backdrop:bg-[#151B35]/65 dark:backdrop:bg-black/80"
        >
            <div className="flex items-center justify-between gap-3 mb-5">
                <h3 id="extra-chair-title" className="text-base font-extrabold text-[#151B35] dark:text-white">
                    {isBooth
                        ? `Tight Booth Seating — ${tableName}`
                        : `Extra Chairs Required — ${tableName}`}
                </h3>
                <button
                    type="button"
                    aria-label="Close popup"
                    disabled={isConfirming}
                    onClick={onCancel}
                    className="text-[#71809F] hover:text-[#151B35] dark:text-slate-400 dark:hover:text-white p-1.5 rounded-xl hover:bg-[#F0EEFF] dark:hover:bg-slate-800 cursor-pointer disabled:opacity-45"
                >
                    <X size={16} />
                </button>
            </div>
            <div className="flex flex-col gap-2">
                <button
                    type="button"
                    disabled={disabled}
                    onClick={onConfirm}
                    className="w-full py-2.5 px-4 rounded-xl bg-[#10B981] hover:bg-[#059669] text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-50"
                >
                    {isConfirming ? (
                        <><Loader2 size={13} className="animate-spin" /><span>Seating...</span></>
                    ) : (
                        <>
                            <Check size={14} strokeWidth={2.5} />
                            <span>{isBooth ? `Seat ${partyPax} on Booth` : `Add ${extra} Chair${extra === 1 ? "" : "s"} & Seat`}</span>
                        </>
                    )}
                </button>
                <button
                    type="button"
                    disabled={isConfirming}
                    onClick={onCancel}
                    className="w-full py-1.5 text-xs font-semibold text-[#71809F] hover:text-[#151B35] dark:text-slate-400 dark:hover:text-white cursor-pointer disabled:opacity-50"
                >
                    Cancel
                </button>
            </div>
        </dialog>
    );
}

function TablePaymentDialog({ busy, onClose, children, titleId = "table-payment-title" }: { busy: boolean; onClose: () => void; children: React.ReactNode; titleId?: string }) {
    const dialogRef = useRef<HTMLDialogElement>(null);

    useEffect(() => {
        dialogRef.current?.showModal();
    }, []);

    return (
        <dialog
            ref={dialogRef}
            aria-labelledby={titleId}
            onClose={onClose}
            onCancel={(event) => { if (busy) event.preventDefault(); }}
            className="m-auto max-h-[calc(100dvh_-_2rem)] w-[calc(100%_-_2rem)] max-w-md rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-xl backdrop:bg-slate-950/60 dark:border-slate-800 dark:bg-slate-900 dark:text-white"
        >
            {children}
        </dialog>
    );
}


function StatusOverflow({ options, selected, onSelect }: {
    options: readonly { id: string; label: string; count: number; dot: string }[];
    selected: string;
    onSelect: (value: string) => void;
}) {
    const [open, setOpen] = useState(false);
    const wrapperRef = useRef<HTMLDivElement>(null);
    const triggerRef = useRef<HTMLButtonElement>(null);
    const active = options.find((option) => option.id === selected);

    useEffect(() => {
        if (!open) return;
        const dismiss = (event: PointerEvent) => {
            if (!wrapperRef.current?.contains(event.target as Node)) setOpen(false);
        };
        document.addEventListener("pointerdown", dismiss);
        return () => document.removeEventListener("pointerdown", dismiss);
    }, [open]);

    const moveFocus = (direction: number) => {
        const items = Array.from(wrapperRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? []);
        const index = items.indexOf(document.activeElement as HTMLButtonElement);
        items[(index + direction + items.length) % items.length]?.focus();
    };

    return (
        <div ref={wrapperRef} className="relative" onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false);
        }}>
            <button ref={triggerRef} type="button" aria-haspopup="menu" aria-expanded={open}
                onClick={() => setOpen((value) => !value)}
                onKeyDown={(event) => {
                    if (event.key === "Escape" && open) {
                        event.preventDefault();
                        setOpen(false);
                    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                        event.preventDefault();
                        setOpen(true);
                        requestAnimationFrame(() => moveFocus(event.key === "ArrowDown" ? 1 : -1));
                    }
                }}
                className={`inline-flex h-9 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 ${active ? "bg-indigo-50 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200" : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"}`}>
                {active && <span aria-hidden="true" className={`size-1.5 rounded-full ${active.dot}`} />}
                {active ? <>{active.label} <span className="tabular-nums text-slate-500 dark:text-slate-400">{active.count}</span></> : "More statuses"}
                <ChevronDown size={14} aria-hidden="true" />
            </button>
            {open && (
                <div role="menu" aria-label="More table statuses"
                    onKeyDown={(event) => {
                        if (event.key === "Escape") {
                            event.preventDefault();
                            setOpen(false);
                            triggerRef.current?.focus();
                        } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                            event.preventDefault();
                            moveFocus(event.key === "ArrowDown" ? 1 : -1);
                        } else if (event.key === "Home" || event.key === "End") {
                            event.preventDefault();
                            const items = wrapperRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]');
                            items?.[event.key === "Home" ? 0 : items.length - 1]?.focus();
                        }
                    }}
                    className="absolute left-0 top-full z-50 mt-1 w-48 rounded-lg border border-slate-200 bg-white p-1 shadow-lg dark:border-slate-700 dark:bg-slate-900">
                    {options.map((option) => (
                        <button key={option.id} type="button" role="menuitemradio" aria-checked={selected === option.id}
                            onClick={() => { onSelect(selected === option.id ? "all" : option.id); setOpen(false); triggerRef.current?.focus(); }}
                            className="flex min-h-9 w-full items-center gap-2 rounded-md px-2.5 text-left text-[13px] text-slate-700 hover:bg-slate-100 focus-visible:bg-slate-100 focus-visible:outline-none dark:text-slate-200 dark:hover:bg-slate-800 dark:focus-visible:bg-slate-800">
                            <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${option.dot}`} />
                            <span className="min-w-0 flex-1">{option.label}</span>
                            <span className="tabular-nums text-slate-500 dark:text-slate-400">{option.count}</span>
                            <span className="w-4">{selected === option.id && <Check size={14} aria-hidden="true" />}</span>
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
}
