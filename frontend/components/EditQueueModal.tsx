"use client";

import { createEmptyFloor, reconcileTables, readLegacyFloorLayout } from "./dine/hooks/useFloorLayout";
import { generateFloorId, getFloorAbbreviation, resolveFloorFullName } from "./dine/floorLabels";
import ModalPortal from "./ui/ModalPortal";
import React, { useState, useRef, useEffect } from "react";
import { api, ApiError } from "@/lib/api";
import type { CounterLaneConfig, QueueResponse, TableConfig } from "@/types/api";
import { useBranch } from "@/context/BranchContext";
import { Clock, AlertCircle, Utensils, Trash2, PlusCircle, X, Users, Building2, Check, ChevronDown, ArrowRightLeft, Stethoscope, Mail, Upload } from "lucide-react";
import { toast } from "sonner";
import type { DoctorStatus } from "@/types/api";

interface Props {
    isOpen: boolean;
    onClose: () => void;
    onUpdated: () => void;
    queue: QueueResponse | null;
}

export default function EditQueueModal({ isOpen, onClose, onUpdated, queue }: Props) {
    const { hasAppointmentFeature, isHospital, isGeneral, isCounterSystem, departments: hospitalDepartments, floors: hospitalFloors } = useBranch();
    const [name, setName] = useState("");
    const [prefix, setPrefix] = useState("A");
    const [startingSequence, setStartingSequence] = useState<number>(1);
    const [openTime, setOpenTime] = useState("");
    const [closeTime, setCloseTime] = useState("");
    const [queueType, setQueueType] = useState<"normal" | "service_lines" | "zone">("normal");
    const [maxCapacity, setMaxCapacity] = useState<number>(15);
    const [zoneDurationMins, setZoneDurationMins] = useState<number>(30);
    const [serviceLines, setServiceLines] = useState(2);
    const [laneConfig, setLaneConfig] = useState<CounterLaneConfig[]>([]);
    const [appointmentEnabled, setAppointmentEnabled] = useState(false);
    const [tables, setTables] = useState<TableConfig[]>([]);

    // Multi-floor & simplified table setup state for Dine-in queue
    const [floorsSetup, setFloorsSetup] = useState<Array<{ id: string; name: string }>>([
        { id: "ground", name: "Ground Floor (Down)" },
    ]);
    const [activeSetupFloorId, setActiveSetupFloorId] = useState<string>("ground");
    const [isAddingFloor, setIsAddingFloor] = useState(false);
    const [newFloorInputName, setNewFloorInputName] = useState("");
    const [tableCountInput, setTableCountInput] = useState<string>("4");
    const [defaultCapacityInput, setDefaultCapacityInput] = useState<string>("4");
    const [showCustomTableList, setShowCustomTableList] = useState(true);

    // Hospital doctor metadata
    const [departmentId, setDepartmentId] = useState("");
    const [floorId, setFloorId] = useState("");
    const [roomNumber, setRoomNumber] = useState("");
    const [doctorName, setDoctorName] = useState("");
    const [doctorEmail, setDoctorEmail] = useState("");
    const [doctorPhotoUrl, setDoctorPhotoUrl] = useState<string | null>(null);
    const [sessionTokenCap, setSessionTokenCap] = useState("");
    const [doctorStatus, setDoctorStatus] = useState<DoctorStatus>("available");
    const [sendingEmail, setSendingEmail] = useState(false);
    const [emailNotice, setEmailNotice] = useState<{ sent: boolean; detail: string } | null>(null);
    const [uploadingPhoto, setUploadingPhoto] = useState(false);

    const isDineQueue = Boolean(
        (queue?.table_config && queue.table_config.length > 0) ||
        queue?.industry_template === "dining" ||
        queue?.industry_template === "hotel"
    );
    
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const initializedSessionRef = useRef<string | null>(null);

    useEffect(() => {
        if (!isOpen) {
            initializedSessionRef.current = null;
            setIsAddingFloor(false);
            setNewFloorInputName("");
            return;
        }
        if (queue && initializedSessionRef.current !== queue.id) {
            initializedSessionRef.current = queue.id;
            setName(queue.name || "");
            setPrefix(queue.prefix || (queue.table_config?.length ? "T" : "A"));
            setStartingSequence(queue.starting_sequence || 1);
            setOpenTime(queue.open_time || "");
            setCloseTime(queue.close_time || "");
            setAppointmentEnabled(!!queue.appointment_enabled);
            if (isHospital) {
                setDepartmentId(queue.department_id || "");
                setFloorId(queue.floor_id || "");
                setRoomNumber(queue.room_number || "");
                setDoctorName(queue.doctor_name || "");
                setDoctorEmail(queue.doctor_email || "");
                setDoctorPhotoUrl(queue.doctor_photo_url || null);
                setSessionTokenCap(queue.session_token_cap ? String(queue.session_token_cap) : "");
                const rawDocStatus = queue.doctor_status || "available";
                const normDocStatus =
                    rawDocStatus === "in_consult"
                        ? "in_consultation"
                        : rawDocStatus === "on_rounds"
                          ? "emergency_away"
                          : rawDocStatus === "off_duty"
                            ? "ended"
                            : rawDocStatus;
                setDoctorStatus(normDocStatus as DoctorStatus);
                setEmailNotice(null);
            }
            if (queue.table_config && queue.table_config.length > 0) {
                const saved = queue.floor_layout ?? readLegacyFloorLayout(queue.id);
                const detectedFloors = saved?.floors.map(({ id, name }) => ({ id, name })) ?? [];
                const rawSections = Array.from(new Set(queue.table_config.map(t => t.section).filter(Boolean))) as string[];
                if (detectedFloors.length > 0) {
                    rawSections.forEach(sec => {
                        if (!detectedFloors.some(f => f.id === sec)) {
                            detectedFloors.push({
                                id: sec,
                                name: resolveFloorFullName(sec, saved?.floors ?? []),
                            });
                        }
                    });
                    setFloorsSetup(detectedFloors);
                    setActiveSetupFloorId(detectedFloors[0].id);
                } else if (rawSections.length > 1) {
                    const built = rawSections.map(sec => ({
                        id: sec,
                        name: resolveFloorFullName(sec, []),
                    }));
                    setFloorsSetup(built);
                    setActiveSetupFloorId(built[0].id);
                } else {
                    setFloorsSetup([{ id: "ground", name: "Ground Floor (Down)" }]);
                    setActiveSetupFloorId("ground");
                }

                const initialTables = queue.table_config.map(t => ({
                    ...t,
                    section: t.section || "ground",
                }));
                setTables(initialTables);
                setTableCountInput(String(initialTables.length));
                const firstCap = initialTables[0]?.capacity;
                setDefaultCapacityInput(String(firstCap && firstCap >= 1 ? firstCap : 4));
            } else if (isCounterSystem) {
                const count = Math.max(1, queue.service_lines || queue.lane_config?.length || 1);
                setQueueType("service_lines");
                setServiceLines(count);
                const existing = Array.isArray(queue.lane_config) ? queue.lane_config : [];
                setLaneConfig(
                    Array.from({ length: count }, (_, idx) => {
                        const ln = idx + 1;
                        const found = existing.find((l) => l.line_number === ln);
                        return found ? { line_number: ln, label: found.label || `Counter ${ln}`, is_paused: Boolean(found.is_paused) } : { line_number: ln, label: `Counter ${ln}`, is_paused: false };
                    })
                );
            } else if (isGeneral) {
                setQueueType("normal");
                setServiceLines(0);
            } else if (queue.queue_type === "zone" || (queue.max_capacity && queue.max_capacity > 0)) {
                setQueueType("zone");
                setMaxCapacity(queue.max_capacity || 15);
                setZoneDurationMins(queue.zone_duration_mins || 30);
            } else if ((queue.service_lines || 0) > 0) {
                setQueueType("service_lines");
                setServiceLines(queue.service_lines || 2);
            } else {
                setQueueType("normal");
                setServiceLines(2);
            }
            setError(null);
            setTimeout(() => inputRef.current?.focus(), 100);
        }
    }, [isOpen, queue]);

    useEffect(() => {
        function onKey(e: KeyboardEvent) {
            if (e.key === "Escape" && isOpen) onClose();
        }
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [isOpen, onClose]);

    const addFloorSetup = (customName?: string) => {
        if (floorsSetup.length >= 5) {
            setError("Maximum 5 floors or areas supported.");
            return;
        }
        const nextNum = floorsSetup.length + 1;
        const defaultNames = ["First Floor (Up)", "Second Floor (Up)", "Outdoor Terrace", "Rooftop Lounge"];
        const floorName = (customName || newFloorInputName).trim() || defaultNames[nextNum - 2] || `Floor ${nextNum}`;
        const newId = generateFloorId(floorName, floorsSetup.map(f => f.id));

        setFloorsSetup(prev => [...prev, { id: newId, name: floorName }]);
        setActiveSetupFloorId(newId);
        setIsAddingFloor(false);
        setNewFloorInputName("");

        // If currently 1 floor and >= 4 tables, automatically split half to the new floor
        if (floorsSetup.length === 1 && tables.length >= 4) {
            const moveCount = Math.floor(tables.length / 2);
            setTables(prev => {
                const updated = [...prev];
                for (let i = updated.length - moveCount; i < updated.length; i++) {
                    updated[i] = { ...updated[i], section: newId };
                }
                return updated;
            });
        }
    };

    const removeFloorSetup = (id: string) => {
        if (floorsSetup.length <= 1) {
            setError("At least one floor or area is required.");
            return;
        }
        const remaining = floorsSetup.filter(f => f.id !== id);
        const fallbackId = remaining[0].id;
        const removedIds = new Set(tables.filter(t => t.section === id).map(t => t.id));
        setTables(prev => prev.map(t => {
            if (t.section === id) {
                return { ...t, section: fallbackId, joinedWith: [], joinedGroupId: null };
            }
            if (Array.isArray(t.joinedWith) && t.joinedWith.some(pid => removedIds.has(pid))) {
                const kept = t.joinedWith.filter(pid => !removedIds.has(pid));
                return { ...t, joinedWith: kept, joinedGroupId: kept.length > 0 ? t.joinedGroupId : null };
            }
            return t;
        }));
        setFloorsSetup(remaining);
        if (activeSetupFloorId === id) {
            setActiveSetupFloorId(fallbackId);
        }
    };

    const handleSetTotalTables = (targetCount: number) => {
        const target = Math.min(50, Math.max(1, targetCount));
        const defaultCap = Math.min(50, Math.max(1, parseInt(defaultCapacityInput, 10) || 4));
        if (target === tables.length) return;
        if (target > tables.length) {
            const addedCount = target - tables.length;
            const added: TableConfig[] = [];
            let maxId = Math.max(0, ...tables.map(t => t.id));
            const fallbackFloor =
                activeSetupFloorId && activeSetupFloorId !== "all"
                    ? activeSetupFloorId
                    : floorsSetup[0]?.id || "ground";
            for (let i = 0; i < addedCount; i++) {
                maxId += 1;
                added.push({
                    id: maxId,
                    name: `Table ${maxId}`,
                    capacity: defaultCap,
                    section: floorsSetup.length > 1 && activeSetupFloorId === "all"
                        ? (floorsSetup[i % floorsSetup.length]?.id || fallbackFloor)
                        : fallbackFloor,
                    shape: defaultCap <= 2 ? "round" : defaultCap >= 6 ? "booth" : "square",
                });
            }
            setTables(prev => [...prev, ...added]);
        } else {
            setTables(prev => prev.slice(0, target));
        }
    };

    const handleSetFloorTableCount = (floorId: string, count: number) => {
        const targetCount = Math.max(0, count);
        if (floorsSetup.length <= 1) return;

        if (floorsSetup.length === 2) {
            const otherFloor = floorsSetup.find(f => f.id !== floorId);
            if (!otherFloor) return;
            const boundedTarget = Math.min(tables.length, targetCount);
            setTables(prev => {
                let assignedToThis = 0;
                return prev.map((t) => {
                    if (assignedToThis < boundedTarget) {
                        assignedToThis++;
                        return { ...t, section: floorId };
                    }
                    return { ...t, section: otherFloor.id };
                });
            });
        } else {
            setTables(prev => {
                const currentFloorTables = prev.filter(t => (t.section || floorsSetup[0].id) === floorId);
                if (currentFloorTables.length === targetCount) return prev;

                if (targetCount > currentFloorTables.length) {
                    let needed = targetCount - currentFloorTables.length;
                    return prev.map(t => {
                        if (needed > 0 && (t.section || floorsSetup[0].id) !== floorId) {
                            needed--;
                            return { ...t, section: floorId };
                        }
                        return t;
                    });
                }
                let excess = currentFloorTables.length - targetCount;
                const otherFloor = floorsSetup.find(f => f.id !== floorId) || floorsSetup[0];
                return prev.map(t => {
                    if (excess > 0 && (t.section || floorsSetup[0].id) === floorId) {
                        excess--;
                        return { ...t, section: otherFloor.id };
                    }
                    return t;
                });
            });
        }
    };

    const splitEvenlyAcrossFloors = () => {
        if (floorsSetup.length <= 1 || tables.length === 0) return;
        const perFloor = Math.floor(tables.length / floorsSetup.length);
        const remainder = tables.length % floorsSetup.length;

        const dist: string[] = [];
        floorsSetup.forEach((fl, idx) => {
            const floorCount = perFloor + (idx < remainder ? 1 : 0);
            for (let i = 0; i < floorCount; i++) dist.push(fl.id);
        });

        setTables(prev => prev.map((t, idx) => ({
            ...t,
            section: dist[idx] || floorsSetup[0].id,
        })));
    };

    const moveTableToFloor = (index: number, targetFloorId: string) => {
        setTables(prev => {
            const next = [...prev];
            next[index] = { ...next[index], section: targetFloorId };
            return next;
        });
    };

    const addTable = () => {
        if (tables.length >= 50) {
            setError("Maximum 50 tables allowed for now.");
            return;
        }
        const defaultCap = Math.min(50, Math.max(1, parseInt(defaultCapacityInput, 10) || 4));
        const targetFloorId = activeSetupFloorId === "all"
            ? (floorsSetup[0]?.id || "ground")
            : activeSetupFloorId;
        setTables(prev => {
            const nextId = Math.max(0, ...prev.map(table => table.id)) + 1;
            const next: TableConfig[] = [
                ...prev,
                {
                    id: nextId,
                    name: `Table ${nextId}`,
                    capacity: defaultCap,
                    section: targetFloorId,
                    shape: defaultCap <= 2 ? "round" : defaultCap >= 6 ? "booth" : "square",
                },
            ];
            setTableCountInput(String(next.length));
            return next;
        });
    };

    const updateTable = (index: number, updates: Partial<TableConfig>) => {
        setTables(prev => {
            const next = [...prev];
            next[index] = { ...next[index], ...updates };
            return next;
        });
    };

    const removeTable = (index: number) => {
        if (tables.length <= 1) {
            setError("At least one table is required.");
            return;
        }
        setTables(prev => {
            const filtered = prev.filter((_, i) => i !== index);
            setTableCountInput(String(filtered.length));
            return filtered;
        });
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!queue || !name.trim()) return;

        setIsLoading(true);
        setError(null);
        try {
            const payload: Parameters<typeof api.updateQueue>[1] = { 
                name: name.trim(), 
                prefix: prefix.trim() || (isDineQueue ? "T" : "A"),
                starting_sequence: startingSequence || 1,
                open_time: openTime || undefined,
                close_time: closeTime || undefined,
                appointment_enabled: hasAppointmentFeature ? appointmentEnabled : false,
            };

            if (isDineQueue) {
                const formattedTables = tables.map((t, idx) => ({
                    ...t,
                    name: t.name.trim() || `Table ${t.id || idx + 1}`,
                    capacity: Math.min(50, Math.max(1, Number(t.capacity) || 4)),
                    section: t.section || floorsSetup[0]?.id || "ground",
                    shape: t.shape === "banquet" ? "square" : t.shape,
                }));
                payload.table_config = formattedTables;
                payload.service_lines = formattedTables.length;

                const saved = queue.floor_layout ?? readLegacyFloorLayout(queue.id);
                const floors = floorsSetup.map(({ id, name }) => ({
                    ...(saved?.floors.find(floor => floor.id === id) ?? createEmptyFloor(id, name)), name,
                }));
                payload.floor_layout = reconcileTables({ ...saved, floors }, formattedTables);
            } else if (isHospital) {
                const capParsed = sessionTokenCap.trim() ? parseInt(sessionTokenCap.trim(), 10) : null;
                payload.queue_type = "normal";
                payload.service_lines = 0;
                payload.max_capacity = 0;
                payload.department_id = departmentId || null;
                payload.floor_id = floorId || null;
                payload.room_number = roomNumber.trim() || null;
                payload.doctor_name = doctorName.trim() || null;
                payload.doctor_email = doctorEmail.trim() || null;
                payload.session_token_cap = capParsed && capParsed > 0 ? capParsed : null;
                payload.doctor_status = doctorStatus;
                payload.industry_template = "hospital";
            } else if (isGeneral) {
                payload.queue_type = "normal";
                payload.service_lines = 0;
                payload.max_capacity = 0;
                payload.zone_duration_mins = null;
            } else if (isCounterSystem) {
                const count = Math.max(1, Math.min(50, serviceLines || 1));
                payload.queue_type = "service_lines";
                payload.service_lines = count;
                payload.max_capacity = 0;
                payload.zone_duration_mins = null;
                payload.lane_config = Array.from({ length: count }, (_, idx) => {
                    const ln = idx + 1;
                    const found = laneConfig.find((l) => l.line_number === ln);
                    return {
                        line_number: ln,
                        label: found?.label?.trim() || `Counter ${ln}`,
                        is_paused: Boolean(found?.is_paused),
                    };
                });
            } else {
                payload.queue_type = queueType;
                payload.service_lines = queueType === "service_lines" ? serviceLines : 0;
                payload.max_capacity = queueType === "zone" ? maxCapacity : 0;
                payload.zone_duration_mins = queueType === "zone" && zoneDurationMins ? zoneDurationMins : null;
            }

            await api.updateQueue(queue.id, payload);
            onUpdated();
            onClose();
        } catch (err: unknown) {
            const msg = err instanceof ApiError ? err.detail : "Failed to update queue settings.";
            setError(msg);
        } finally {
            setIsLoading(false);
        }
    };

    if (!isOpen || !queue) return null;

    return (
        <ModalPortal>
        <div
            className="fixed inset-0 z-[100] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
        >
            {/* Backdrop */}
            <div 
                className="fixed inset-0 bg-slate-900/50 dark:bg-black/70 backdrop-blur-xs transition-opacity duration-300 animate-in fade-in" 
                onClick={onClose} 
            />

            {/* Slide-over Drawer Container */}
            <div className="fixed inset-y-0 right-0 max-w-full flex pl-0 sm:pl-6 md:pl-10">
                <div className={`w-screen ${isDineQueue ? "max-w-xl md:max-w-2xl" : "max-w-lg md:max-w-xl"} bg-white dark:bg-slate-900 shadow-2xl border-l border-slate-200/80 dark:border-white/10 flex flex-col h-full animate-in slide-in-from-right duration-300 ease-out`}>
                    
                    {/* Sticky Drawer Header */}
                    <div className="px-4 py-4 sm:px-6 sm:py-5 border-b border-slate-100 dark:border-white/5 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm flex items-start justify-between gap-4 shrink-0">
                        <div className="flex items-center gap-3 min-w-0">
                            <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                                {isDineQueue ? (
                                    <Utensils className="w-5 h-5" />
                                ) : (
                                    <Clock className="w-5 h-5" />
                                )}
                            </div>
                            <div className="min-w-0">
                                <h3 className="text-base sm:text-lg font-black text-slate-900 dark:text-white tracking-tight truncate">
                                    {isDineQueue ? "Dining Floor Settings" : "Queue Settings"}
                                </h3>
                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                                    {isDineQueue ? "Configure table capacities and operating hours." : "Configure queue parameters and automated daily session schedule."}
                                </p>
                            </div>
                        </div>

                        <button
                            type="button"
                            onClick={onClose}
                            className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 transition-colors shrink-0"
                        >
                            <X className="w-4 h-4" />
                        </button>
                    </div>

                    {/* Form Body with Scrollable Area and Sticky Footer */}
                    <form onSubmit={handleSubmit} className="flex-1 flex flex-col min-h-0 overflow-hidden">
                        <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-6 space-y-4 sm:space-y-5">
                    <div>
                        <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                            {isDineQueue ? "Floor / Section Name" : "Queue Name"}
                        </label>
                        <input
                            ref={inputRef}
                            type="text"
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            placeholder={isDineQueue ? "e.g. Dining Floor" : "e.g. General Consultation"}
                            required
                            maxLength={150}
                            className="w-full rounded-xl border border-slate-300 dark:border-white/10 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-800 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-none transition-shadow"
                            disabled={isLoading}
                        />
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                        <div>
                            <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Token Prefix</label>
                            <input
                                type="text"
                                value={prefix}
                                onChange={(e) => setPrefix(e.target.value.replace(/[^a-zA-Z]/g, '').toUpperCase())}
                                placeholder={isDineQueue ? "T" : "A"}
                                maxLength={3}
                                className="w-full rounded-xl border border-slate-300 dark:border-white/10 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm font-mono font-bold text-slate-800 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-none transition-shadow"
                                disabled={isLoading}
                            />
                        </div>
                        <div>
                            <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Start Sequence</label>
                            <input
                                type="number"
                                min="1"
                                value={startingSequence}
                                onChange={(e) => setStartingSequence(parseInt(e.target.value) || 1)}
                                className="w-full rounded-xl border border-slate-300 dark:border-white/10 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm font-mono font-bold text-slate-800 dark:text-white focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-none transition-shadow"
                                disabled={isLoading}
                            />
                        </div>
                    </div>

                    {/* Daily Automated Operating Schedule */}
                    {!isDineQueue && (
                        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-800 space-y-3">
                            <div className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                                <Clock className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                                Daily Operating Hours
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Open Time</label>
                                    <input
                                        type="time"
                                        value={openTime}
                                        onChange={(e) => setOpenTime(e.target.value)}
                                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono font-bold text-slate-800 dark:text-white focus:border-indigo-500 focus:outline-none"
                                        disabled={isLoading}
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Close Time</label>
                                    <input
                                        type="time"
                                        value={closeTime}
                                        onChange={(e) => setCloseTime(e.target.value)}
                                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono font-bold text-slate-800 dark:text-white focus:border-indigo-500 focus:outline-none"
                                        disabled={isLoading}
                                    />
                                </div>
                            </div>

                            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-tight">
                                Supports overnight operating hours (e.g. 09:00 AM to 03:00 AM next day).
                            </p>
                        </div>
                    )}

                    {/* Queue Mode / Table Setup */}
                    {isDineQueue ? (
                        <div className="space-y-4">
                            {/* ── Simple Table Count & Default Capacity Setup (matching New Queue) ── */}
                            <div className="bg-white dark:bg-slate-800/80 rounded-2xl border border-slate-200/90 dark:border-white/10 p-3.5 space-y-3 shadow-2xs">
                                <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2">
                                        <div className="w-7 h-7 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                                            <Utensils className="w-3.5 h-3.5" />
                                        </div>
                                        <div>
                                            <h4 className="text-xs font-bold text-slate-900 dark:text-white tracking-tight">
                                                Tables Setup
                                            </h4>
                                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                                Adjust table count, default seats, and customize any table below.
                                            </p>
                                        </div>
                                    </div>
                                    <span className="text-xs font-bold px-3 py-1 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/40 shadow-xs shrink-0">
                                        {tables.length} Tables · {tables.reduce((acc, t) => acc + (Number(t.capacity) || 0), 0)} Seats
                                    </span>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <div>
                                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                                            No. of Tables
                                        </label>
                                        <input
                                            type="number"
                                            min={1}
                                            max={50}
                                            value={tableCountInput}
                                            onChange={(e) => {
                                                const raw = e.target.value;
                                                setTableCountInput(raw);
                                                const parsed = parseInt(raw, 10);
                                                if (!isNaN(parsed) && parsed >= 1 && parsed <= 50) {
                                                    handleSetTotalTables(parsed);
                                                }
                                            }}
                                            onBlur={() => {
                                                const parsed = Math.min(50, Math.max(1, parseInt(tableCountInput, 10) || tables.length || 1));
                                                setTableCountInput(String(parsed));
                                                handleSetTotalTables(parsed);
                                            }}
                                            placeholder="e.g. 10"
                                            className="w-full rounded-xl border border-slate-200 dark:border-white/10 shadow-xs bg-slate-50/70 dark:bg-slate-900 px-3.5 py-2 text-sm font-bold text-slate-900 dark:text-white focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/20 focus:outline-none transition-all"
                                        />
                                    </div>

                                    <div>
                                        <div className="flex items-center justify-between mb-1">
                                            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                                                Default Table Capacity (Pax)
                                            </label>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    const cap = Math.min(50, Math.max(1, parseInt(defaultCapacityInput, 10) || 4));
                                                    setDefaultCapacityInput(String(cap));
                                                    setTables((prev) =>
                                                        prev.map((t) => ({
                                                            ...t,
                                                            capacity: cap,
                                                            shape: (cap <= 2 ? "round" : cap >= 6 ? "booth" : "square") as TableConfig["shape"],
                                                        }))
                                                    );
                                                }}
                                                className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                                            >
                                                Apply to all
                                            </button>
                                        </div>
                                        <input
                                            type="number"
                                            min={1}
                                            max={50}
                                            value={defaultCapacityInput}
                                            onChange={(e) => setDefaultCapacityInput(e.target.value)}
                                            onBlur={() => {
                                                const cap = Math.min(50, Math.max(1, parseInt(defaultCapacityInput, 10) || 4));
                                                setDefaultCapacityInput(String(cap));
                                            }}
                                            placeholder="e.g. 4"
                                            className="w-full rounded-xl border border-slate-200 dark:border-white/10 shadow-xs bg-slate-50/70 dark:bg-slate-900 px-3.5 py-2 text-sm font-bold text-slate-900 dark:text-white focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/20 focus:outline-none transition-all"
                                        />
                                    </div>
                                </div>
                            </div>

                            {/* ── Dining Floors & Areas ── */}
                            <div className="bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-200/90 dark:border-white/10 p-3.5 space-y-3">
                                <div className="flex items-center justify-between">
                                    <div>
                                        <span className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                                            <Building2 className="w-3.5 h-3.5 text-indigo-500" />
                                            Dining Floors & Areas
                                        </span>
                                        <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                                            Distribute your {tables.length} tables across restaurant sections
                                        </p>
                                    </div>
                                    {!isAddingFloor && (
                                        <button
                                            type="button"
                                            onClick={() => setIsAddingFloor(true)}
                                            disabled={floorsSetup.length >= 5}
                                            className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                        >
                                            <PlusCircle className="w-3.5 h-3.5" />
                                            Add Area
                                        </button>
                                    )}
                                </div>

                                {/* Add Floor Input Bar */}
                                {isAddingFloor && (
                                    <div className="flex items-center gap-2 p-2 rounded-xl bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-900/50 animate-in fade-in">
                                        <Building2 className="w-4 h-4 text-indigo-500 shrink-0 ml-1" />
                                        <input
                                            type="text"
                                            value={newFloorInputName}
                                            onChange={(e) => setNewFloorInputName(e.target.value)}
                                            placeholder="e.g. First Floor (Up), Terrace, Rooftop..."
                                            className="flex-1 text-xs font-semibold bg-transparent text-slate-900 dark:text-white focus:outline-none placeholder:text-slate-400"
                                            autoFocus
                                            onKeyDown={(e) => {
                                                if (e.key === "Enter") {
                                                    e.preventDefault();
                                                    addFloorSetup();
                                                } else if (e.key === "Escape") {
                                                    e.preventDefault();
                                                    e.stopPropagation();
                                                    setIsAddingFloor(false);
                                                    setNewFloorInputName("");
                                                }
                                            }}
                                        />
                                        <button
                                            type="button"
                                            onClick={() => addFloorSetup()}
                                            className="px-2.5 py-1 text-xs font-bold rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 cursor-pointer"
                                        >
                                            Add
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setIsAddingFloor(false);
                                                setNewFloorInputName("");
                                            }}
                                            className="p-1 rounded-lg text-slate-400 hover:text-slate-600 cursor-pointer"
                                        >
                                            <X className="w-3.5 h-3.5" />
                                        </button>
                                    </div>
                                )}

                                {/* Floor Chips Grid */}
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                    {floorsSetup.map((fl, flIdx) => {
                                        const floorTables = tables.filter(t => (t.section || floorsSetup[0]?.id || "ground") === fl.id);
                                        const isSelected = activeSetupFloorId === fl.id;
                                        return (
                                            <div
                                                key={fl.id}
                                                onClick={() => setActiveSetupFloorId(fl.id)}
                                                className={`p-2.5 rounded-xl border bg-white dark:bg-slate-900/90 flex items-center justify-between gap-2 shadow-xs transition-all cursor-pointer ${
                                                    isSelected
                                                        ? "border-indigo-400 dark:border-indigo-600 ring-2 ring-indigo-500/10"
                                                        : "border-slate-200 dark:border-white/5 hover:border-slate-300"
                                                }`}
                                            >
                                                <div className="min-w-0 flex items-center gap-2">
                                                    <div className="w-6 h-6 rounded-md flex items-center justify-center text-[11px] font-bold shrink-0 bg-indigo-500/10 text-indigo-700 dark:text-indigo-400">
                                                        {flIdx + 1}
                                                    </div>
                                                    <div className="truncate">
                                                        <div className="text-xs font-bold text-slate-900 dark:text-white truncate flex items-center gap-1.5">
                                                            <span className="truncate">{fl.name}</span>
                                                            <span className="text-[10px] font-black px-1.5 py-0.2 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800/50 shrink-0">
                                                                {getFloorAbbreviation(fl.name, floorsSetup)}
                                                            </span>
                                                        </div>
                                                        <div className="text-[10px] text-slate-500 dark:text-slate-400 font-medium">
                                                            {floorTables.reduce((a, b) => a + (Number(b.capacity) || 0), 0)} Seats
                                                        </div>
                                                    </div>
                                                </div>

                                                <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                                                    {floorsSetup.length > 1 ? (
                                                        <div className="flex items-center gap-1 bg-slate-50 dark:bg-slate-800 px-1.5 py-0.5 rounded-lg border border-slate-200 dark:border-white/10">
                                                            <input
                                                                type="number"
                                                                min={0}
                                                                max={tables.length}
                                                                value={floorTables.length}
                                                                onChange={(e) => handleSetFloorTableCount(fl.id, parseInt(e.target.value, 10) || 0)}
                                                                className="w-10 text-center text-xs font-bold bg-transparent text-slate-900 dark:text-white focus:outline-none"
                                                            />
                                                            <span className="text-[10px] text-slate-400 font-bold">tables</span>
                                                        </div>
                                                    ) : (
                                                        <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded-md bg-indigo-500/10 text-indigo-700 dark:text-indigo-400 border border-indigo-500/20">
                                                            {floorTables.length} tables
                                                        </span>
                                                    )}

                                                    {floorsSetup.length > 1 && (
                                                        <button
                                                            type="button"
                                                            onClick={() => removeFloorSetup(fl.id)}
                                                            className="p-1 rounded text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                                                            title="Remove Floor"
                                                        >
                                                            <Trash2 className="w-3.5 h-3.5" />
                                                        </button>
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>

                                {/* Split Evenly Helper when 2+ floors exist */}
                                {floorsSetup.length > 1 && (
                                    <div className="flex items-center justify-between pt-1 border-t border-slate-200/70 dark:border-white/5">
                                        <span className="text-[10px] text-slate-500 dark:text-slate-400">
                                            Total: {tables.length} tables across {floorsSetup.length} floors
                                        </span>
                                        <button
                                            type="button"
                                            onClick={splitEvenlyAcrossFloors}
                                            className="px-2.5 py-1 rounded-lg text-[10.5px] font-bold bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 border border-indigo-200/60 dark:border-indigo-800/40 transition-all cursor-pointer flex items-center gap-1"
                                        >
                                            <ArrowRightLeft className="w-3 h-3" />
                                            Split Evenly
                                        </button>
                                    </div>
                                )}
                            </div>

                            {/* ── Live Summary Card ── */}
                            <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-800/80 border border-slate-200/90 dark:border-white/10 shadow-2xs flex items-center justify-between">
                                <div className="flex items-center gap-3">
                                    <div className="w-6 h-6 rounded-full bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                                        <Check className="w-3.5 h-3.5 stroke-[3]" />
                                    </div>
                                    <div>
                                        <span className="text-xs font-bold text-slate-900 dark:text-white block">
                                            Live Summary
                                        </span>
                                        <span className="text-[11px] text-slate-500 dark:text-slate-400 block font-normal">
                                            Based on current inputs
                                        </span>
                                    </div>
                                </div>
                                <div className="text-right">
                                    <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                                        {tables.length} Tables · {tables.reduce((acc, t) => acc + (Number(t.capacity) || 0), 0)} Seats
                                    </span>
                                </div>
                            </div>

                            {/* ── Configure Custom Table Names & Booths ── */}
                            <div className="rounded-2xl border border-slate-200 dark:border-white/10 overflow-hidden bg-white dark:bg-slate-900/60">
                                <button
                                    type="button"
                                    onClick={() => setShowCustomTableList(prev => !prev)}
                                    className="w-full flex items-center justify-between p-3.5 bg-slate-50/70 dark:bg-slate-800/50 hover:bg-slate-100/70 dark:hover:bg-slate-800/80 transition-colors cursor-pointer text-left"
                                >
                                    <div className="flex items-center gap-2">
                                        <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                                            Configure Custom Table Names & Booths
                                        </span>
                                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-200/80 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
                                            {tables.length} tables
                                        </span>
                                    </div>
                                    <div className="flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400 font-medium">
                                        <span>{showCustomTableList ? "Hide individual tables" : "Edit individual tables"}</span>
                                        <ChevronDown className={`w-4 h-4 transition-transform duration-200 ${showCustomTableList ? "rotate-180" : ""}`} />
                                    </div>
                                </button>

                                {showCustomTableList && (
                                    <div className="p-3 space-y-2.5 border-t border-slate-200 dark:border-white/10 animate-in fade-in duration-200">
                                        {/* Floor Filter Tabs when multiple floors */}
                                        {floorsSetup.length > 1 && (
                                            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none border-b border-slate-200 dark:border-white/10">
                                                <button
                                                    type="button"
                                                    onClick={() => setActiveSetupFloorId("all")}
                                                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold shrink-0 transition-all cursor-pointer ${
                                                        activeSetupFloorId === "all"
                                                            ? "bg-slate-900 dark:bg-white text-white dark:text-slate-900"
                                                            : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                                                    }`}
                                                >
                                                    All Tables ({tables.length})
                                                </button>
                                                {floorsSetup.map(fl => {
                                                    const count = tables.filter(t => (t.section || floorsSetup[0]?.id || "ground") === fl.id).length;
                                                    const isSel = activeSetupFloorId === fl.id;
                                                    return (
                                                        <button
                                                            key={fl.id}
                                                            type="button"
                                                            onClick={() => setActiveSetupFloorId(fl.id)}
                                                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold shrink-0 transition-all flex items-center gap-1.5 cursor-pointer ${
                                                                isSel
                                                                    ? "bg-indigo-600 text-white font-black shadow-xs"
                                                                    : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                                                            }`}
                                                        >
                                                            <span>{fl.name}</span>
                                                            <span className={`text-[10px] px-1 rounded-full ${isSel ? "bg-white/20 text-white" : "bg-slate-200 dark:bg-slate-700"}`}>
                                                                {count}
                                                            </span>
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        )}

                                        <div className="max-h-64 overflow-y-auto space-y-1.5 pr-1">
                                            {tables
                                                .map((tbl, originalIdx) => ({ tbl, originalIdx }))
                                                .filter(({ tbl }) => activeSetupFloorId === "all" || (tbl.section || floorsSetup[0]?.id || "ground") === activeSetupFloorId)
                                                .map(({ tbl, originalIdx }) => (
                                                    <div key={tbl.id ?? originalIdx} className="flex flex-col sm:flex-row sm:items-center gap-2 bg-slate-50/60 dark:bg-slate-800/80 p-2 sm:p-2.5 rounded-xl border border-slate-200/80 dark:border-white/10 shadow-2xs">
                                                        <div className="flex items-center gap-2 flex-1 min-w-0">
                                                            <div className="w-6 h-6 rounded-md bg-indigo-500/10 text-indigo-700 dark:text-indigo-400 flex items-center justify-center text-[11px] font-black shrink-0">
                                                                T{tbl.id}
                                                            </div>
                                                            <input
                                                                type="text"
                                                                value={tbl.name}
                                                                onChange={(e) => updateTable(originalIdx, { name: e.target.value })}
                                                                placeholder={`Table ${tbl.id}`}
                                                                className="flex-1 min-w-[70px] px-2 py-1 text-xs font-semibold rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-white focus:outline-none focus:border-indigo-500"
                                                            />

                                                            {floorsSetup.length > 1 && (
                                                                <select
                                                                    value={tbl.section || floorsSetup[0]?.id || "ground"}
                                                                    onChange={(e) => moveTableToFloor(originalIdx, e.target.value)}
                                                                    className="text-[10.5px] font-bold bg-white dark:bg-slate-700 text-slate-700 dark:text-slate-200 px-1.5 py-1 rounded-md border border-slate-200 dark:border-white/10 hover:border-indigo-400 focus:outline-none cursor-pointer max-w-[120px] truncate"
                                                                    title="Floor"
                                                                >
                                                                    {floorsSetup.map(fl => (
                                                                        <option key={fl.id} value={fl.id}>
                                                                            {fl.name}
                                                                        </option>
                                                                    ))}
                                                                </select>
                                                            )}
                                                        </div>

                                                        <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0 pt-1 sm:pt-0 border-t sm:border-t-0 border-slate-100 dark:border-white/5">
                                                            <select
                                                                value={tbl.shape === "banquet" ? "square" : (tbl.shape || "square")}
                                                                onChange={(e) => updateTable(originalIdx, { shape: e.target.value as TableConfig["shape"] })}
                                                                title="Table / Booth Style"
                                                                className="text-[10.5px] font-semibold bg-white dark:bg-slate-700 text-slate-700 dark:text-slate-200 px-1.5 py-1 rounded-md border border-slate-200 dark:border-white/10 focus:outline-none focus:border-indigo-500 cursor-pointer"
                                                            >
                                                                <option value="square">Standard</option>
                                                                <option value="round">Round</option>
                                                                <option value="booth">Booth</option>
                                                            </select>

                                                            <div className="flex items-center gap-1">
                                                                <label className="text-[10px] text-slate-400 uppercase font-bold shrink-0">Pax:</label>
                                                                <input
                                                                    type="number"
                                                                    min={1}
                                                                    max={50}
                                                                    value={tbl.capacity || ""}
                                                                    onChange={(e) => {
                                                                        const raw = e.target.value;
                                                                        if (raw === "") {
                                                                            updateTable(originalIdx, { capacity: 0 });
                                                                            return;
                                                                        }
                                                                        const parsed = parseInt(raw, 10);
                                                                        if (!isNaN(parsed)) {
                                                                            updateTable(originalIdx, { capacity: Math.min(50, Math.max(0, parsed)) });
                                                                        }
                                                                    }}
                                                                    onBlur={() => {
                                                                        if (!tbl.capacity || tbl.capacity < 1) {
                                                                            updateTable(originalIdx, { capacity: 1 });
                                                                        }
                                                                    }}
                                                                    placeholder="4"
                                                                    className="w-14 px-2 py-1 text-center text-xs font-bold rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-white focus:outline-none focus:border-indigo-500 tabular-nums"
                                                                />
                                                            </div>

                                                            <button
                                                                type="button"
                                                                onClick={() => removeTable(originalIdx)}
                                                                className="p-1 rounded text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                                                                title="Delete Table"
                                                            >
                                                                <Trash2 className="w-3.5 h-3.5" />
                                                            </button>
                                                        </div>
                                                    </div>
                                                ))}
                                        </div>

                                        <button
                                            type="button"
                                            onClick={addTable}
                                            disabled={tables.length >= 50}
                                            className="w-full py-2 px-3 text-xs font-bold text-indigo-700 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 rounded-xl border border-indigo-200/80 dark:border-indigo-900/40 flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                                        >
                                            <PlusCircle className="w-3.5 h-3.5" />
                                            {tables.length >= 50
                                                ? "Maximum 50 Tables Reached"
                                                : `+ Add Table to ${floorsSetup.find(f => f.id === (activeSetupFloorId === "all" ? floorsSetup[0]?.id : activeSetupFloorId))?.name || "Floor"} (${tables.length}/50)`}
                                        </button>
                                    </div>
                                )}
                            </div>
                        </div>
                    ) : isHospital ? (
                        <div className="space-y-4 pt-1 border-t border-slate-100 dark:border-white/10">
                            <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-white pt-2">
                                <Stethoscope className="w-4 h-4 text-emerald-600" />
                                Doctor & OPD Details
                            </div>

                            {/* Photo Upload */}
                            <div className="flex items-center gap-4 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-white/10">
                                <div className="w-14 h-14 rounded-full overflow-hidden bg-indigo-100 dark:bg-indigo-900/50 border border-slate-200 dark:border-white/10 flex items-center justify-center shrink-0">
                                    {doctorPhotoUrl ? (
                                        <img src={doctorPhotoUrl} alt={doctorName || queue.name} className="w-full h-full object-cover" />
                                    ) : (
                                        <span className="text-sm font-bold text-indigo-700 dark:text-indigo-300">
                                            {(doctorName || queue.name).slice(0, 2).toUpperCase()}
                                        </span>
                                    )}
                                </div>
                                <div className="flex-1 min-w-0">
                                    <div className="text-xs font-semibold text-slate-800 dark:text-white">Doctor Photo</div>
                                    <p className="text-[11px] text-slate-500">Shown on Hospital TV displays & booking portal (JPEG/PNG/WEBP, max 2 MB).</p>
                                    <label className="mt-1.5 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 cursor-pointer">
                                        <Upload className="w-3.5 h-3.5" />
                                        {uploadingPhoto ? "Uploading..." : "Upload Photo"}
                                        <input
                                            type="file"
                                            accept="image/jpeg,image/png,image/webp"
                                            className="hidden"
                                            disabled={uploadingPhoto || isLoading}
                                            onChange={async (e) => {
                                                const file = e.target.files?.[0];
                                                if (!file || !queue) return;
                                                setUploadingPhoto(true);
                                                try {
                                                    const res = await api.uploadDoctorPhoto(queue.id, file);
                                                    setDoctorPhotoUrl(res.doctor_photo_url);
                                                    toast.success("Doctor photo uploaded");
                                                    onUpdated();
                                                } catch (err) {
                                                    toast.error(err instanceof ApiError ? err.detail : "Photo upload failed");
                                                } finally {
                                                    setUploadingPhoto(false);
                                                    e.target.value = "";
                                                }
                                            }}
                                        />
                                    </label>
                                </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Department</label>
                                    <select
                                        value={departmentId}
                                        onChange={(e) => setDepartmentId(e.target.value)}
                                        className="w-full rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-white"
                                    >
                                        <option value="">Unassigned</option>
                                        {hospitalDepartments.map((d) => (
                                            <option key={d.id} value={d.id}>{d.name}</option>
                                        ))}
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Floor</label>
                                    <select
                                        value={floorId}
                                        onChange={(e) => setFloorId(e.target.value)}
                                        className="w-full rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-white"
                                    >
                                        <option value="">Unassigned</option>
                                        {hospitalFloors.map((fl) => (
                                            <option key={fl.id} value={fl.id}>{fl.name}</option>
                                        ))}
                                    </select>
                                </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Doctor Name</label>
                                    <input
                                        type="text"
                                        value={doctorName}
                                        onChange={(e) => setDoctorName(e.target.value)}
                                        placeholder="Dr. Name"
                                        className="w-full rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-white"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Room No</label>
                                    <input
                                        type="text"
                                        value={roomNumber}
                                        onChange={(e) => setRoomNumber(e.target.value)}
                                        placeholder="e.g. 3103"
                                        className="w-full rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-white"
                                    />
                                </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Doctor Status</label>
                                    <select
                                        value={doctorStatus}
                                        onChange={(e) => setDoctorStatus(e.target.value as DoctorStatus)}
                                        className="w-full rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-white"
                                    >
                                        <option value="available">Available</option>
                                        <option value="in_consultation">In Consultation</option>
                                        <option value="on_break">On Break</option>
                                        <option value="emergency_away">On Rounds</option>
                                        <option value="ended">Off Duty</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">OPD Cap / Session</label>
                                    <input
                                        type="number"
                                        min={1}
                                        max={5000}
                                        value={sessionTokenCap}
                                        onChange={(e) => setSessionTokenCap(e.target.value)}
                                        placeholder="Unlimited"
                                        className="w-full rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-white"
                                    />
                                </div>
                            </div>

                            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-white/10 space-y-2.5">
                                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">Doctor Email & Manual Notification</label>
                                <div className="flex flex-col sm:flex-row gap-2">
                                    <input
                                        type="email"
                                        value={doctorEmail}
                                        onChange={(e) => setDoctorEmail(e.target.value)}
                                        placeholder="doctor@hospital.com"
                                        className="flex-1 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
                                    />
                                    <button
                                        type="button"
                                        disabled={sendingEmail || !doctorEmail.trim()}
                                        onClick={async () => {
                                            if (!queue || !doctorEmail.trim()) return;
                                            setSendingEmail(true);
                                            setEmailNotice(null);
                                            try {
                                                const res = await api.notifyDoctor(queue.id, doctorEmail.trim());
                                                setEmailNotice({ sent: res.sent, detail: res.detail });
                                                if (res.sent) toast.success(`Email sent to ${res.email}`);
                                                else toast.warning(res.detail);
                                                onUpdated();
                                            } catch (err) {
                                                const msg = err instanceof ApiError ? err.detail : "Failed to send notification email.";
                                                setEmailNotice({ sent: false, detail: msg });
                                                toast.error(msg);
                                            } finally {
                                                setSendingEmail(false);
                                            }
                                        }}
                                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer shrink-0"
                                    >
                                        <Mail className="w-3.5 h-3.5" />
                                        {sendingEmail ? "Sending..." : "Send Notification Email"}
                                    </button>
                                </div>
                                {emailNotice && (
                                    <p className={`text-[11px] font-medium ${emailNotice.sent ? "text-emerald-700 dark:text-emerald-300" : "text-amber-700 dark:text-amber-300"}`}>
                                        {emailNotice.detail}
                                    </p>
                                )}
                                {queue.last_notified_at && (
                                    <p className="text-[11px] text-slate-500">
                                        Last notified: {new Date(queue.last_notified_at).toLocaleString()}
                                    </p>
                                )}
                            </div>
                        </div>
                    ) : isGeneral ? (
                        <div className="p-3.5 rounded-xl bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200/80 dark:border-sky-800/40 text-xs text-sky-900 dark:text-sky-200">
                            <span className="font-bold">Normal Queue Mode</span> — General branches run single-line Normal Queues.
                        </div>
                    ) : isCounterSystem ? (
                        <div className="space-y-3 pt-1">
                            <div>
                                <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Number of Counters / Lanes</label>
                                <input
                                    type="number"
                                    min={1}
                                    max={50}
                                    value={serviceLines}
                                    onChange={(e) => {
                                        const count = Math.max(1, Math.min(50, parseInt(e.target.value, 10) || 1));
                                        setServiceLines(count);
                                        setLaneConfig((prev) =>
                                            Array.from({ length: count }, (_, idx) => {
                                                const ln = idx + 1;
                                                const found = prev.find((p) => p.line_number === ln);
                                                return found || { line_number: ln, label: `Counter ${ln}`, is_paused: false };
                                            })
                                        );
                                    }}
                                    className="w-full rounded-xl border border-slate-300 dark:border-white/10 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm font-semibold text-slate-900 dark:text-white focus:border-cyan-500 focus:outline-none"
                                    disabled={isLoading}
                                />
                            </div>
                            <div className="space-y-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-slate-800/40 p-3">
                                <div className="flex items-center justify-between">
                                    <span className="text-xs font-bold text-slate-800 dark:text-slate-200">Counter Labels</span>
                                    <span className="text-[11px] text-slate-500">Preserves pause state per counter</span>
                                </div>
                                <div className="max-h-52 overflow-y-auto space-y-1.5 pr-1">
                                    {Array.from({ length: Math.max(1, serviceLines) }, (_, idx) => {
                                        const ln = idx + 1;
                                        const item = laneConfig.find((l) => l.line_number === ln) || { line_number: ln, label: `Counter ${ln}`, is_paused: false };
                                        return (
                                            <div key={ln} className="flex items-center gap-2">
                                                <span className="w-16 text-[11px] font-bold text-slate-500 dark:text-slate-400 shrink-0">Lane {ln}</span>
                                                <input
                                                    type="text"
                                                    value={item.label}
                                                    maxLength={60}
                                                    onChange={(e) => {
                                                        const val = e.target.value;
                                                        setLaneConfig((prev) => {
                                                            const copy = [...prev];
                                                            const pos = copy.findIndex((p) => p.line_number === ln);
                                                            if (pos >= 0) copy[pos] = { ...copy[pos], label: val };
                                                            else copy.push({ line_number: ln, label: val, is_paused: false });
                                                            return copy;
                                                        });
                                                    }}
                                                    placeholder={`Counter ${ln}`}
                                                    className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-900 dark:text-white focus:border-cyan-500 focus:outline-none"
                                                    disabled={isLoading}
                                                />
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        </div>
                    ) : (
                        <div>
                            <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-2">Queue Mode</label>
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                {/* Normal */}
                                <button
                                    type="button"
                                    onClick={() => setQueueType("normal")}
                                    className={`flex flex-col items-start gap-1 p-2.5 rounded-xl border-2 text-left transition-all ${queueType === "normal"
                                        ? "border-blue-500 dark:border-blue-500 bg-blue-50 dark:bg-blue-950/60"
                                        : "border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 bg-white dark:bg-slate-800"
                                        }`}
                                >
                                    <div>
                                        <div className={`text-xs font-bold ${queueType === "normal" ? "text-blue-700 dark:text-blue-300" : "text-slate-700 dark:text-slate-300"}`}>
                                            Single Counter
                                        </div>
                                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">1 serving station</div>
                                    </div>
                                </button>

                                {/* Service Lines */}
                                <button
                                    type="button"
                                    onClick={() => setQueueType("service_lines")}
                                    className={`flex flex-col items-start gap-1 p-2.5 rounded-xl border-2 text-left transition-all ${queueType === "service_lines"
                                        ? "border-indigo-500 dark:border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60"
                                        : "border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 bg-white dark:bg-slate-800"
                                        }`}
                                >
                                    <div>
                                        <div className={`text-xs font-bold ${queueType === "service_lines" ? "text-indigo-700 dark:text-indigo-300" : "text-slate-700 dark:text-slate-300"}`}>
                                            Service Lanes
                                        </div>
                                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">Multiple lanes</div>
                                    </div>
                                </button>

                                {/* Zone / Capacity */}
                                <button
                                    type="button"
                                    onClick={() => setQueueType("zone")}
                                    className={`flex flex-col items-start gap-1 p-2.5 rounded-xl border-2 text-left transition-all ${queueType === "zone"
                                        ? "border-indigo-600 dark:border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60"
                                        : "border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 bg-white dark:bg-slate-800"
                                        }`}
                                >
                                    <div>
                                        <div className={`text-xs font-bold flex items-center gap-1.5 ${queueType === "zone" ? "text-indigo-700 dark:text-indigo-300" : "text-slate-700 dark:text-slate-300"}`}>
                                            <Users className="w-3.5 h-3.5" />
                                            <span>Zone / Capacity</span>
                                        </div>
                                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">Capacity pool</div>
                                    </div>
                                </button>
                            </div>

                            {queueType === "service_lines" && (
                                <div className="mt-3 p-3.5 bg-indigo-50/70 dark:bg-indigo-950/60 rounded-xl border border-indigo-100 dark:border-indigo-900/40 animate-in fade-in slide-in-from-top-2">
                                    <label className="block text-xs font-semibold text-indigo-900 dark:text-indigo-300 mb-1.5">Number of Service Lanes</label>
                                    <input
                                        type="number"
                                        min="2"
                                        max="20"
                                        value={serviceLines}
                                        onChange={(e) => setServiceLines(parseInt(e.target.value) || 2)}
                                        className="w-full rounded-xl border border-indigo-200 dark:border-indigo-900/60 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm text-indigo-900 dark:text-indigo-200 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-none"
                                        disabled={isLoading}
                                    />
                                </div>
                            )}

                            {queueType === "zone" && (
                                <div className="mt-3 p-3.5 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200/80 dark:border-slate-800 animate-in fade-in slide-in-from-top-2 space-y-3">
                                    <div className="grid grid-cols-2 gap-3">
                                        <div>
                                            <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-widest mb-1">Max Capacity</label>
                                            <input
                                                type="number"
                                                min="1"
                                                max="500"
                                                value={maxCapacity}
                                                onChange={(e) => setMaxCapacity(Math.max(1, parseInt(e.target.value) || 1))}
                                                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-bold text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none"
                                                disabled={isLoading}
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-widest mb-1">Duration (Mins)</label>
                                            <input
                                                type="number"
                                                min="5"
                                                max="360"
                                                value={zoneDurationMins}
                                                onChange={(e) => setZoneDurationMins(Math.max(5, parseInt(e.target.value) || 30))}
                                                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-bold text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none"
                                                disabled={isLoading}
                                            />
                                        </div>
                                    </div>
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-tight">
                                        Controls maximum concurrent occupancy for the zone.
                                    </p>
                                </div>
                            )}
                        </div>
                    )}

                    {/* Appointment Booking Checkbox */}
                    {hasAppointmentFeature && (
                        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-800">
                            <label className="flex items-start gap-3 cursor-pointer select-none">
                                <input
                                    type="checkbox"
                                    checked={appointmentEnabled}
                                    onChange={(e) => setAppointmentEnabled(e.target.checked)}
                                    disabled={isLoading}
                                    className="mt-0.5 w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300 dark:border-slate-600 cursor-pointer"
                                />
                                <div>
                                    <span className="text-xs font-bold text-slate-800 dark:text-white block">
                                        Add this into appointment booking
                                    </span>
                                    <span className="text-[11px] text-slate-500 dark:text-slate-400 block mt-0.5 leading-snug">
                                        When checked, this queue will be available for customers to choose and book online on the public booking portal.
                                    </span>
                                </div>
                            </label>
                        </div>
                    )}

                    {error && (
                        <div className="bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-sm font-medium p-3 rounded-xl border border-rose-200 dark:border-rose-900/40 flex items-center gap-2">
                            <AlertCircle className="w-4 h-4 shrink-0" />
                            <span>{error}</span>
                        </div>
                    )}

                        </div>

                        {/* Sticky Drawer Footer */}
                        <div className="px-6 py-4 border-t border-slate-100 dark:border-white/5 bg-slate-50/90 dark:bg-slate-900/90 backdrop-blur-sm flex items-center justify-end gap-3 shrink-0">
                            <button
                                type="button"
                                onClick={onClose}
                                disabled={isLoading}
                                className="px-4 py-2.5 text-xs sm:text-sm font-bold text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-200 dark:border-white/10 rounded-xl transition-colors"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                disabled={isLoading || !name.trim()}
                                className="px-5 py-2.5 text-xs sm:text-sm font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl shadow-xs transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                                {isLoading ? "Saving..." : "Save Changes"}
                            </button>
                        </div>
                    </form>
                </div>
            </div>
        </div>
        </ModalPortal>
    );
}

