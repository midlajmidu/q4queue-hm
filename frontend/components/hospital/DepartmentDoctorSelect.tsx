"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Building2, ChevronDown, Stethoscope, X } from "lucide-react";

export interface DoctorQueueOption {
    id: string;
    name: string;
    doctor_name?: string | null;
    room_number?: string | null;
    department_id?: string | null;
    department_name?: string | null;
    floor_name?: string | null;
    cap_reached?: boolean;
    is_paused?: boolean;
    subtitle?: string | null;
}

export interface DepartmentMeta {
    id: string;
    name: string;
}

const GENERAL_DEPT_KEY = "__general__";

interface BaseProps {
    queues: DoctorQueueOption[];
    departments?: DepartmentMeta[];
    isHospital: boolean;
    disabled?: boolean;
    required?: boolean;
    layout?: "stacked" | "inline";
    size?: "sm" | "md" | "lg";
    departmentLabel?: string;
    doctorLabel?: string;
    nonHospitalLabel?: string;
    className?: string;
}

interface SingleProps extends BaseProps {
    mode: "single";
    value: string;
    onChange: (queueId: string) => void;
    allowEmpty?: boolean;
    emptyDoctorLabel?: string;
}

interface FilterProps extends BaseProps {
    mode: "filter";
    value: string;
    departmentValue?: string;
    onChange: (queueId: string) => void;
    onDepartmentChange?: (deptId: string) => void;
    allDepartmentsLabel?: string;
    allDoctorsLabel?: string;
    /** Hide "All Departments" / "All Doctors" options and lock to the single item when only 1 exists (e.g., Doctor role). */
    hideAllWhenSingle?: boolean;
}

interface MultiProps extends BaseProps {
    mode: "multi";
    values: string[];
    onChangeValues: (queueIds: string[]) => void;
}

export type DepartmentDoctorSelectProps = SingleProps | FilterProps | MultiProps;

function getDeptKey(q: DoctorQueueOption): string {
    return q.department_id || GENERAL_DEPT_KEY;
}

function formatDoctorOption(q: DoctorQueueOption, showMeta = true): string {
    const primary = (q.doctor_name || q.name || "Doctor").trim();
    const bits: string[] = [];
    if (showMeta && q.room_number) bits.push(`Room ${q.room_number}`);
    if (showMeta && q.subtitle) bits.push(q.subtitle);
    if (q.cap_reached) bits.push("OPD Full");
    else if (q.is_paused) bits.push("Paused");
    return bits.length > 0 ? `${primary} · ${bits.join(" · ")}` : primary;
}

