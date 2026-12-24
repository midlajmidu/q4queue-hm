"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarDays, CheckCircle2, Copy, ExternalLink, RotateCcw, Save, SlidersHorizontal, Layers } from "lucide-react";
import { toast } from "sonner";
import { api, ApiError } from "@/lib/api";
import { useBranch } from "@/context/BranchContext";
import { DepartmentDoctorSelect } from "@/components/hospital/DepartmentDoctorSelect";
import type {
    AppointmentSettingsValues,
    QueueAppointmentSettingsItem,
} from "@/types/api";

interface AppointmentsSettingsTabProps {
    orgSlug: string;
    canEdit: boolean;
}

const DEFAULT_VALUES: AppointmentSettingsValues = {
    appointment_enabled: true,
    slot_duration: 15,
    slot_capacity: 1,
    advance_booking_days: 14,
    min_lead_time_mins: 60,
    approval_mode: "instant",
};

const SLOT_DURATION_OPTIONS = [
    { value: 10, label: "10 minutes" },
    { value: 15, label: "15 minutes (Standard)" },
    { value: 20, label: "20 minutes" },
    { value: 30, label: "30 minutes" },
    { value: 45, label: "45 minutes" },
    { value: 60, label: "60 minutes (1 hour)" },
];

export function AppointmentsSettingsTab({ orgSlug, canEdit }: AppointmentsSettingsTabProps) {
    const { isHospital, departments } = useBranch();

    const [mode, setMode] = useState<"default" | "customize">("default");
    const [loading, setLoading] = useState(true);
    const [queues, setQueues] = useState<QueueAppointmentSettingsItem[]>([]);
    const [defaults, setDefaults] = useState<AppointmentSettingsValues>(DEFAULT_VALUES);
    const [overwriteCustom, setOverwriteCustom] = useState(false);
    const [savingDefaults, setSavingDefaults] = useState(false);

    // Customize mode state
    const [selectedQueueId, setSelectedQueueId] = useState<string>("");
    const [customForm, setCustomForm] = useState<AppointmentSettingsValues>(DEFAULT_VALUES);
    const [savingCustom, setSavingCustom] = useState(false);
    const [resettingCustom, setResettingCustom] = useState(false);
    const [copiedUrl, setCopiedUrl] = useState<string | null>(null);

    const origin = typeof window !== "undefined" ? window.location.origin : "";
    const branchBookingUrl = `${origin}/${orgSlug}/book`;

    const loadAll = useCallback(async () => {
        try {
            const res = await api.getBranchAppointmentSettings();
            setDefaults(res.defaults);
            setQueues(res.queues);
            if (selectedQueueId) {
                const match = res.queues.find((q) => q.queue_id === selectedQueueId);
                if (match) {
                    setCustomForm({
                        appointment_enabled: match.appointment_enabled,
                        slot_duration: match.slot_duration,
                        slot_capacity: match.slot_capacity,
                        advance_booking_days: match.advance_booking_days,
                        min_lead_time_mins: match.min_lead_time_mins,
                        approval_mode: match.approval_mode,
                    });
                }
            }
        } catch (err) {
            toast.error(err instanceof ApiError ? err.detail : "Failed to load appointment settings.");
        } finally {
            setLoading(false);
        }
    }, [selectedQueueId]);

    useEffect(() => {
        loadAll();
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    const deptMap = useMemo(() => {
        const m = new Map<string, string>();
        for (const d of departments || []) {
            m.set(d.id, d.name);
        }
        return m;
    }, [departments]);

    const selectorQueues = useMemo(
        () =>
            queues.map((q) => ({
                id: q.queue_id,
                name: q.queue_name,
                doctor_name: q.doctor_name,
                room_number: q.room_number,
                department_id: q.department_id,
                department_name: q.department_id ? deptMap.get(q.department_id) || "General" : "General",
                subtitle: q.is_custom ? "Customized" : "Default",
            })),
        [queues, deptMap]
    );

    const selectedQueue = useMemo(
        () => queues.find((q) => q.queue_id === selectedQueueId) || null,
        [queues, selectedQueueId]
    );

    useEffect(() => {
        if (!selectedQueue) return;
        setCustomForm({
            appointment_enabled: selectedQueue.appointment_enabled,
            slot_duration: selectedQueue.slot_duration,
            slot_capacity: selectedQueue.slot_capacity,
            advance_booking_days: selectedQueue.advance_booking_days,
            min_lead_time_mins: selectedQueue.min_lead_time_mins,
            approval_mode: selectedQueue.approval_mode,
        });
    }, [selectedQueue]);

    const handleCopy = (url: string, label: string) => {
        navigator.clipboard?.writeText(url);
        setCopiedUrl(url);
        toast.success(`${label} copied`);
        setTimeout(() => setCopiedUrl(null), 2000);
    };

    const handleSaveDefaults = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!canEdit) return;
        setSavingDefaults(true);
        try {
            const res = await api.updateDefaultAppointmentSettings({
                ...defaults,
                slot_capacity: Math.max(1, Number(defaults.slot_capacity) || 1),
                advance_booking_days: Math.max(1, Number(defaults.advance_booking_days) || 14),
                min_lead_time_mins: Math.max(0, Number(defaults.min_lead_time_mins) || 0),
                apply_to: overwriteCustom ? "all" : "non_custom",
            });
            setDefaults(res.defaults);
            setQueues(res.queues);
            setOverwriteCustom(false);
            toast.success(
                `Saved branch defaults and applied to ${res.updated_count} queue${res.updated_count === 1 ? "" : "s"}.`
            );
        } catch (err) {
            toast.error(err instanceof ApiError ? err.detail : "Failed to save default appointment settings.");
        } finally {
            setSavingDefaults(false);
        }
    };

    const handleSaveCustom = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!canEdit || !selectedQueueId) return;
        setSavingCustom(true);
        try {
            const updated = await api.updateQueueAppointmentSettings(selectedQueueId, {
                ...customForm,
                slot_capacity: Math.max(1, Number(customForm.slot_capacity) || 1),
                advance_booking_days: Math.max(1, Number(customForm.advance_booking_days) || 14),
                min_lead_time_mins: Math.max(0, Number(customForm.min_lead_time_mins) || 0),
            });
            setQueues((prev) => prev.map((q) => (q.queue_id === updated.queue_id ? updated : q)));
            toast.success(`Saved custom appointment settings for ${updated.doctor_name}.`);
        } catch (err) {
            toast.error(err instanceof ApiError ? err.detail : "Failed to save custom settings.");
        } finally {
            setSavingCustom(false);
        }
    };

    const handleResetQueue = async (queueId: string) => {
        if (!canEdit) return;
        setResettingCustom(true);
        try {
            const updated = await api.resetQueueAppointmentSettings(queueId);
            setQueues((prev) => prev.map((q) => (q.queue_id === updated.queue_id ? updated : q)));
            toast.success(`${updated.doctor_name} reset to branch default.`);
        } catch (err) {
            toast.error(err instanceof ApiError ? err.detail : "Failed to reset settings.");
        } finally {
            setResettingCustom(false);
        }
    };

    const renderFields = (
        values: AppointmentSettingsValues,
        onChange: (next: AppointmentSettingsValues) => void,
        disabled: boolean
    ) => (
        <div className="space-y-4">
            {/* Enable Toggle */}
            <div className="flex items-center justify-between gap-4 p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-white/10">
                <div>
                    <div className="text-sm font-bold text-slate-900 dark:text-white">
                        Enable Early Appointments
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Allow customers to reserve time slots in advance before arriving.
                    </p>
                </div>
                <button
                    type="button"
                    role="switch"
                    aria-checked={values.appointment_enabled}
                    disabled={disabled}
                    onClick={() => onChange({ ...values, appointment_enabled: !values.appointment_enabled })}
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-50 ${
                        values.appointment_enabled ? "bg-indigo-600" : "bg-slate-300 dark:bg-slate-700"
                    }`}
                >
                    <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform ${
                            values.appointment_enabled ? "translate-x-6" : "translate-x-1"
                        }`}
                    />
                </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                        Slot Duration (Minutes)
                    </label>
                    <p className="text-[11px] text-slate-500 mb-2">How long each appointment takes.</p>
                    <select
                        disabled={disabled}
                        value={values.slot_duration}
                        onChange={(e) => onChange({ ...values, slot_duration: Number(e.target.value) })}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900 text-sm font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 disabled:opacity-60"
                    >
                        {SLOT_DURATION_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                                {opt.label}
                            </option>
                        ))}
                        {!SLOT_DURATION_OPTIONS.some((o) => o.value === values.slot_duration) && (
                            <option value={values.slot_duration}>{values.slot_duration} minutes</option>
                        )}
                    </select>
                </div>

                <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                        Slot Capacity
                    </label>
                    <p className="text-[11px] text-slate-500 mb-2">Max concurrent bookings per slot.</p>
                    <input
                        type="number"
                        min={1}
                        max={500}
                        disabled={disabled}
                        value={values.slot_capacity}
                        onChange={(e) => onChange({ ...values, slot_capacity: parseInt(e.target.value, 10) || 1 })}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900 text-sm font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 disabled:opacity-60"
                    />
                </div>

                <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                        Advance Booking Window (Days)
                    </label>
                    <p className="text-[11px] text-slate-500 mb-2">How many days ahead bookings are open.</p>
                    <input
                        type="number"
                        min={1}
                        max={365}
                        disabled={disabled}
                        value={values.advance_booking_days}
                        onChange={(e) =>
                            onChange({ ...values, advance_booking_days: parseInt(e.target.value, 10) || 1 })
                        }
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900 text-sm font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 disabled:opacity-60"
                    />
                </div>

                <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                        Minimum Lead Time (Minutes)
                    </label>
                    <p className="text-[11px] text-slate-500 mb-2">Minimum notice before a slot starts.</p>
                    <input
                        type="number"
                        min={0}
                        max={10080}
                        disabled={disabled}
                        value={values.min_lead_time_mins}
                        onChange={(e) =>
                            onChange({ ...values, min_lead_time_mins: Math.max(0, parseInt(e.target.value, 10) || 0) })
                        }
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900 text-sm font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 disabled:opacity-60"
                    />
                </div>

                <div className="sm:col-span-2">
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                        Approval Mode
                    </label>
                    <p className="text-[11px] text-slate-500 mb-2">
                        Choose whether bookings confirm immediately or require staff approval.
                    </p>
                    <select
                        disabled={disabled}
                        value={values.approval_mode}
                        onChange={(e) =>
                            onChange({
                                ...values,
                                approval_mode: e.target.value as "instant" | "requires_approval",
                            })
                        }
                        className="w-full sm:max-w-sm px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900 text-sm font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 disabled:opacity-60"
                    >
                        <option value="instant">Instant Confirmation</option>
                        <option value="requires_approval">Manual Staff Approval Required</option>
                    </select>
                </div>
            </div>
        </div>
    );

    if (loading) {
        return (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-white/10 p-8 text-sm text-slate-500">
                Loading appointment settings…
            </div>
        );
    }

    const customCount = queues.filter((q) => q.is_custom).length;

    return (
        <div className="space-y-6">
            {/* Header + Booking Link Card */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-white/10 overflow-hidden shadow-xs">
                <div className="p-6 border-b border-slate-100 dark:border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                        <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                            <CalendarDays className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
                            Appointment Settings
                        </h2>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                            Set one branch-wide default for all {isHospital ? "doctors" : "queues"}, or customize rules individually.
                        </p>
                    </div>

                    {/* 2-Mode Switcher */}
                    <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-white/10 shrink-0">
                        <button
                            type="button"
                            onClick={() => setMode("default")}
                            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                                mode === "default"
                                    ? "bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs"
                                    : "text-slate-500 hover:text-slate-900 dark:hover:text-white"
                            }`}
                        >
                            <Layers className="w-3.5 h-3.5" />
                            Default for All
                        </button>
                        <button
                            type="button"
                            onClick={() => setMode("customize")}
                            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                                mode === "customize"
                                    ? "bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs"
                                    : "text-slate-500 hover:text-slate-900 dark:hover:text-white"
                            }`}
                        >
                            <SlidersHorizontal className="w-3.5 h-3.5" />
                            Customize Individually
                            {customCount > 0 && (
                                <span className="ml-0.5 px-1.5 py-0.2 rounded-full text-[10px] bg-indigo-100 text-indigo-700 dark:bg-indigo-900/60 dark:text-indigo-300">
                                    {customCount}
                                </span>
                            )}
                        </button>
                    </div>
                </div>

                {/* Unified Branch Booking Link */}
                <div className="px-6 py-4 bg-indigo-50/70 dark:bg-indigo-950/30 border-b border-indigo-100 dark:border-indigo-900/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0">
                        <div className="text-[11px] font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
                            Unified Branch Booking Link
                        </div>
                        <div className="text-xs font-mono text-indigo-900/80 dark:text-indigo-200 truncate mt-0.5">
                            {branchBookingUrl}
                        </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                        <button
                            type="button"
                            onClick={() => handleCopy(branchBookingUrl, "Booking link")}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-indigo-200 dark:border-indigo-800/60 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-indigo-50 cursor-pointer"
                        >
                            {copiedUrl === branchBookingUrl ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                            {copiedUrl === branchBookingUrl ? "Copied" : "Copy Link"}
                        </button>
                        <a
                            href={`/${orgSlug}/book`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-xs font-bold text-white"
                        >
                            <ExternalLink className="w-3.5 h-3.5" />
                            Preview Portal
                        </a>
                    </div>
                </div>

                {/* MODE 1: DEFAULT FOR ALL */}
                {mode === "default" && (
                    <form onSubmit={handleSaveDefaults} className="p-6 space-y-5">
                        {renderFields(defaults, setDefaults, !canEdit || savingDefaults)}

                        {canEdit && (
                            <div className="pt-4 border-t border-slate-100 dark:border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={overwriteCustom}
                                        onChange={(e) => setOverwriteCustom(e.target.checked)}
                                        className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                                    />
                                    <span>
                                        Also overwrite {customCount > 0 ? `${customCount} customized` : "any customized"}{" "}
                                        {isHospital ? "doctor(s)" : "queue(s)"}
                                    </span>
                                </label>
                                <button
                                    type="submit"
                                    disabled={savingDefaults}
                                    className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-xs disabled:opacity-50 cursor-pointer"
                                >
                                    <Save className="w-4 h-4" />
                                    {savingDefaults ? "Applying…" : "Save Default & Apply to All"}
                                </button>
                            </div>
                        )}
                    </form>
                )}

                {/* MODE 2: CUSTOMIZE PER DEPARTMENT -> DOCTOR */}
                {mode === "customize" && (
                    <div className="p-6 space-y-5">
                        <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-white/10">
                            <DepartmentDoctorSelect
                                mode="single"
                                layout="inline"
                                isHospital={isHospital}
                                departments={departments}
                                queues={selectorQueues}
                                value={selectedQueueId}
                                onChange={setSelectedQueueId}
                                departmentLabel="Department"
                                doctorLabel="Doctor"
                                nonHospitalLabel="Select Queue / Service"
                            />
                        </div>

                        {!selectedQueue ? (
                            <div className="py-10 text-center text-xs text-slate-500 border border-dashed border-slate-200 dark:border-white/10 rounded-xl">
                                {isHospital
                                    ? "Select a department and doctor above to customize appointment rules."
                                    : "Select a queue above to customize appointment rules."}
                            </div>
                        ) : (
                            <form onSubmit={handleSaveCustom} className="space-y-5">
                                <div className="flex flex-wrap items-center justify-between gap-3">
                                    <div className="flex items-center gap-2.5">
                                        <span className="text-sm font-bold text-slate-900 dark:text-white">
                                            {selectedQueue.doctor_name}
                                        </span>
                                        <span
                                            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                                                selectedQueue.is_custom
                                                    ? "bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800/60"
                                                    : "bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-white/10"
                                            }`}
                                        >
                                            {selectedQueue.is_custom ? "Customized" : "Using Branch Default"}
                                        </span>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() =>
                                            handleCopy(
                                                `${branchBookingUrl}?queueId=${selectedQueue.queue_id}`,
                                                "Direct booking link"
                                            )
                                        }
                                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                                    >
                                        <Copy className="w-3.5 h-3.5" />
                                        Copy direct link
                                    </button>
                                </div>

                                {renderFields(customForm, setCustomForm, !canEdit || savingCustom)}

                                {canEdit && (
                                    <div className="pt-4 border-t border-slate-100 dark:border-white/10 flex flex-wrap items-center justify-end gap-2.5">
                                        {selectedQueue.is_custom && (
                                            <button
                                                type="button"
                                                disabled={resettingCustom}
                                                onClick={() => handleResetQueue(selectedQueue.queue_id)}
                                                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                                            >
                                                <RotateCcw className="w-3.5 h-3.5" />
                                                Reset to Default
                                            </button>
                                        )}
                                        <button
                                            type="submit"
                                            disabled={savingCustom}
                                            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-xs cursor-pointer disabled:opacity-50"
                                        >
                                            <Save className="w-4 h-4" />
                                            {savingCustom ? "Saving…" : "Save Custom Settings"}
                                        </button>
                                    </div>
                                )}
                            </form>
                        )}
                    </div>
                )}
            </div>

            {/* Effective Settings Summary Table */}
            {queues.length > 0 && (
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-white/10 overflow-hidden shadow-xs">
                    <div className="px-6 py-4 border-b border-slate-100 dark:border-white/10">
                        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                            Effective Configuration ({queues.length})
                        </h3>
                    </div>
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                            <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 uppercase tracking-wider text-[10px]">
                                <tr>
                                    <th className="px-5 py-3 font-bold">{isHospital ? "Doctor / Queue" : "Queue"}</th>
                                    {isHospital && <th className="px-4 py-3 font-bold">Department</th>}
                                    <th className="px-4 py-3 font-bold">Status</th>
                                    <th className="px-4 py-3 font-bold">Duration</th>
                                    <th className="px-4 py-3 font-bold">Cap</th>
                                    <th className="px-4 py-3 font-bold">Window</th>
                                    <th className="px-4 py-3 font-bold">Approval</th>
                                    <th className="px-4 py-3 font-bold">Rule</th>
                                    <th className="px-5 py-3 font-bold text-right">Action</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                                {queues.map((q) => (
                                    <tr key={q.queue_id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                                        <td className="px-5 py-3 font-semibold text-slate-900 dark:text-white">
                                            {q.doctor_name}
                                            {q.room_number && (
                                                <span className="ml-1.5 text-[11px] font-normal text-slate-400">
                                                    Rm {q.room_number}
                                                </span>
                                            )}
                                        </td>
                                        {isHospital && (
                                            <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                                                {q.department_id ? deptMap.get(q.department_id) || "General" : "General"}
                                            </td>
                                        )}
                                        <td className="px-4 py-3">
                                            <span
                                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                                    q.appointment_enabled
                                                        ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                                                        : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                                                }`}
                                            >
                                                {q.appointment_enabled ? "On" : "Off"}
                                            </span>
                                        </td>
                                        <td className="px-4 py-3 tabular-nums">{q.slot_duration}m</td>
                                        <td className="px-4 py-3 tabular-nums">{q.slot_capacity}</td>
                                        <td className="px-4 py-3 tabular-nums">{q.advance_booking_days}d</td>
                                        <td className="px-4 py-3">
                                            {q.approval_mode === "requires_approval" ? "Manual" : "Instant"}
                                        </td>
                                        <td className="px-4 py-3">
                                            <span
                                                className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                                                    q.is_custom
                                                        ? "bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800/60"
                                                        : "bg-slate-50 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-white/10"
                                                }`}
                                            >
                                                {q.is_custom ? "Custom" : "Default"}
                                            </span>
                                        </td>
                                        <td className="px-5 py-3 text-right">
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setSelectedQueueId(q.queue_id);
                                                    setMode("customize");
                                                }}
                                                className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                                            >
                                                Customize
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}
        </div>
    );
}
