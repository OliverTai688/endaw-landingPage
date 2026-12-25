import 'server-only';
import nodemailer from 'nodemailer';

/** 寄信用的 Gmail。沒有設定時回 null，不去連線，由呼叫的人說「還沒設定」。 */
export function getMailer() {
    const user = process.env.GMAIL_USER;
    const pass = process.env.GMAIL_APP_PASSWORD;
    if (!user || !pass) return null;
    return nodemailer.createTransport({ service: 'gmail', auth: { user, pass } });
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
