"use client";

import React from "react";
import { cn } from "@/lib/utils";
import { Logo } from "@/components/ui/Logo";

interface PoweredByQ4QueueProps {
    theme?: "light" | "dark";
    className?: string;
    size?: "sm" | "md" | "lg";
    showPrefix?: boolean;
}

/**
 * Official "Powered by Q4Queue" lockup using the real brand PNG assets.
 * Never renders fake text or square "Q" placeholder marks.
 */
export function PoweredByQ4Queue({
    theme = "light",
    className,
    size = "sm",
    showPrefix = true,
}: PoweredByQ4QueueProps) {
    const isDark = theme === "dark";
    const imgHeight = size === "lg" ? "h-7" : size === "md" ? "h-6" : "h-[20px]";

    return (
        <div className={cn("inline-flex items-center gap-2 select-none", className)}>
            {showPrefix && (
                <span
                    className={cn(
                        "text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.16em] whitespace-nowrap",
                        isDark ? "text-slate-400" : "text-slate-500"
                    )}
                >
                    Powered by
                </span>
            )}
            {isDark ? (
                <img
                    src="/q4queue-darkThemeLogo.png"
                    alt="Q4Queue"
                    className={cn("w-auto object-contain max-w-none", imgHeight)}
                />
            ) : (
                <Logo size={size === "lg" ? "md" : "sm"} imageClassName={imgHeight} />
            )}
        </div>
    );
}
