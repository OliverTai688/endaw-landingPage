"use server";

import { isAdmin } from "@/lib/auth-server";
import { MAIL_NOT_CONFIGURED, escapeHtml, getMailer } from "@/lib/mailer";

export async function sendFeedbackEmail(formData: {
    page: string;
    pageUrl: string;
    elementContext: string;
    suggestionType: string;
    content: string;
    imageLink?: string;
    screenshot?: string; // base64 string
}) {
    if (!(await isAdmin())) return { success: false, error: "請先登入後台" };

    try {
        const transporter = getMailer();
        if (!transporter) return { success: false, error: MAIL_NOT_CONFIGURED };

        const { page, suggestionType, screenshot } = formData;
        const text = (value: string | undefined) => escapeHtml(value ?? "");

        const subject = `[Admin Feedback] ${page} - ${suggestionType}`;
        const html = `
            <h2>New Page Feedback</h2>
            <p><strong>Page:</strong> ${text(page)}</p>
            <p><strong>URL:</strong> <a href="${text(formData.pageUrl)}">${text(formData.pageUrl)}</a></p>
            <p><strong>Suggestion Type:</strong> ${text(suggestionType)}</p>
            <p><strong>Context/Element:</strong> ${text(formData.elementContext)}</p>
            <p><strong>Suggestion:</strong></p>
            <p>${text(formData.content).replace(/\n/g, "<br>")}</p>
            ${formData.imageLink ? `<p><strong>Requested Image Link:</strong> ${text(formData.imageLink)}</p>` : ""}
            ${screenshot ? `<p><strong>Visual Context:</strong> See attached screenshot.</p>` : ""}
            <br/>
            <small>This feedback was sent from the Admin Feedback system.</small>
        `;

        const attachments = [];
        if (screenshot) {
            // Remove the data:image/png;base64, prefix
            const base64Data = screenshot.replace(/^data:image\/\w+;base64,/, "");
            attachments.push({
                filename: 'screenshot.png',
                content: Buffer.from(base64Data, 'base64'),
                contentType: 'image/png'
            });
        }

        await transporter.sendMail({
            from: `"ENDAW Admin Feedback" <${process.env.GMAIL_USER}>`,
            to: process.env.CONTACT_RECEIVER_EMAIL,
            subject: subject,
            html: html,
            attachments: attachments
        });

        return { success: true };
    } catch (error) {
        console.error("FEEDBACK EMAIL ERROR:", error);
        return { success: false, error: "寄信失敗，請再試一次" };
    }
}
