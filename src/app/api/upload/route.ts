import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth-server';
import { detectImageType } from '@/lib/image-type';
import { getSupabase } from '@/lib/supabase';

/** Vercel 一次請求最多收 4.5MB，留一點給表單本身 */
const MAX_BYTES = 4 * 1024 * 1024;
const TOO_LARGE = '圖片太大，最多 4MB';

export async function POST(request: Request) {
    const denied = await requireAdmin(request);
    if (denied) return denied;

    try {
        if (Number(request.headers.get('content-length') ?? 0) > MAX_BYTES + 100_000) {
            return NextResponse.json({ error: TOO_LARGE }, { status: 413 });
        }

        const file = (await request.formData()).get('file');
        if (!(file instanceof File) || file.size === 0) {
            return NextResponse.json({ error: '沒有收到檔案' }, { status: 400 });
        }
        if (file.size > MAX_BYTES) {
            return NextResponse.json({ error: TOO_LARGE }, { status: 413 });
        }

        const bytes = new Uint8Array(await file.arrayBuffer());
        const type = detectImageType(bytes);
        if (!type) {
            return NextResponse.json({ error: '只收 JPG、PNG、GIF、WebP、AVIF 圖片' }, { status: 415 });
        }

        const supabase = getSupabase();
        if (!supabase) {
            return NextResponse.json({ error: '圖片空間還沒設定' }, { status: 503 });
        }

        // 檔名、類型都由伺服器決定，不用送來的
        const filename = `${crypto.randomUUID()}.${type.extension}`;

        // Upload to Supabase Storage
        // Make sure you have created a bucket named 'image' and set it to public
        const { error } = await supabase.storage
            .from('image')
            .upload(filename, bytes, {
                cacheControl: '3600',
                contentType: type.mime,
                upsert: false
            });

        if (error) {
            console.error('Supabase upload error:', error);
            return NextResponse.json({ error: '上傳失敗，請再試一次' }, { status: 500 });
        }

        const { data: { publicUrl } } = supabase.storage.from('image').getPublicUrl(filename);
        return NextResponse.json({ url: publicUrl });
    } catch (error) {
        console.error('Upload error:', error);
        return NextResponse.json({ error: '上傳失敗，請再試一次' }, { status: 500 });
    }
}
