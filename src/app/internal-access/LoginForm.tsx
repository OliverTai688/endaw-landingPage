"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowRight, Lock } from "lucide-react";

export default function LoginForm({ from, configured }: { from: string; configured: boolean }) {
    const [password, setPassword] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const inputRef = useRef<HTMLInputElement>(null);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (busy) return;
        setBusy(true);
        setError(null);
        try {
            const res = await fetch("/api/admin/login", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ password }),
            });
            if (res.ok) {
                window.location.replace(from);
                return;
            }
            const data = await res.json().catch(() => null);
            setError(data?.error ?? "現在登不進去，請稍後再試");
        } catch {
            setError("連不上網站，請檢查網路再試一次");
        }
        setBusy(false);
        inputRef.current?.focus();
        inputRef.current?.select();
    };

    return (
        <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="w-full max-w-md bg-zinc-900/50 backdrop-blur-xl border border-gold/10 p-8 rounded-2xl shadow-2xl relative z-10"
        >
            <div className="flex justify-center mb-8">
                <div className="w-16 h-16 rounded-full bg-gold/10 border border-gold/20 flex items-center justify-center">
                    <Lock className="text-gold" size={28} />
                </div>
            </div>

            <h1 className="text-2xl font-light text-center mb-8 tracking-tight">後台登入</h1>

            {configured ? (
                <form onSubmit={handleSubmit} className="space-y-6">
                    <div>
                        <label htmlFor="admin-password" className="block text-gray-400 text-sm font-light mb-2">
                            後台密碼
                        </label>
                        <input
                            ref={inputRef}
                            id="admin-password"
                            type="password"
                            autoComplete="current-password"
                            required
                            value={password}
                            onChange={(e) => {
                                setPassword(e.target.value);
                                if (error) setError(null);
                            }}
                            aria-invalid={error ? true : undefined}
                            aria-describedby={error ? "admin-password-error" : undefined}
                            className={`w-full bg-black/50 border ${error ? "border-red-500/50" : "border-gold/20"} rounded-lg px-4 py-3 focus:outline-none focus:border-gold/50 transition-all duration-300 font-light`}
                            autoFocus
                        />
                        {error && (
                            <p id="admin-password-error" role="alert" className="text-red-400 text-sm mt-3 font-light">
                                {error}
                            </p>
                        )}
                    </div>

                    <button
                        type="submit"
                        disabled={busy}
                        className="w-full bg-gold text-black py-3 rounded-lg font-medium flex items-center justify-center gap-2 hover:bg-gold/90 transition-all duration-300 shadow-lg shadow-gold/10 disabled:opacity-60"
                    >
                        {busy ? "登入中" : "登入"} <ArrowRight size={18} />
                    </button>
                </form>
            ) : (
                <p className="text-center text-gray-300 font-light">後台密碼還沒設定，現在不能登入。</p>
            )}

            <div className="mt-8 pt-8 border-t border-white/5 text-center">
                <Link
                    href="/home"
                    className="text-gray-400 text-sm hover:text-white transition-colors duration-300 font-light"
                >
                    返回首頁
                </Link>
            </div>
        </motion.div>
    );
}
