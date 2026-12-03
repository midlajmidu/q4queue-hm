"use client";

import { ReactNode, useState, useCallback, useEffect } from "react";
import ProtectedRoute from "@/components/ProtectedRoute";
import Sidebar from "@/components/UserSidebar";
import { TopBar } from "@/components/TopBar";
import Link from "next/link";
import { useAuth } from "@/hooks/useAuth";
import { usePathname, useParams } from "next/navigation";
import { api } from "@/lib/api";

import { AlertBannerContainer } from "@/components/AlertBannerContainer";
import ConfirmModal from "@/components/ConfirmModal";
import { NotificationProvider } from "@/context/NotificationContext";
import { ImpersonationBanner } from "@/components/ImpersonationBanner";
import { AdminViewBanner } from "@/components/AdminViewBanner";
import SystemBanner from "@/components/SystemBanner";
import { OrganizationAnnouncementsBanner } from "@/components/OrganizationAnnouncementsBanner";
import { useHeartbeat } from "@/hooks/useHeartbeat";
import { BranchTimezoneContext } from "@/context/BranchTimezoneContext";
import { BranchProvider } from "@/context/BranchContext";
import { TrialStatusBanner } from "@/components/TrialStatusBanner";

export default function DashboardLayout({ children }: { children: ReactNode }) {
    useHeartbeat();
    const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
    const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
    const { user, logout } = useAuth();
    const pathname = usePathname();
    const params = useParams();
    const orgSlug = params?.orgSlug || user?.org_slug;
    const dashBase = orgSlug ? `/${orgSlug}/dashboard` : "/dashboard";
    const [isLogoutModalOpen, setIsLogoutModalOpen] = useState(false);
    const [branchTimezone, setBranchTimezone] = useState("Asia/Kolkata");

    // Fetch branch timezone once on mount
    useEffect(() => {
        api.getOrganizationSettings()
            .then(s => { if (s?.timezone) setBranchTimezone(s.timezone); })
            .catch(() => { /* keep default */ });
    }, []);

    const handleCloseSidebar = useCallback(() => {
        setIsMobileMenuOpen(false);
    }, []);

    const handleToggleCollapse = useCallback(() => {
        setIsSidebarCollapsed(prev => !prev);
    }, []);

    // On Token Management pages (inside a session), it has its own inner sidebar
    // so we keep the main sidebar hidden.
    const isManageQueuePage = pathname?.match(/\/dashboard\/queues\/[0-9a-f-]{36}\/sessions\//i);

    return (
        <ProtectedRoute>
            <BranchProvider>
            <NotificationProvider>
                <BranchTimezoneContext.Provider value={branchTimezone}>
                <div className="flex h-screen overflow-hidden bg-slate-50/60 dark:bg-slate-950 font-sans antialiased text-slate-900 dark:text-slate-100">
                    {/* Main sidebar – shown on all pages except the queue detail page */}
                {!isManageQueuePage && (
                    <Sidebar
                        isOpen={isMobileMenuOpen}
                        onClose={handleCloseSidebar}
                        collapsed={isSidebarCollapsed}
                        onToggleCollapse={handleToggleCollapse}
                    />
                )}

                <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
                    {/*
                        Two separate CSS offset classes:
                        • logo-offset  → always 256px on desktop (aligns with the permanent logo rail)
                        • sb-offset    → 72px (collapsed) or 256px (expanded) on desktop (follows nav panel)
                        On mobile both are 0 (the sidebar is a drawer overlay).
                    */}
                    <style>{`
                        @media (min-width: 1024px) {
                            .logo-offset { padding-left: ${!isManageQueuePage ? '256px' : '0px'}; }
                            .sb-offset   { padding-left: ${!isManageQueuePage ? (isSidebarCollapsed ? '72px' : '256px') : '0px'};
                                           transition: padding-left 300ms cubic-bezier(0.4,0,0.2,1); }
                        }
                    `}</style>

                    {/* Global Top Bar — aligned with permanent 256px logo rail */}
                    {!isManageQueuePage && (
                        <div className="logo-offset">
                            <TopBar onOpenMobileMenu={() => setIsMobileMenuOpen(true)} />
                        </div>
                    )}

                    {/* System Banners + Main content — offset follows the collapsible nav panel */}
                    <div className={`flex-1 min-h-0 flex flex-col overflow-hidden ${!isManageQueuePage ? 'sb-offset' : ''}`}>
                        <SystemBanner />
                        <OrganizationAnnouncementsBanner />
                        <ImpersonationBanner />
                        <AdminViewBanner />
                        <TrialStatusBanner />

                        <main className={!isManageQueuePage ? "flex-1 min-h-0 px-4 sm:px-6 lg:px-8 pt-6 pb-4 overflow-y-auto flex flex-col font-sans antialiased text-slate-900 dark:text-slate-100" : "flex-1 min-h-0 overflow-hidden font-sans antialiased text-slate-900 dark:text-slate-100"}>
                            <div className={!isManageQueuePage ? "max-w-7xl mx-auto w-full flex-1 flex flex-col" : "w-full h-full"}>
                                <AlertBannerContainer />
                                {children}
                            </div>
                            
                            {!isManageQueuePage && (
                                <footer className="max-w-7xl mx-auto w-full mt-12 pt-5 border-t border-slate-200/80 dark:border-white/5 flex flex-col sm:flex-row items-center justify-between gap-3 text-[12px] font-medium text-slate-500 dark:text-slate-400 shrink-0">
                                    <div className="flex items-center gap-2.5 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer group">
                                        <span className="relative flex h-1.5 w-1.5">
                                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75 group-hover:opacity-100 transition-opacity"></span>
                                            <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-emerald-500"></span>
                                        </span>
                                        All systems operational
                                    </div>
                                    <div className="flex items-center gap-2 text-slate-400 dark:text-slate-600">
                                        <span>© {new Date().getFullYear()} Q4Queue</span>
                                        <span>•</span>
                                        <span>v1.0.0</span>
                                    </div>
                                </footer>
                            )}
                        </main>
                    </div>
                </div>
            </div>
            <ConfirmModal
                isOpen={isLogoutModalOpen}
                title="Confirm Sign Out"
                message="Are you sure you want to sign out?"
                confirmLabel="Sign Out"
                confirmVariant="danger"
                onConfirm={() => {
                    setIsLogoutModalOpen(false);
                    logout();
                }}
                onCancel={() => setIsLogoutModalOpen(false)}
            />
            </BranchTimezoneContext.Provider>
            </NotificationProvider>
            </BranchProvider>
        </ProtectedRoute>
    );
}
