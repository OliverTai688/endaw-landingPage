import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { readAdminPassword, safeAdminPath } from "@/lib/admin-session";
import { isAdmin } from "@/lib/auth-server";
import LoginForm from "./LoginForm";

export const metadata: Metadata = {
    title: "後台登入 | ENDAW",
    robots: { index: false, follow: false },
};

interface Props {
    searchParams: Promise<{ from?: string | string[] }>;
}

export default async function InternalAccessPage({ searchParams }: Props) {
    const from = safeAdminPath((await searchParams).from);
    if (await isAdmin()) redirect(from);

    return (
        <div className="min-h-screen bg-black text-white flex flex-col items-center justify-center p-6 relative overflow-hidden">
            {/* Background effects */}
            <div className="absolute inset-0 opacity-20">
                <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-gold/10 rounded-full blur-[120px]" />
                <div className="absolute bottom-1/4 right-1/4 w-96 h-96 bg-gold/5 rounded-full blur-[120px]" />
            </div>

            <LoginForm from={from} configured={readAdminPassword() !== null} />

            {/* Grain texture */}
            <div
                className="fixed inset-0 opacity-[0.03] pointer-events-none"
                style={{
                    backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 400 400' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noiseFilter'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noiseFilter)'/%3E%3C/svg%3E")`,
                }}
            />
        </div>
    );
}
