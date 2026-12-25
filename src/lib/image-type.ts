/**
 * 從檔案內容（不是副檔名、也不是瀏覽器說的類型）認出圖片。
 * SVG 不收：它可以夾帶程式。認不出來回 null。
 */
export function detectImageType(bytes: Uint8Array): { mime: string; extension: string } | null {
    const startsWith = (...signature: number[]) => signature.every((byte, i) => bytes[i] === byte);
    const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));

    if (startsWith(0xff, 0xd8, 0xff)) return { mime: 'image/jpeg', extension: 'jpg' };
    if (startsWith(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return { mime: 'image/png', extension: 'png' };
    if (['GIF87a', 'GIF89a'].includes(ascii(0, 6))) return { mime: 'image/gif', extension: 'gif' };
    if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return { mime: 'image/webp', extension: 'webp' };
    if (ascii(4, 8) === 'ftyp' && ['avif', 'avis'].includes(ascii(8, 12))) return { mime: 'image/avif', extension: 'avif' };
    return null;
}
