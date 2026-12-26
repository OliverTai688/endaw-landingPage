/**
 * src/lib/email-service.ts
 *
 * Centralised order confirmation email service.
 * - Loads templates from DB (upserts defaults on first use)
 * - Renders {{variable}} placeholders
 * - Sends via Nodemailer / Gmail SMTP
 * - Logs every attempt to EmailLog table：每個收件人一定留下一筆，成功或失敗都看得到
 */
import 'server-only';
import prisma from '@/lib/prisma';
import { EmailTemplateType } from '@prisma/client';
import { MAIL_NOT_CONFIGURED, escapeHtml, getMailer } from '@/lib/mailer';
import { ordererName } from '@/lib/orderer';

// ─── Default templates ────────────────────────────────────────────────────────

const DEFAULT_TEMPLATES: Record<EmailTemplateType, { subject: string; body: string }> = {
  ORDER_CONFIRMATION_ORDERER: {
    subject: '【ENDAW】報名確認通知 - {{orderNumber}}',
    body: `<div style="font-family:sans-serif;max-width:600px;margin:0 auto;color:#1a1a1a">
  <div style="background:#1a1a1a;padding:24px 32px;border-bottom:3px solid #D4AF37">
    <h1 style="color:#D4AF37;font-size:24px;font-weight:300;margin:0">ENDAW</h1>
  </div>
  <div style="padding:32px">
    <h2 style="font-weight:400;font-size:20px;margin-bottom:8px">感謝您的報名！</h2>
    <p style="color:#555;line-height:1.7">親愛的 <strong>{{ordererName}}</strong>，您已成功完成報名，以下是您的訂單資訊：</p>

    <div style="background:#f5f5f5;border-radius:8px;padding:20px;margin:24px 0">
      <table style="width:100%;border-collapse:collapse;font-size:14px">
        <tr><td style="color:#888;padding:6px 0;width:100px">課程</td><td><strong>{{title}}</strong></td></tr>
        <tr><td style="color:#888;padding:6px 0">訂單編號</td><td><code style="background:#e8e8e8;padding:2px 6px;border-radius:4px">{{orderNumber}}</code></td></tr>
        <tr><td style="color:#888;padding:6px 0">報名人數</td><td>{{quantity}} 位</td></tr>
        <tr><td style="color:#888;padding:6px 0">合計金額</td><td><strong style="color:#D4AF37;font-size:16px">NT$ {{totalAmount}}</strong></td></tr>
        <tr><td style="color:#888;padding:6px 0">訂購模式</td><td>{{orderMode}}</td></tr>
        {{#if companyName}}<tr><td style="color:#888;padding:6px 0">公司</td><td>{{companyName}}</td></tr>{{/if}}
      </table>
    </div>

    <h3 style="font-weight:400;color:#555;font-size:15px;margin-bottom:12px">參加人名單</h3>
    <div style="border:1px solid #e0e0e0;border-radius:8px;overflow:hidden">
      {{attendeeList}}
    </div>

    <p style="color:#888;font-size:13px;margin-top:24px;line-height:1.7">
      如有任何問題，歡迎透過 Email 或電話與我們聯繫。<br/>
      感謝您選擇 ENDAW，期待與您相見！
    </p>
  </div>
  <div style="background:#f5f5f5;padding:16px 32px;text-align:center;font-size:12px;color:#aaa">
    © ENDAW · 此為系統自動發送，請勿直接回覆
  </div>
</div>`,
  },

  ORDER_CONFIRMATION_ATTENDEE: {
    subject: '【ENDAW】您已完成課程報名 - {{orderNumber}}',
    body: `<div style="font-family:sans-serif;max-width:600px;margin:0 auto;color:#1a1a1a">
  <div style="background:#1a1a1a;padding:24px 32px;border-bottom:3px solid #D4AF37">
    <h1 style="color:#D4AF37;font-size:24px;font-weight:300;margin:0">ENDAW</h1>
  </div>
  <div style="padding:32px">
    <h2 style="font-weight:400;font-size:20px;margin-bottom:8px">課程報名通知</h2>
    <p style="color:#555;line-height:1.7">親愛的 <strong>{{attendeeName}}</strong>，</p>
    <p style="color:#555;line-height:1.7">
      您已由 <strong>{{ordererName}}</strong> 完成以下課程的報名，期待在課程中見到您！
    </p>

    <div style="background:#f5f5f5;border-radius:8px;padding:20px;margin:24px 0">
      <table style="width:100%;border-collapse:collapse;font-size:14px">
        <tr><td style="color:#888;padding:6px 0;width:100px">課程</td><td><strong>{{title}}</strong></td></tr>
        <tr><td style="color:#888;padding:6px 0">訂單編號</td><td><code style="background:#e8e8e8;padding:2px 6px;border-radius:4px">{{orderNumber}}</code></td></tr>
      </table>
    </div>

    <p style="color:#888;font-size:13px;line-height:1.7">
      如有任何問題，請聯繫訂購人 <strong>{{ordererName}}</strong>（{{ordererEmail}}）。<br/>
      感謝您選擇 ENDAW！
    </p>
  </div>
  <div style="background:#f5f5f5;padding:16px 32px;text-align:center;font-size:12px;color:#aaa">
    © ENDAW · 此為系統自動發送，請勿直接回覆
  </div>
</div>`,
  },
};

