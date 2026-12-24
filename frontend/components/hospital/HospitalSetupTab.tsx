"use client";

import React, { useEffect, useState } from "react";
import { QRCodeCanvas } from "qrcode.react";
import {
    Building2,
    Check,
    Copy,
    ExternalLink,
    Layers,
    Pencil,
    Plus,
    QrCode,
    Save,
    Tablet,
    Trash2,
    Tv,
    X,
} from "lucide-react";
import { toast } from "sonner";
import { api, ApiError } from "@/lib/api";
import { useBranch } from "@/context/BranchContext";
import type { HospitalDepartment, HospitalFloor, HospitalSettings } from "@/types/api";

interface HospitalSetupTabProps {
    orgSlug: string;
    canEdit: boolean;
}

const DEFAULT_SETTINGS: HospitalSettings = {
    show_mr_no_on_display: false,
    mask_mr_no_on_display: true,
    show_patient_name_on_display: true,
    mask_patient_name_on_display: false,
    display_rotate_seconds: 10,
    show_qr_on_display: true,
    enable_feedback_rating: true,
};

export function HospitalSetupTab({ orgSlug, canEdit }: HospitalSetupTabProps) {
    const { refreshHospitalConfig } = useBranch();

    const [departments, setDepartments] = useState<HospitalDepartment[]>([]);
    const [floors, setFloors] = useState<HospitalFloor[]>([]);
    const [hSettings, setHSettings] = useState<HospitalSettings>(DEFAULT_SETTINGS);
    const [loading, setLoading] = useState(true);

    // Department form
    const [newDeptName, setNewDeptName] = useState("");
    const [newDeptCode, setNewDeptCode] = useState("");
    const [deptError, setDeptError] = useState<string | null>(null);
    const [addingDept, setAddingDept] = useState(false);
    const [editingDeptId, setEditingDeptId] = useState<string | null>(null);
    const [editDeptName, setEditDeptName] = useState("");
    const [editDeptCode, setEditDeptCode] = useState("");

    // Floor form
    const [newFloorName, setNewFloorName] = useState("");
    const [newFloorLevel, setNewFloorLevel] = useState("");
    const [floorError, setFloorError] = useState<string | null>(null);
    const [addingFloor, setAddingFloor] = useState(false);
    const [editingFloorId, setEditingFloorId] = useState<string | null>(null);
    const [editFloorName, setEditFloorName] = useState("");
    const [editFloorLevel, setEditFloorLevel] = useState("");

    // Display settings saving
    const [savingSettings, setSavingSettings] = useState(false);
    const [copied, setCopied] = useState(false);

    const origin = typeof window !== "undefined" ? window.location.origin : "";
    const masterQrUrl = `${origin}/join/hospital/${orgSlug}`;

    const loadAll = async () => {
        try {
            const [depts, fls, cfg] = await Promise.all([
                api.listDepartments(true),
                api.listFloors(true),
                api.getHospitalSettings(),
            ]);
            setDepartments(depts);
            setFloors(fls);
            setHSettings({ ...DEFAULT_SETTINGS, ...(cfg?.hospital_settings || {}) });
        } catch (err) {
            toast.error(err instanceof ApiError ? err.detail : "Failed to load hospital setup.");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        loadAll();
    }, []);

    // ── Department CRUD ───────────────────────────────────────────
    const handleAddDepartment = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!newDeptName.trim()) return;
        setDeptError(null);
        setAddingDept(true);
        try {
            const created = await api.createDepartment({
                name: newDeptName.trim(),
                code: newDeptCode.trim() || undefined,
                sort_order: departments.length,
            });
            setDepartments((prev) => [...prev, created]);
            setNewDeptName("");
            setNewDeptCode("");
            await refreshHospitalConfig();
            toast.success(`Added department "${created.name}"`);
        } catch (err) {
            setDeptError(err instanceof ApiError ? err.detail : "Failed to add department.");
        } finally {
            setAddingDept(false);
        }
    };

    const handleSaveDepartment = async (deptId: string) => {
        if (!editDeptName.trim()) return;
        setDeptError(null);
        try {
            const updated = await api.updateDepartment(deptId, {
                name: editDeptName.trim(),
                code: editDeptCode.trim() || undefined,
            });
            setDepartments((prev) => prev.map((d) => (d.id === deptId ? updated : d)));
            setEditingDeptId(null);
            await refreshHospitalConfig();
            toast.success("Department updated");
        } catch (err) {
            setDeptError(err instanceof ApiError ? err.detail : "Failed to update department.");
        }
    };

    const handleDeleteDepartment = async (dept: HospitalDepartment) => {
        setDeptError(null);
        try {
            await api.deleteDepartment(dept.id);
            setDepartments((prev) => prev.filter((d) => d.id !== dept.id));
            await refreshHospitalConfig();
            toast.success(`Removed department "${dept.name}"`);
        } catch (err) {
            setDeptError(err instanceof ApiError ? err.detail : "Failed to delete department.");
        }
    };

    // ── Floor CRUD ────────────────────────────────────────────────
    const handleAddFloor = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!newFloorName.trim()) return;
        setFloorError(null);
        setAddingFloor(true);
        try {
            const parsedLevel = newFloorLevel.trim() === "" ? null : parseInt(newFloorLevel.trim(), 10);
            const created = await api.createFloor({
                name: newFloorName.trim(),
                level: Number.isNaN(parsedLevel as number) ? null : parsedLevel,
            });
            setFloors((prev) =>
                [...prev, created].sort((a, b) => (a.level ?? 999) - (b.level ?? 999) || a.name.localeCompare(b.name))
            );
            setNewFloorName("");
            setNewFloorLevel("");
            await refreshHospitalConfig();
            toast.success(`Added floor "${created.name}"`);
        } catch (err) {
            setFloorError(err instanceof ApiError ? err.detail : "Failed to add floor.");
        } finally {
            setAddingFloor(false);
        }
    };

    const handleSaveFloor = async (floorId: string) => {
        if (!editFloorName.trim()) return;
        setFloorError(null);
        try {
            const parsedLevel = editFloorLevel.trim() === "" ? null : parseInt(editFloorLevel.trim(), 10);
            const updated = await api.updateFloor(floorId, {
                name: editFloorName.trim(),
                level: Number.isNaN(parsedLevel as number) ? null : parsedLevel,
            });
            setFloors((prev) =>
                prev
                    .map((f) => (f.id === floorId ? updated : f))
                    .sort((a, b) => (a.level ?? 999) - (b.level ?? 999) || a.name.localeCompare(b.name))
            );
            setEditingFloorId(null);
            await refreshHospitalConfig();
            toast.success("Floor updated");
        } catch (err) {
            setFloorError(err instanceof ApiError ? err.detail : "Failed to update floor.");
        }
    };

    const handleDeleteFloor = async (floor: HospitalFloor) => {
        setFloorError(null);
        try {
            await api.deleteFloor(floor.id);
            setFloors((prev) => prev.filter((f) => f.id !== floor.id));
            await refreshHospitalConfig();
            toast.success(`Removed floor "${floor.name}"`);
        } catch (err) {
            setFloorError(err instanceof ApiError ? err.detail : "Failed to delete floor.");
        }
    };

    // ── Display Preferences ───────────────────────────────────────
    const handleSaveDisplaySettings = async () => {
        setSavingSettings(true);
        try {
            const clamped = Math.min(120, Math.max(4, Number(hSettings.display_rotate_seconds) || 10));
            const res = await api.updateHospitalSettings({
                ...hSettings,
                display_rotate_seconds: clamped,
            });
            setHSettings({ ...DEFAULT_SETTINGS, ...(res.hospital_settings || {}) });
            await refreshHospitalConfig();
            toast.success("Hospital display & feedback preferences saved");
        } catch (err) {
            toast.error(err instanceof ApiError ? err.detail : "Failed to save hospital settings.");
        } finally {
            setSavingSettings(false);
        }
    };

    const handleCopyQrUrl = async () => {
        try {
            await navigator.clipboard.writeText(masterQrUrl);
            setCopied(true);
            toast.success("Master Lobby QR URL copied");
            setTimeout(() => setCopied(false), 2000);
        } catch {
            toast.error("Could not copy URL");
        }
    };

    if (loading) {
        return (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 rounded-xl p-10 text-center text-sm text-slate-500">
                Loading hospital configuration...
            </div>
        );
    }

    return (
        <div className="space-y-6 pb-10">
            {/* ── Departments Card ─────────────────────────────────────── */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 dark:border-white/10 flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-lg bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 flex items-center justify-center">
                            <Building2 size={18} />
                        </div>
                        <div>
                            <h2 className="text-[15px] font-bold text-slate-900 dark:text-white">Departments</h2>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                                Add departments manually (e.g. Dermatology, Orthopedics) to group doctor queues.
                            </p>
                        </div>
                    </div>
                    <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        {departments.length} total
                    </span>
                </div>

                <div className="p-6 space-y-4">
                    {deptError && (
                        <div className="text-xs font-medium text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/40 rounded-lg px-3.5 py-2.5">
                            {deptError}
                        </div>
                    )}

                    {canEdit && (
                        <form onSubmit={handleAddDepartment} className="flex flex-col sm:flex-row gap-2.5">
                            <input
                                type="text"
                                value={newDeptName}
                                onChange={(e) => setNewDeptName(e.target.value)}
                                placeholder="Department name (e.g. Dermatology)"
                                className="flex-1 rounded-lg border border-slate-300 dark:border-white/10 bg-white dark:bg-slate-800/70 px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                            />
                            <input
                                type="text"
                                value={newDeptCode}
                                onChange={(e) => setNewDeptCode(e.target.value.toUpperCase().slice(0, 12))}
                                placeholder="Code (optional, DERM)"
                                className="sm:w-44 rounded-lg border border-slate-300 dark:border-white/10 bg-white dark:bg-slate-800/70 px-3.5 py-2 text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                            />
                            <button
                                type="submit"
                                disabled={addingDept || !newDeptName.trim()}
                                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 cursor-pointer transition-colors"
                            >
                                <Plus size={16} />
                                {addingDept ? "Adding..." : "Add Dept"}
                            </button>
                        </form>
                    )}

                    {departments.length === 0 ? (
                        <div className="text-center py-6 text-xs text-slate-500 border border-dashed border-slate-200 dark:border-white/10 rounded-lg">
                            No departments yet. Add your first department above.
                        </div>
                    ) : (
                        <div className="divide-y divide-slate-100 dark:divide-white/5 border border-slate-200 dark:border-white/10 rounded-lg overflow-hidden">
                            {departments.map((d) => (
                                <div key={d.id} className="flex items-center justify-between gap-3 px-4 py-3 bg-white dark:bg-slate-900">
                                    {editingDeptId === d.id ? (
                                        <div className="flex flex-1 flex-col sm:flex-row gap-2">
                                            <input
                                                type="text"
                                                value={editDeptName}
                                                onChange={(e) => setEditDeptName(e.target.value)}
                                                className="flex-1 rounded-md border border-indigo-400 px-2.5 py-1.5 text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                                            />
                                            <input
                                                type="text"
                                                value={editDeptCode}
                                                onChange={(e) => setEditDeptCode(e.target.value.toUpperCase().slice(0, 12))}
                                                placeholder="Code"
                                                className="sm:w-28 rounded-md border border-slate-300 dark:border-white/10 px-2.5 py-1.5 text-sm font-mono bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                                            />
                                            <div className="flex items-center gap-1.5">
                                                <button
                                                    type="button"
                                                    onClick={() => handleSaveDepartment(d.id)}
                                                    className="p-1.5 rounded-md bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer"
                                                    title="Save"
                                                >
                                                    <Check size={15} />
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setEditingDeptId(null)}
                                                    className="p-1.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 cursor-pointer"
                                                    title="Cancel"
                                                >
                                                    <X size={15} />
                                                </button>
                                            </div>
                                        </div>
                                    ) : (
                                        <>
                                            <div className="flex items-center gap-2.5 min-w-0">
                                                <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">{d.name}</span>
                                                {d.code && (
                                                    <span className="text-[11px] font-mono font-semibold px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300">
                                                        {d.code}
                                                    </span>
                                                )}
                                                <span className="text-[11px] text-slate-500">
                                                    {d.queue_count} {d.queue_count === 1 ? "doctor" : "doctors"}
                                                </span>
                                            </div>
                                            {canEdit && (
                                                <div className="flex items-center gap-1 shrink-0">
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setEditingDeptId(d.id);
                                                            setEditDeptName(d.name);
                                                            setEditDeptCode(d.code || "");
                                                        }}
                                                        className="p-1.5 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-500/15 rounded-md cursor-pointer"
                                                        title="Edit department"
                                                    >
                                                        <Pencil size={15} />
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleDeleteDepartment(d)}
                                                        className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-500/15 rounded-md cursor-pointer"
                                                        title="Delete department"
                                                    >
                                                        <Trash2 size={15} />
                                                    </button>
                                                </div>
                                            )}
                                        </>
                                    )}
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            </div>

            {/* ── Floors Card ──────────────────────────────────────────── */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 dark:border-white/10 flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-lg bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 flex items-center justify-center">
                            <Layers size={18} />
                        </div>
                        <div>
                            <h2 className="text-[15px] font-bold text-slate-900 dark:text-white">Floors</h2>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                                Configure hospital floors for doctor placement and floor-wise TV displays.
                            </p>
                        </div>
                    </div>
                    <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        {floors.length} total
                    </span>
                </div>

                <div className="p-6 space-y-4">
                    {floorError && (
                        <div className="text-xs font-medium text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/40 rounded-lg px-3.5 py-2.5">
                            {floorError}
                        </div>
                    )}

                    {canEdit && (
                        <form onSubmit={handleAddFloor} className="flex flex-col sm:flex-row gap-2.5">
                            <input
                                type="text"
                                value={newFloorName}
                                onChange={(e) => setNewFloorName(e.target.value)}
                                placeholder="Floor name (e.g. Ground Floor, 2nd Floor)"
                                className="flex-1 rounded-lg border border-slate-300 dark:border-white/10 bg-white dark:bg-slate-800/70 px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                            />
                            <input
                                type="number"
                                value={newFloorLevel}
                                onChange={(e) => setNewFloorLevel(e.target.value)}
                                placeholder="Level (e.g. 0, 1, 2)"
                                className="sm:w-44 rounded-lg border border-slate-300 dark:border-white/10 bg-white dark:bg-slate-800/70 px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                            />
                            <button
                                type="submit"
                                disabled={addingFloor || !newFloorName.trim()}
                                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 cursor-pointer transition-colors"
                            >
                                <Plus size={16} />
                                {addingFloor ? "Adding..." : "Add Floor"}
                            </button>
                        </form>
                    )}

                    {floors.length === 0 ? (
                        <div className="text-center py-6 text-xs text-slate-500 border border-dashed border-slate-200 dark:border-white/10 rounded-lg">
                            No floors added yet. Add your first floor above.
                        </div>
                    ) : (
                        <div className="divide-y divide-slate-100 dark:divide-white/5 border border-slate-200 dark:border-white/10 rounded-lg overflow-hidden">
                            {floors.map((fl) => (
                                <div key={fl.id} className="flex items-center justify-between gap-3 px-4 py-3 bg-white dark:bg-slate-900">
                                    {editingFloorId === fl.id ? (
                                        <div className="flex flex-1 flex-col sm:flex-row gap-2">
                                            <input
                                                type="text"
                                                value={editFloorName}
                                                onChange={(e) => setEditFloorName(e.target.value)}
                                                className="flex-1 rounded-md border border-emerald-400 px-2.5 py-1.5 text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                                            />
                                            <input
                                                type="number"
                                                value={editFloorLevel}
                                                onChange={(e) => setEditFloorLevel(e.target.value)}
                                                placeholder="Level"
                                                className="sm:w-28 rounded-md border border-slate-300 dark:border-white/10 px-2.5 py-1.5 text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                                            />
                                            <div className="flex items-center gap-1.5">
                                                <button
                                                    type="button"
                                                    onClick={() => handleSaveFloor(fl.id)}
                                                    className="p-1.5 rounded-md bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer"
                                                    title="Save"
                                                >
                                                    <Check size={15} />
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setEditingFloorId(null)}
                                                    className="p-1.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 cursor-pointer"
                                                    title="Cancel"
                                                >
                                                    <X size={15} />
                                                </button>
                                            </div>
                                        </div>
                                    ) : (
                                        <>
                                            <div className="flex items-center gap-2.5 min-w-0">
                                                <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">{fl.name}</span>
                                                {fl.level !== null && fl.level !== undefined && (
                                                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                                                        L{fl.level}
                                                    </span>
                                                )}
                                                <span className="text-[11px] text-slate-500">
                                                    {fl.queue_count} {fl.queue_count === 1 ? "doctor" : "doctors"}
                                                </span>
                                            </div>
                                            <div className="flex items-center gap-1 shrink-0">
                                                <a
                                                    href={`/display/hospital/${orgSlug}?floor=${encodeURIComponent(fl.id)}`}
                                                    target="_blank"
                                                    rel="noreferrer"
                                                    className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-1 rounded-md text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-500/10"
                                                    title="Open Floor Display"
                                                >
                                                    <Tv size={13} />
                                                    Display
                                                </a>
                                                {canEdit && (
                                                    <>
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setEditingFloorId(fl.id);
                                                                setEditFloorName(fl.name);
                                                                setEditFloorLevel(fl.level !== null && fl.level !== undefined ? String(fl.level) : "");
                                                            }}
                                                            className="p-1.5 text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-500/15 rounded-md cursor-pointer"
                                                            title="Edit floor"
                                                        >
                                                            <Pencil size={15} />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleDeleteFloor(fl)}
                                                            className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-500/15 rounded-md cursor-pointer"
                                                            title="Delete floor"
                                                        >
                                                            <Trash2 size={15} />
                                                        </button>
                                                    </>
                                                )}
                                            </div>
                                        </>
                                    )}
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            </div>

            {/* ── Display Privacy & Feedback Settings ──────────────────── */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 dark:border-white/10 flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-lg bg-blue-50 dark:bg-blue-500/15 text-blue-600 dark:text-blue-300 flex items-center justify-center">
                        <Tv size={18} />
                    </div>
                    <div>
                        <h2 className="text-[15px] font-bold text-slate-900 dark:text-white">Display Privacy & Patient Experience</h2>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                            Control MR No visibility, TV board rotation, corner QR code, and post-visit star ratings.
                        </p>
                    </div>
                </div>

                <div className="p-6 divide-y divide-slate-100 dark:divide-white/5">
                    <label className="flex items-center justify-between gap-4 py-3.5 first:pt-0 cursor-pointer">
                        <div>
                            <div className="text-sm font-semibold text-slate-900 dark:text-white">Show Patient Name on Doctor TV Display</div>
                            <div className="text-xs text-slate-500 dark:text-slate-400">
                                Displays the serving and waiting patient names on each doctor&apos;s room display screen.
                            </div>
                        </div>
                        <input
                            type="checkbox"
                            disabled={!canEdit}
                            checked={hSettings.show_patient_name_on_display ?? true}
                            onChange={(e) => setHSettings((prev) => ({ ...prev, show_patient_name_on_display: e.target.checked }))}
                            className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                        />
                    </label>

                    <label className={`flex items-center justify-between gap-4 py-3.5 ${!(hSettings.show_patient_name_on_display ?? true) ? "opacity-50" : "cursor-pointer"}`}>
                        <div>
                            <div className="text-sm font-semibold text-slate-900 dark:text-white">Mask Patient Name on TV Displays</div>
                            <div className="text-xs text-slate-500 dark:text-slate-400">
                                Shows abbreviated names (e.g. Abijith P.) instead of full names for privacy.
                            </div>
                        </div>
                        <input
                            type="checkbox"
                            disabled={!canEdit || !(hSettings.show_patient_name_on_display ?? true)}
                            checked={Boolean(hSettings.mask_patient_name_on_display)}
                            onChange={(e) => setHSettings((prev) => ({ ...prev, mask_patient_name_on_display: e.target.checked }))}
                            className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                        />
                    </label>

                    <label className="flex items-center justify-between gap-4 py-3.5 cursor-pointer">
                        <div>
                            <div className="text-sm font-semibold text-slate-900 dark:text-white">Show MR No on TV Displays</div>
                            <div className="text-xs text-slate-500 dark:text-slate-400">
                                Off by default for patient privacy. Turn on to display the active patient&apos;s MR No column.
                            </div>
                        </div>
                        <input
                            type="checkbox"
                            disabled={!canEdit}
                            checked={hSettings.show_mr_no_on_display}
                            onChange={(e) => setHSettings((prev) => ({ ...prev, show_mr_no_on_display: e.target.checked }))}
                            className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                        />
                    </label>

                    <label className={`flex items-center justify-between gap-4 py-3.5 ${!hSettings.show_mr_no_on_display ? "opacity-50" : "cursor-pointer"}`}>
                        <div>
                            <div className="text-sm font-semibold text-slate-900 dark:text-white">Mask MR No on TV Displays</div>
                            <div className="text-xs text-slate-500 dark:text-slate-400">
                                Shows only the last characters (e.g. ••••732) when MR No is enabled.
                            </div>
                        </div>
                        <input
                            type="checkbox"
                            disabled={!canEdit || !hSettings.show_mr_no_on_display}
                            checked={hSettings.mask_mr_no_on_display}
                            onChange={(e) => setHSettings((prev) => ({ ...prev, mask_mr_no_on_display: e.target.checked }))}
                            className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                        />
                    </label>

                    <label className="flex items-center justify-between gap-4 py-3.5 cursor-pointer">
                        <div>
                            <div className="text-sm font-semibold text-slate-900 dark:text-white">Show Corner QR on TV Displays</div>
                            <div className="text-xs text-slate-500 dark:text-slate-400">
                                Displays a scannable Master Lobby QR (or Queue QR) in the footer corner of TV screens.
                            </div>
                        </div>
                        <input
                            type="checkbox"
                            disabled={!canEdit}
                            checked={hSettings.show_qr_on_display}
                            onChange={(e) => setHSettings((prev) => ({ ...prev, show_qr_on_display: e.target.checked }))}
                            className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                        />
                    </label>

                    <label className="flex items-center justify-between gap-4 py-3.5 cursor-pointer">
                        <div>
                            <div className="text-sm font-semibold text-slate-900 dark:text-white">Enable Post-Visit Feedback Rating</div>
                            <div className="text-xs text-slate-500 dark:text-slate-400">
                                Prompts patients on their tracking link with a 1-tap 1–5 star rating after consultation completion.
                            </div>
                        </div>
                        <input
                            type="checkbox"
                            disabled={!canEdit}
                            checked={hSettings.enable_feedback_rating}
                            onChange={(e) => setHSettings((prev) => ({ ...prev, enable_feedback_rating: e.target.checked }))}
                            className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                        />
                    </label>

                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-3.5">
                        <div>
                            <div className="text-sm font-semibold text-slate-900 dark:text-white">TV Auto-Pagination Interval (seconds)</div>
                            <div className="text-xs text-slate-500 dark:text-slate-400">
                                Time between pages when more than 6–8 doctors are shown on the TV board (4–120s).
                            </div>
                        </div>
                        <input
                            type="number"
                            min={4}
                            max={120}
                            disabled={!canEdit}
                            value={hSettings.display_rotate_seconds}
                            onChange={(e) =>
                                setHSettings((prev) => ({ ...prev, display_rotate_seconds: parseInt(e.target.value, 10) || 10 }))
                            }
                            className="w-24 rounded-lg border border-slate-300 dark:border-white/10 bg-white dark:bg-slate-800 px-3 py-1.5 text-sm font-semibold text-slate-900 dark:text-white"
                        />
                    </div>

                    {canEdit && (
                        <div className="pt-4 flex justify-end">
                            <button
                                type="button"
                                onClick={handleSaveDisplaySettings}
                                disabled={savingSettings}
                                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 cursor-pointer transition-colors"
                            >
                                <Save size={15} />
                                {savingSettings ? "Saving..." : "Save Display Preferences"}
                            </button>
                        </div>
                    )}
                </div>
            </div>

            {/* ── Master Lobby QR & Self-Check-in Kiosk ────────────────── */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 dark:border-white/10 flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-lg bg-violet-50 dark:bg-violet-500/15 text-violet-600 dark:text-violet-300 flex items-center justify-center">
                        <QrCode size={18} />
                    </div>
                    <div>
                        <h2 className="text-[15px] font-bold text-slate-900 dark:text-white">Reception Master QR & Kiosk Mode</h2>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                            Single entrance QR for patients to pick Department → Doctor → Get Token.
                        </p>
                    </div>
                </div>

                <div className="p-6 flex flex-col sm:flex-row items-center gap-6">
                    <div className="p-3.5 bg-white rounded-xl border border-slate-200 shadow-xs shrink-0">
                        <QRCodeCanvas value={masterQrUrl} size={136} level="M" includeMargin={false} />
                    </div>
                    <div className="flex-1 space-y-3 w-full">
                        <div>
                            <div className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-1">Public Lobby URL</div>
                            <div className="flex items-center gap-2">
                                <code className="flex-1 truncate text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-white/10 rounded-lg px-3 py-2 text-slate-700 dark:text-slate-200">
                                    {masterQrUrl}
                                </code>
                                <button
                                    type="button"
                                    onClick={handleCopyQrUrl}
                                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                                >
                                    {copied ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                                    {copied ? "Copied" : "Copy"}
                                </button>
                            </div>
                        </div>

                        <div className="flex flex-wrap gap-2.5 pt-1">
                            <a
                                href={`/qr/hospital/${orgSlug}`}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700"
                            >
                                <QrCode size={14} />
                                Printable Master QR
                                <ExternalLink size={12} />
                            </a>
                            <a
                                href={`/join/hospital/${orgSlug}?kiosk=1`}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-700"
                            >
                                <Tablet size={14} />
                                Launch Kiosk Mode
                                <ExternalLink size={12} />
                            </a>
                            <a
                                href={`/display/hospital/${orgSlug}`}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-blue-600 text-white hover:bg-blue-700"
                            >
                                <Tv size={14} />
                                Overall TV Display
                                <ExternalLink size={12} />
                            </a>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
