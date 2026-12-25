/** 課程說明可以留下哪些東西。就是後台編輯器（RichTextEditor）會產生的那些。 */

export const ALLOWED_TAGS: ReadonlySet<string> = new Set([
    'p', 'br', 'hr',
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'strong', 'b', 'em', 'i', 'u', 's', 'code', 'pre', 'blockquote',
    'ul', 'ol', 'li',
    'a', 'img',
]);

/** 連同裡面的內容一起丟掉；其他不認得的標籤只拿掉外層，文字留著 */
export const DROPPED_TAGS: ReadonlySet<string> = new Set([
    'script', 'style', 'iframe', 'object', 'embed', 'template', 'noscript',
    'svg', 'math', 'form', 'input', 'button', 'select', 'textarea',
    'link', 'meta', 'base', 'title', 'audio', 'video', 'canvas',
]);

const SITE = 'https://site.invalid';

/** 用瀏覽器同一套規則解析，回傳整理過的網址；不准的回 null */
function cleanUrl(value: string | null, protocols: string[]): string | null {
    if (!value) return null;
    try {
        const url = new URL(value, SITE);
        if (!protocols.includes(url.protocol)) return null;
        return url.origin === SITE ? url.pathname + url.search + url.hash : url.href;
    } catch {
        return null;
    }
}

/** 連結只准 http(s)、mailto、站內 */
export function cleanHref(value: string | null): string | null {
    if (value?.trim().startsWith('#')) return value.trim();
    return cleanUrl(value, ['http:', 'https:', 'mailto:']);
}

/** 圖片只准 http(s)、站內 */
export function cleanSrc(value: string | null): string | null {
    return cleanUrl(value, ['http:', 'https:']);
}
