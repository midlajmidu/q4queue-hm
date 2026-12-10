"use client";

import React from "react";
import { Megaphone } from "lucide-react";
import { motion } from "framer-motion";
import type { DisplayTheme } from "./displayTheme";

interface FooterTickerProps {
    announcement: string | null;
    theme?: DisplayTheme;
}

export function FooterTicker({ announcement, theme = "light" }: FooterTickerProps) {
    const isDark = theme === "dark";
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
                <span className={`text-sm font-semibold tracking-[0.2em] ${isDark ? "text-slate-500" : "text-slate-400"} uppercase flex items-center`}>
                    <span className="translate-x-2">Powered by</span>
                    <div className="h-10 flex items-center overflow-visible w-40 -ml-2">
                        <img src={isDark ? "/q4queue-darkThemeLogo.png" : "/q4queue-new_logo.png"} alt="Q4Queue Logo" className={`h-10 w-auto object-contain origin-left ${isDark ? "scale-[4] translate-x-2 translate-y-1" : "scale-[3.5] -translate-x-1 translate-y-1.5"}`} />
                    </div>
                </span>
            </div>
        </footer>
    );
}
