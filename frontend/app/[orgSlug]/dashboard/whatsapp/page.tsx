"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { WhatsAppPortal } from "@/components/organization-admin/WhatsAppPortal";
import { CallLogsSection } from "@/components/dashboard/CallLogsSection";
import { useAuth } from "@/hooks/useAuth";
import { useBranch } from "@/context/BranchContext";
import { useDashBase } from "@/hooks/useDashBase";
import { isRestrictedStaff } from "@/lib/roles";

export default function CommunicationDashboardPage() {
    const [channel, setChannel] = useState<"whatsapp" | "calls">("whatsapp");
    const { user } = useAuth();
    const { isHospital } = useBranch();
    const router = useRouter();
    const dashBase = useDashBase();
    const isDoctor = isHospital && isRestrictedStaff(user?.role);

    useEffect(() => {
        if (isDoctor) {
            router.replace(dashBase);
        }
    }, [isDoctor, router, dashBase]);

    if (isDoctor) return null;

    return (
        <div className="w-full animate-in fade-in duration-300">
            {channel === "whatsapp" ? (
                <WhatsAppPortal channel={channel} onChannelChange={setChannel} />
            ) : (
                <CallLogsSection channel={channel} onChannelChange={setChannel} />
            )}
        </div>
    );
}