// ─── Template rendering ────────────────────────────────────────────────────────

function render(template: string, vars: Record<string, string>): string {
  let result = template;
  // Replace {{variable}} placeholders
  for (const [key, value] of Object.entries(vars)) {
    result = result.replaceAll(`{{${key}}}`, () => value ?? '');
  }
  // Remove unused {{#if ...}}...{{/if}} blocks (simple — not nested)
  result = result.replace(/{{#if \w+}}[\s\S]*?{{\/if}}/g, '');
  return result;
}

function renderWithConditionals(template: string, vars: Record<string, string>): string {
  // Process {{#if key}}content{{/if}} blocks first
  const result = template.replace(/{{#if (\w+)}}([\s\S]*?){{\/if}}/g, (_, key, content) => {
    return vars[key] ? content : '';
  });
  return render(result, vars);
}

/** 內文用：除了我們自己組好的 HTML，每個值都先轉義。主旨是純文字，不用。 */
function escapeVars(vars: Record<string, string>, htmlKeys: string[] = []): Record<string, string> {
  return Object.fromEntries(
    Object.entries(vars).map(([key, value]) => [key, htmlKeys.includes(key) ? value : escapeHtml(value)])
  );
}

// ─── Template loader (auto-seeds defaults) ────────────────────────────────────

async function getTemplate(type: EmailTemplateType) {
  const existing = await prisma.emailTemplate.findUnique({ where: { type } });
  if (existing) return existing;

  // 第一次用到時放進預設範本；同時有兩張訂單在寄也只會放一份
  const def = DEFAULT_TEMPLATES[type];
  await prisma.emailTemplate.createMany({
    data: [{ type, subject: def.subject, body: def.body }],
    skipDuplicates: true,
  });
  return prisma.emailTemplate.findUniqueOrThrow({ where: { type } });
}

// ─── Log helper ───────────────────────────────────────────────────────────────

async function log(params: {
  orderId?: string;
  toEmail: string;
  toName?: string;
  subject: string;
  templateType: EmailTemplateType;
  status: 'SENT' | 'FAILED';
  error?: string;
}) {
  try {
    await prisma.emailLog.create({
      data: { ...params, sentAt: params.status === 'SENT' ? new Date() : null },
    });
  } catch (err: unknown) {
    console.error('[Email] log failed:', params.orderId, params.status, err instanceof Error ? err.message : err);
  }
}

// ─── Send one mail ────────────────────────────────────────────────────────────

/** 寄一封、記一筆。不會丟出錯誤，所以一封寄不出去不影響其他人。 */
async function deliver(params: {
  orderId: string;
  type: EmailTemplateType;
  to: string;
  toName: string;
  vars: Record<string, string>;
  htmlKeys?: string[];
  /** 過了這個時間就不寄了，只留紀錄 */
  deadline: number;
}) {
  const { type, vars } = params;
  let subject = renderWithConditionals(DEFAULT_TEMPLATES[type].subject, vars);
  let error: string | undefined;

  try {
    const template = await getTemplate(type);
    subject = renderWithConditionals(template.subject, vars);
    const html = renderWithConditionals(template.body, escapeVars(vars, params.htmlKeys));

    const transporter = getMailer();
    if (!transporter) throw new Error(MAIL_NOT_CONFIGURED);
    if (Date.now() > params.deadline) throw new Error('信箱服務太久沒有反應，這一封沒有寄');
    await transporter.sendMail({
      from: `"ENDAW" <${process.env.GMAIL_USER}>`,
      to: params.to,
      subject,
      html,
    });
  } catch (err: unknown) {
    error = err instanceof Error ? err.message : String(err);
    console.error('[Email] failed:', type, params.orderId, error);
  }

  await log({
    orderId: params.orderId,
    toEmail: params.to,
    toName: params.toName,
    subject,
    templateType: type,
    status: error === undefined ? 'SENT' : 'FAILED',
    error,
  });
}

// ─── Order payload type ────────────────────────────────────────────────────────

interface OrderEmailPayload {
  orderId: string;
  orderNumber: string;
  title: string;            // workshop/course name
  totalAmount: number;
  quantity: number;
  orderMode: string;        // "B2C" | "B2B"
  companyName?: string | null;
  ordererName: string;
  ordererEmail: string;
  attendees: Array<{ name: string; email?: string | null }>;
}

// ─── Send orderer confirmation ────────────────────────────────────────────────

async function sendOrdererConfirmation(payload: OrderEmailPayload, deadline: number) {
  // Build attendee list HTML
  const attendeeListHtml = payload.attendees
    .map(
      (a, i) =>
        `<div style="padding:10px 16px;border-bottom:1px solid #e0e0e0;font-size:13px;background:${i % 2 === 0 ? '#fff' : '#fafafa'}">
          <strong>${i + 1}. ${escapeHtml(a.name)}</strong>${a.email ? `<span style="color:#888;margin-left:8px">${escapeHtml(a.email)}</span>` : ''}
        </div>`
    )
    .join('');

  const vars: Record<string, string> = {
    ordererName: payload.ordererName,
    orderNumber: payload.orderNumber,
    title: payload.title,
    totalAmount: payload.totalAmount.toLocaleString('zh-TW'),
    quantity: String(payload.quantity),
    orderMode: payload.orderMode === 'B2B' ? '企業購買' : '個人購買',
    companyName: payload.companyName ?? '',
    attendeeList: attendeeListHtml,
  };

  await deliver({
    orderId: payload.orderId,
    type: EmailTemplateType.ORDER_CONFIRMATION_ORDERER,
    to: payload.ordererEmail,
    toName: payload.ordererName,
    vars,
    htmlKeys: ['attendeeList'],
    deadline,
  });
}

// ─── Send attendee confirmation ───────────────────────────────────────────────

/** 一次寄幾封：人多時不會排太久，也不會同時開太多連線 */
const ATTENDEE_BATCH = 5;

async function sendAttendeeConfirmations(payload: OrderEmailPayload, deadline: number) {
  const attendees = payload.attendees.filter((a) => a.email && a.email !== payload.ordererEmail);

  for (let i = 0; i < attendees.length; i += ATTENDEE_BATCH) {
    await Promise.all(
      attendees.slice(i, i + ATTENDEE_BATCH).map((attendee) =>
        deliver({
          orderId: payload.orderId,
          type: EmailTemplateType.ORDER_CONFIRMATION_ATTENDEE,
          to: attendee.email!,
          toName: attendee.name,
          deadline,
          vars: {
            attendeeName: attendee.name,
            ordererName: payload.ordererName,
            ordererEmail: payload.ordererEmail,
            orderNumber: payload.orderNumber,
            title: payload.title,
          },
        })
      )
    );
  }
}

// ─── 付款完成後的確認信 ───────────────────────────────────────────────────────

async function loadPayload(orderId: string): Promise<OrderEmailPayload> {
  const order = await prisma.order.findUniqueOrThrow({
    where: { id: orderId },
    include: {
      customer: true,
      attendees: { orderBy: { sortOrder: 'asc' } },
    },
  });

  // 課程名稱跟客人在結帳頁看到的一樣
  let title = '課程';
  if (order.musicPackageId) {
    const pkg = await prisma.musicPackage.findUnique({
      where: { id: order.musicPackageId },
      select: { name: true, level: { select: { name: true, instrument: { select: { name: true } } } } },
    });
    if (pkg) title = `${pkg.level.instrument.name} ${pkg.level.name} — ${pkg.name}`;
  } else if (order.workshopId) {
    const content = await prisma.content.findUnique({
      where: { id: order.workshopId },
      select: { title: true },
    });
    if (content) title = content.title;
  }

  return {
    orderId: order.id,
    orderNumber: order.orderNumber,
    title,
    totalAmount: order.totalAmount,
    quantity: order.quantity,
    orderMode: order.orderMode ?? 'B2C',
    companyName: order.companyName,
    ordererName: ordererName(order),
    ordererEmail: order.customer.email,
    attendees: order.attendees.map((a) => ({ name: a.name, email: a.email })),
  };
}

/** 寄給訂購人和每一位參加人。不會丟出錯誤；寄不出去的在後台的寄信紀錄看得到。 */
export async function sendPaidOrderEmails(orderId: string) {
  let payload: OrderEmailPayload;
  try {
    payload = await loadPayload(orderId);
  } catch (err: unknown) {
    const error = err instanceof Error ? err.message : String(err);
    console.error('[Email] order not loaded:', orderId, error);
    await log({
      orderId,
      toEmail: '（讀不到訂單，還不知道要寄給誰）',
      subject: '報名確認通知',
      templateType: EmailTemplateType.ORDER_CONFIRMATION_ORDERER,
      status: 'FAILED',
      error,
    });
    return;
  }
  // 呼叫的地方最多跑 60 秒：留時間把沒寄到的也記下來
  const deadline = Date.now() + 35_000;
  await Promise.all([sendOrdererConfirmation(payload, deadline), sendAttendeeConfirmations(payload, deadline)]);
}
