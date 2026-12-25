/**
 * 每一支介面、每一種動作，誰可以用。
 * 新增介面時要在這裡登記，不然 routes.test.mjs 會失敗。
 *
 * ADMIN 的每一列：[動作, 網址, 送出的內容]；用 resetData() 的虛構資料，真的登入時要成功。
 */
import { PNG } from './helpers.mjs';

const workshopBody = {
  title: '新工作坊', description: '<p>內容</p>', coverImage: '/logo/endaw.png', price: 500,
  tags: [], status: 'DRAFT', metadata: {},
};
const instrumentBody = {
  name: '新樂器', coverImage: '', description: '', status: 'DRAFT', levels: [], faqs: [],
};
const contentBody = {
  title: '新內容', description: '內容', coverImage: 'https://example.test/a.png', price: 100,
  tags: [], contentType: 'WORKSHOP', publishStatus: 'DRAFT', workshop: { location: '教室' },
};

export const ADMIN = [
  ['GET', '/api/admin/db-status'],
  ['GET', '/api/admin/announcements'],
  ['POST', '/api/admin/announcements', { month: '2027-02', instrumentIds: [], schedule: [], announcements: ['新'] }],
  ['DELETE', '/api/admin/announcements/ann-1'],

  ['GET', '/api/bff/v1/admin/orders'],
  ['GET', '/api/bff/v1/admin/orders?id=ord-1'],
  ['PATCH', '/api/bff/v1/admin/orders?id=ord-1', { status: 'PROCESSING', paymentStatus: 'COMPLETED' }],

  ['GET', '/api/bff/v1/admin/enrollments'],
  ['POST', '/api/bff/v1/admin/enrollments', { orderId: 'ord-2', customerId: 'cus-1', packageId: 'pkg-open-inst-1', startDate: '2027-01-01' }],
  ['PATCH', '/api/bff/v1/admin/enrollments', { id: 'enr-1', status: 'SUSPENDED' }],
  ['DELETE', '/api/bff/v1/admin/enrollments?id=enr-1'],

  ['GET', '/api/bff/v1/admin/products'],
  ['POST', '/api/bff/v1/admin/products', { name: '新商品', slug: 'new-product', price: 100 }],
  ['PUT', '/api/bff/v1/admin/products', { id: 'prod-1', price: 1 }],
  ['DELETE', '/api/bff/v1/admin/products?id=prod-2'],

  ['GET', '/api/bff/v1/admin/inventory'],
  ['POST', '/api/bff/v1/admin/inventory', { productId: 'prod-1', amount: 5, type: 'INBOUND' }],

  ['GET', '/api/bff/v1/admin/workshops'],
  ['POST', '/api/bff/v1/admin/workshops', workshopBody],
  ['PUT', '/api/bff/v1/admin/workshops', { id: 'ws-draft', ...workshopBody }],
  ['PATCH', '/api/bff/v1/admin/workshops', { id: 'ws-draft', status: 'ARCHIVED' }],
  ['DELETE', '/api/bff/v1/admin/workshops?id=ws-delete'],

  ['GET', '/api/bff/v1/admin/music'],
  ['POST', '/api/bff/v1/admin/music', { ...instrumentBody, nameEn: 'new-inst' }],
  ['PATCH', '/api/bff/v1/admin/music', { id: 'inst-2', status: 'ARCHIVED' }],
  ['PUT', '/api/bff/v1/admin/music', { id: 'inst-2', ...instrumentBody, nameEn: 'inst-2' }],
  ['DELETE', '/api/bff/v1/admin/music?id=inst-2'],

  ['GET', '/api/bff/v1/admin/content/ws-draft/fields'],
  ['POST', '/api/bff/v1/admin/content/ws-draft/fields', { label: '新欄位', type: 'TEXT' }],
  ['PUT', '/api/bff/v1/admin/content/ws-draft/fields?fieldId=field-1', { label: '改過' }],
  ['DELETE', '/api/bff/v1/admin/content/ws-draft/fields?fieldId=field-1'],

  ['GET', '/api/bff/v1/admin/email-logs'],
  ['GET', '/api/bff/v1/admin/email-templates'],
  ['PUT', '/api/bff/v1/admin/email-templates?type=ORDER_CONFIRMATION_ORDERER', { subject: '主旨', body: '內文' }],

  ['POST', '/api/content', contentBody],
  ['PUT', '/api/content', { id: 'ws-draft', title: '改過' }],
  ['PATCH', '/api/content?id=ws-draft&action=setStatus', { status: 'DRAFT' }],
  ['DELETE', '/api/content?id=ws-delete-2'],
  ['POST', '/api/bff/v1/content', contentBody],
  // 沒設定 Supabase 時，登入的人會拿到「還沒設定」（503），不是「沒有權限」
  ['POST', '/api/upload', () => { const f = new FormData(); f.append('file', new Blob([PNG], { type: 'image/png' }), 'a.png'); return f; }, 503],
];

/** 不用登入就能用的：檔案 → 動作 */
export const PUBLIC = {
  'admin/login': ['POST'],
  'admin/logout': ['POST'],
  'content': ['GET'],
  'bff/v1/content': ['GET'],
  'bff/v1/music': ['GET'],
  'bff/v1/music-packages/[id]/fields': ['GET'],
  'bff/v1/products': ['GET'],
  'bff/v1/workshops': ['GET'],
  'bff/v1/workshops/[id]/fields': ['GET'],
  'bff/v1/orders/music': ['POST'],
  'bff/v1/orders/workshop': ['POST'],
  'payments/ecpay/create': ['POST'],
  'payments/ecpay/query': ['POST'],
  'payments/ecpay/callback': ['POST'],
};
