import 'server-only';
import nodemailer from 'nodemailer';

/** 寄信用的 Gmail。沒有設定時回 null，不去連線，由呼叫的人說「還沒設定」。 */
export function getMailer() {
    const user = process.env.GMAIL_USER;
    const pass = process.env.GMAIL_APP_PASSWORD;
    if (!user || !pass) return null;
    return nodemailer.createTransport({
        service: 'gmail',
        auth: { user, pass },
        // 信箱服務沒反應時早一點放手，才來得及在程式結束前把失敗記下來
        dnsTimeout: 10_000,
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 15_000,
    });
}

export const MAIL_NOT_CONFIGURED = '寄信還沒設定';

/** 信件內文是 HTML：別人填的字要先轉義，才不會變成信裡的標籤或連結 */
export function escapeHtml(value: string): string {
    return value
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');
}