export function DepartmentDoctorSelect(props: DepartmentDoctorSelectProps) {
    const {
        queues,
        departments,
        isHospital,
        disabled = false,
        required = false,
        layout = "stacked",
        size = "md",
        departmentLabel = "Department",
        doctorLabel = "Doctor",
        nonHospitalLabel = "Service / Queue",
        className = "",
    } = props;

    // Build ordered department list from explicit departments + any queues carrying department_id / unassigned
    const deptOptions = useMemo(() => {
        const map = new Map<string, string>();
        for (const d of departments || []) {
            if (d?.id) map.set(d.id, d.name);
        }
        for (const q of queues) {
            const key = getDeptKey(q);
            if (!map.has(key)) {
                map.set(key, key === GENERAL_DEPT_KEY ? "General" : q.department_name || "General");
            }
        }
        // Only show departments that actually have queues (or configured depts when empty)
        const keysWithQueues = new Set(queues.map(getDeptKey));
        const list = Array.from(map.entries())
            .filter(([id]) => keysWithQueues.has(id) || queues.length === 0)
            .map(([id, name]) => ({ id, name }));

        return list.sort((a, b) => {
            if (a.id === GENERAL_DEPT_KEY) return 1;
            if (b.id === GENERAL_DEPT_KEY) return -1;
            return a.name.localeCompare(b.name);
        });
    }, [queues, departments]);

    const [localDeptId, setLocalDeptId] = useState<string>("");
    const [pendingMultiDoctorId, setPendingMultiDoctorId] = useState<string>("");

    const selectedQueueId = props.mode === "multi" ? "" : props.value;

    // Auto-hydrate department when a queueId is pre-selected (e.g. ?queueId=...)
    useEffect(() => {
        if (!isHospital || props.mode === "multi") return;
        if (props.mode === "filter" && props.departmentValue !== undefined) {
            setLocalDeptId(props.departmentValue);
            return;
        }
        if (selectedQueueId) {
            const match = queues.find((q) => q.id === selectedQueueId);
            if (match) {
                const dk = getDeptKey(match);
                setLocalDeptId((prev) => (prev === dk ? prev : dk));
            }
        }
    }, [isHospital, props.mode, selectedQueueId, queues, props.mode === "filter" ? props.departmentValue : undefined]);

    // If only single mode and no department selected yet but departments exist, stay blank so user picks Dept -> Doctor
    const activeDeptId = props.mode === "filter" && props.departmentValue !== undefined ? props.departmentValue : localDeptId;

    const filteredDoctors = useMemo(() => {
        if (!isHospital) return queues;
        if (!activeDeptId) {
            return props.mode === "filter" ? queues : [];
        }
        return queues.filter((q) => getDeptKey(q) === activeDeptId);
    }, [isHospital, queues, activeDeptId, props.mode]);

    const lockSingleDept = props.mode === "filter" && Boolean(props.hideAllWhenSingle) && deptOptions.length === 1;
    const lockSingleDoctor = props.mode === "filter" && Boolean(props.hideAllWhenSingle) && filteredDoctors.length === 1;

    useEffect(() => {
        if (!isHospital || props.mode !== "filter" || !props.hideAllWhenSingle) return;
        if (deptOptions.length === 1 && activeDeptId !== deptOptions[0].id) {
            setLocalDeptId(deptOptions[0].id);
            props.onDepartmentChange?.(deptOptions[0].id);
        }
        if (filteredDoctors.length === 1 && props.value !== filteredDoctors[0].id) {
            props.onChange(filteredDoctors[0].id);
        }
    }, [isHospital, props.mode, props.mode === "filter" ? props.hideAllWhenSingle : false, deptOptions, filteredDoctors, activeDeptId, props.mode === "filter" ? props.value : ""]);

    const heightCls = size === "lg" ? "py-3.5 text-sm rounded-2xl" : size === "sm" ? "py-2 text-xs rounded-xl" : "py-2.5 text-sm rounded-xl";
    const selectCls =
        `w-full pl-9 pr-9 ${heightCls} bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-white/10 ` +
        `font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 ` +
        `disabled:opacity-55 disabled:cursor-not-allowed appearance-none cursor-pointer transition-all`;
    const labelCls =
        size === "sm"
            ? "block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1"
            : "block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5";

    // Non-hospital fallback: single queue selector
    if (!isHospital) {
        if (props.mode === "multi") {
            return null;
        }
        return (
            <div className={className}>
                {nonHospitalLabel && (
                    <label className={labelCls}>
                        {nonHospitalLabel}
                        {required && <span className="text-rose-500 ml-0.5">*</span>}
                    </label>
                )}
                <div className="relative">
                    <div className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none">
                        <Building2 className="w-4 h-4" />
                    </div>
                    <select
                        value={props.value}
                        required={required}
                        disabled={disabled}
                        onChange={(e) => props.onChange(e.target.value)}
                        className={selectCls}
                    >
                        {props.mode === "filter" ? (
                            <option value="">{props.allDoctorsLabel || "All Services & Queues"}</option>
                        ) : props.allowEmpty ? (
                            <option value="">{props.emptyDoctorLabel || "Select a service…"}</option>
                        ) : null}
                        {queues.map((q) => (
                            <option key={q.id} value={q.id}>
                                {q.subtitle ? `${q.name} (${q.subtitle})` : q.name}
                            </option>
                        ))}
                    </select>
                    <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
            </div>
        );
    }

    const handleDeptChange = (newDeptId: string) => {
        setLocalDeptId(newDeptId);
        setPendingMultiDoctorId("");
        if (props.mode === "filter") {
            props.onDepartmentChange?.(newDeptId);
            if (props.value) {
                const match = queues.find((q) => q.id === props.value);
                if (!match || (newDeptId && getDeptKey(match) !== newDeptId)) {
                    props.onChange("");
                }
            }
        } else if (props.mode === "single") {
            const match = queues.find((q) => q.id === props.value);
            if (!match || getDeptKey(match) !== newDeptId) {
                props.onChange("");
            }
        }
    };

    const gridCls = layout === "inline" ? "grid grid-cols-1 sm:grid-cols-2 gap-2.5" : "space-y-3";

    if (props.mode === "multi") {
        const assignedSet = new Set(props.values);
        const assignedQueues = queues.filter((q) => assignedSet.has(q.id));
        const availableToAdd = filteredDoctors.filter((q) => !assignedSet.has(q.id));

        const handleAddDoctor = (doctorQueueId: string) => {
            if (!doctorQueueId || assignedSet.has(doctorQueueId)) return;
            props.onChangeValues([...props.values, doctorQueueId]);
            setPendingMultiDoctorId("");
        };

        const handleRemoveDoctor = (doctorQueueId: string) => {
            props.onChangeValues(props.values.filter((id) => id !== doctorQueueId));
        };

        return (
            <div className={`space-y-3 ${className}`}>
                <div className={gridCls}>
                    <div>
                        <label className={labelCls}>1. {departmentLabel}</label>
                        <div className="relative">
                            <div className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none">
                                <Building2 className="w-4 h-4" />
                            </div>
                            <select
                                value={activeDeptId}
                                disabled={disabled || deptOptions.length === 0}
                                onChange={(e) => handleDeptChange(e.target.value)}
                                className={selectCls}
                            >
                                <option value="">Select department…</option>
                                {deptOptions.map((d) => (
                                    <option key={d.id} value={d.id}>
                                        {d.name}
                                    </option>
                                ))}
                            </select>
                            <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        </div>
                    </div>

                    <div>
                        <label className={labelCls}>2. {doctorLabel}</label>
                        <div className="relative">
                            <div className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none">
                                <Stethoscope className="w-4 h-4" />
                            </div>
                            <select
                                value={pendingMultiDoctorId}
                                disabled={disabled || !activeDeptId || availableToAdd.length === 0}
                                onChange={(e) => {
                                    const qid = e.target.value;
                                    setPendingMultiDoctorId(qid);
                                    if (qid) handleAddDoctor(qid);
                                }}
                                className={selectCls}
                            >
                                <option value="">
                                    {!activeDeptId
                                        ? "Select department first…"
                                        : availableToAdd.length === 0
                                        ? "No unassigned doctors left"
                                        : "Select doctor to assign…"}
                                </option>
                                {availableToAdd.map((q) => (
                                    <option key={q.id} value={q.id}>
                                        {formatDoctorOption(q)}
                                    </option>
                                ))}
                            </select>
                            <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        </div>
                    </div>
                </div>

                {assignedQueues.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                        {assignedQueues.map((q) => (
                            <span
                                key={q.id}
                                className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-full text-xs font-semibold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/60"
                            >
                                <span>
                                    {(q.doctor_name || q.name).trim()}
                                    {q.department_name ? ` · ${q.department_name}` : ""}
                                    {q.room_number ? ` (Rm ${q.room_number})` : ""}
                                </span>
                                <button
                                    type="button"
                                    disabled={disabled}
                                    onClick={() => handleRemoveDoctor(q.id)}
                                    className="w-4 h-4 rounded-full inline-flex items-center justify-center hover:bg-indigo-200/70 dark:hover:bg-indigo-800/70 transition-colors cursor-pointer"
                                    aria-label={`Remove ${q.doctor_name || q.name}`}
                                >
                                    <X className="w-3 h-3" />
                                </button>
                            </span>
                        ))}
                    </div>
                ) : (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Select a department, then choose a doctor above to assign.
                    </p>
                )}
            </div>
        );
    }

    return (
        <div className={`${gridCls} ${className}`}>
            <div>
                {departmentLabel && (
                    <label className={labelCls}>
                        {departmentLabel}
                        {required && <span className="text-rose-500 ml-0.5">*</span>}
                    </label>
                )}
                <div className="relative">
                    <div className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none">
                        <Building2 className="w-4 h-4" />
                    </div>
                    <select
                        value={lockSingleDept ? deptOptions[0].id : activeDeptId}
                        required={required && props.mode === "single"}
                        disabled={disabled || deptOptions.length === 0 || lockSingleDept}
                        onChange={(e) => handleDeptChange(e.target.value)}
                        className={`${selectCls} ${lockSingleDept ? "!pr-3 !cursor-default !opacity-95" : ""}`}
                    >
                        {props.mode === "filter" ? (
                            !lockSingleDept && <option value="">{props.allDepartmentsLabel || "All Departments"}</option>
                        ) : (
                            <option value="">Select department…</option>
                        )}
                        {deptOptions.map((d) => (
                            <option key={d.id} value={d.id}>
                                {d.name}
                            </option>
                        ))}
                    </select>
                    {!lockSingleDept && (
                        <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    )}
                </div>
            </div>

            <div>
                {doctorLabel && (
                    <label className={labelCls}>
                        {doctorLabel}
                        {required && <span className="text-rose-500 ml-0.5">*</span>}
                    </label>
                )}
                <div className="relative">
                    <div className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none">
                        <Stethoscope className="w-4 h-4" />
                    </div>
                    <select
                        value={lockSingleDoctor ? filteredDoctors[0].id : props.value}
                        required={required && props.mode === "single"}
                        disabled={
                            disabled ||
                            lockSingleDoctor ||
                            (props.mode === "single" && (!activeDeptId || filteredDoctors.length === 0)) ||
                            (props.mode === "filter" && filteredDoctors.length === 0)
                        }
                        onChange={(e) => props.onChange(e.target.value)}
                        className={`${selectCls} ${lockSingleDoctor ? "!pr-3 !cursor-default !opacity-95" : ""}`}
                    >
                        {props.mode === "filter" ? (
                            !lockSingleDoctor && <option value="">{props.allDoctorsLabel || "All Doctors"}</option>
                        ) : (
                            <option value="">
                                {!activeDeptId
                                    ? "Select department first…"
                                    : filteredDoctors.length === 0
                                    ? "No doctors in this department"
                                    : props.emptyDoctorLabel || "Select doctor…"}
                            </option>
                        )}
                        {filteredDoctors.map((q) => (
                            <option key={q.id} value={q.id}>
                                {formatDoctorOption(q)}
                            </option>
                        ))}
                    </select>
                    {!lockSingleDoctor && (
                        <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    )}
                </div>
            </div>
        </div>
    );
}
