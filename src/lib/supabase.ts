import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let client: SupabaseClient | null = null;

/** 圖片儲存空間。沒有設定時回 null，網站其他部分照常運作。 */
export function getSupabase(): SupabaseClient | null {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    // We prefer using the Service Role Key for backend uploads to bypass RLS,
    // but fallback to Anon Key if not provided.
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) return null;
    client ??= createClient(url, key);
    return client;
}
