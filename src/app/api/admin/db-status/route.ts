import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth-server";
import { RepositoryFactory } from "@/infrastructure/RepositoryFactory";

export async function GET(req: Request) {
    const denied = await requireAdmin(req);
    if (denied) return denied;

    try {
        const connected = await RepositoryFactory.isDatabaseConnected();
        return NextResponse.json({ connected });
    } catch (error) {
        return NextResponse.json({ connected: false });
    }
}
