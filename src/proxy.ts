import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { ADMIN_COOKIE, isSameOrigin, readAdminPassword, verifySessionToken } from "@/lib/admin-session";
import { clientIp, contactRateLimit, takeContactFromMemory } from "@/lib/ratelimit";

/**
 * 第一道門。每一支後台介面自己還會再檢查一次（src/lib/auth-server.ts 的 requireAdmin），
 * 所以就算這裡漏了一條路，也不會變成誰都能進。
 */
function guardAdmin(request: NextRequest) {
    const signedIn = verifySessionToken(request.cookies.get(ADMIN_COOKIE)?.value, readAdminPassword());

    if (!request.nextUrl.pathname.startsWith("/api/")) {
        if (signedIn) return NextResponse.next();
        const login = new URL("/internal-access", request.url);
        login.searchParams.set("from", request.nextUrl.pathname + request.nextUrl.search);
        return NextResponse.redirect(login);
    }

    if (!signedIn) {
        return NextResponse.json({ success: false, error: "請先登入後台" }, { status: 401 });
    }
    if (request.method !== "GET" && request.method !== "HEAD" && !isSameOrigin(request.headers)) {
        return NextResponse.json({ success: false, error: "來源不是這個網站" }, { status: 403 });
    }
    return NextResponse.next();
}

async function guardContact(request: NextRequest) {
    if (request.method !== "POST") return NextResponse.next();

    const ip = clientIp(request.headers);
    let counted = false;
    if (contactRateLimit) {
        try {
            const { success, limit, reset, remaining } = await contactRateLimit.limit(ip);
            counted = true;

            if (!success) {
                return new NextResponse("Too Many Requests", {
                    status: 429,
                    headers: {
                        "X-RateLimit-Limit": limit.toString(),
                        "X-RateLimit-Remaining": remaining.toString(),
                        "X-RateLimit-Reset": reset.toString(),
                    },
                });
            }
        } catch (error) {
            console.error("Rate limit proxy error:", error instanceof Error ? error.message : error);
        }
    }
    if (!counted && !takeContactFromMemory(ip)) {
        return new NextResponse("Too Many Requests", { status: 429 });
    }

    if (!isSameOrigin(request.headers)) {
        return new NextResponse("Invalid Origin", { status: 403 });
    }
    return NextResponse.next();
}

/** 登入、登出本來就要讓還沒登入的人用 */
const OPEN_ADMIN_PATHS = new Set(["/api/admin/login", "/api/admin/logout"]);
/** 這兩條路：看是公開的（只看得到已發佈），改才是後台 */
const PUBLIC_READ_PATHS = new Set(["/api/content", "/api/bff/v1/content"]);

export async function proxy(request: NextRequest) {
    const { pathname } = request.nextUrl;
    const isRead = request.method === "GET" || request.method === "HEAD";

    if (pathname === "/contact") return guardContact(request);
    if (OPEN_ADMIN_PATHS.has(pathname)) return NextResponse.next();
    if (PUBLIC_READ_PATHS.has(pathname) && isRead) return NextResponse.next();
    return guardAdmin(request);
}

export const config = {
    matcher: [
        "/contact",
        "/admin/:path*",
        "/api/admin/:path*",
        "/api/bff/v1/admin/:path*",
        "/api/content",
        "/api/bff/v1/content",
        "/api/upload",
    ],
};
