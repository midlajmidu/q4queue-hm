"use client";

import React from "react";
import { Megaphone } from "lucide-react";
import { motion } from "framer-motion";
import { Logo } from "@/components/ui/Logo";
import { PoweredByQ4Queue } from "@/components/ui/PoweredByQ4Queue";
import type { DisplayTheme } from "./displayTheme";

interface FooterTickerProps {
    announcement: string | null;
    theme?: DisplayTheme;
    variant?: "default" | "dine";
}

export function FooterTicker({ announcement, theme = "light", variant = "default" }: FooterTickerProps) {
    const isDark = theme === "dark";

    if (variant === "dine") {
        const shouldScroll = Boolean(announcement && announcement.trim().length > 55);
        return (
            <footer className="w-full flex flex-col items-center gap-2.5 lg:gap-3 z-10 relative shrink-0">
                {/* Floating Rounded Announcement Bar */}
                {announcement && announcement.trim().length > 0 && (
                    <div
                        className={`w-full rounded-[16px] flex items-stretch overflow-hidden border transition-colors duration-300 ${
                            isDark
                                ? "bg-slate-900 border-slate-800 shadow-lg"
                                : "bg-indigo-50 border-indigo-200 shadow-xs"
                        }`}
                    >
                        <div className="shrink-0 px-5 lg:px-7 py-3 lg:py-3.5 rounded-[14px] bg-indigo-600 text-white flex items-center gap-2.5 z-10 shadow-sm">
                            <Megaphone className="w-5 h-5 lg:w-6 lg:h-6 text-white shrink-0" />
                            <span className="text-xs lg:text-sm font-extrabold uppercase tracking-[0.08em] whitespace-nowrap">
                                Announcement
                            </span>
                        </div>

                        <div className="flex-1 min-w-0 overflow-hidden flex items-center px-5 lg:px-7 py-2.5">
                            {shouldScroll ? (
                                <motion.div
                                    animate={{ x: ["100%", "-100%"] }}
                                    transition={{
                                        repeat: Infinity,
                                        ease: "linear",
                                        duration: Math.max(18, announcement.length * 0.16),
                                    }}
                                    className={`text-lg lg:text-2xl font-bold whitespace-nowrap tracking-tight ${
                                        isDark ? "text-white" : "text-[#111827]"
                                    }`}
                                >
                                    {announcement}
                                </motion.div>
                            ) : (
                                <p
                                    className={`text-lg lg:text-2xl font-bold truncate tracking-tight ${
                                        isDark ? "text-white" : "text-[#111827]"
                                    }`}
                                >
                                    {announcement}
                                </p>
                            )}
                        </div>
                    </div>
                )}

                {/* Centered Subtle Footer Branding */}
                <div className="py-0.5">
                    <PoweredByQ4Queue theme={theme} size="sm" />
                </div>
            </footer>
        );
    }

    return (
        <footer className={`w-full ${isDark ? "bg-white/[0.02] border-white/[0.06]" : "bg-slate-50 border-slate-200"} border-t flex flex-col justify-center items-center z-10 relative overflow-hidden shrink-0`}>
            {/* High-Contrast Announcement Banner */}
            {announcement && (
                <div className={`w-full flex items-center relative overflow-hidden h-14 xl:h-16 border-b ${isDark ? "bg-indigo-600 border-indigo-400/30" : "bg-slate-900 border-slate-800"}`}>
                    <div className={`shrink-0 h-full px-5 xl:px-6 flex items-center gap-2.5 z-10 border-r ${isDark ? "bg-indigo-700 border-indigo-500/40" : "bg-indigo-600 border-slate-800"}`}>
                        <Megaphone className="w-5 h-5 xl:w-6 xl:h-6 text-white shrink-0" />
                        <span className="text-xs xl:text-sm font-extrabold uppercase tracking-widest text-white">
                            Announcement
                        </span>
                    </div>

                    {/* Marquee Animation */}
                    <div className="flex-1 whitespace-nowrap overflow-hidden flex items-center px-6">
                        <motion.div
                            animate={{ x: ["100%", "-100%"] }}
                            transition={{
                                repeat: Infinity,
                                ease: "linear",
                                duration: Math.max(18, announcement.length * 0.16),
                            }}
                            className="text-xl xl:text-2xl font-bold text-white tracking-wide"
                        >
                            {announcement}
                        </motion.div>
                    </div>
                </div>
            )}

            {/* Centered Modern Branding */}
            <div className="flex items-center justify-center py-3">
                <PoweredByQ4Queue theme={theme} size="md" />
            </div>
        </footer>
    );
}
