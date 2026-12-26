# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

ENDAW landing page — a music education platform built with Next.js 16 (App Router), TypeScript, and PostgreSQL/Prisma. Supports two content types: workshops and music lessons, with an admin CMS panel.

## Commands

```bash
pnpm install          # Install dependencies (runs prisma generate via postinstall)
pnpm dev              # Start dev server (http://localhost:3000)
pnpm build            # Production build (prisma generate && next build)
pnpm lint             # ESLint
pnpm start            # Start production server
```

**Database:**
```bash
npx prisma generate   # Regenerate Prisma client after schema changes
npx prisma migrate dev # Create/apply migrations in development
npx prisma db push    # Push schema to DB without migration (prototyping)
```

**Tests**（`node --test`，會清空資料庫，只准用本機、名稱以 `endaw_` 開頭的；步驟在 README）：
```bash
pnpm build && pnpm test
```

## Architecture

The codebase follows **Clean Architecture** with a repository pattern:

- **`src/domain/models/`** — Domain entities (Content)
- **`src/application/use-cases/`** — Business logic (ContentUseCases)
- **`src/infrastructure/repositories/`** — Data access implementations behind `IContentRepository` interface
- **`src/infrastructure/RepositoryFactory.ts`** — Selects repository at runtime: client-side always uses `WebContentRepository` (API calls); server-side uses `PrismaContentRepository` if DB is available, falls back to `InMemoryContentRepository`

### Key Layers

**API routes** (`src/app/api/`): RESTful CRUD at `/api/content` (GET/POST/PUT/PATCH/DELETE). File upload at `/api/upload`. Write operations require cookie-based auth.

**Auth**（後台登入）：
- 登入頁 `/internal-access`，送到 `POST /api/admin/login`。密碼只在伺服器比對，唯一來源是環境變數 `ADMIN_PASSWORD`（至少 16 個字）；沒設定或太短，後台整個關著（登入回 503）。
- 登入成功發 `endaw_admin`：有簽章、12 小時過期、HttpOnly、SameSite=Lax、正式環境 Secure。簽章的鑰匙從密碼推導，換密碼等於所有人登出。`endaw_admin_hint` 只給畫面決定要不要顯示後台入口，不代表權限。簽和驗都在 `src/lib/admin-session.ts`。
- 同一來源 15 分鐘最多試 5 次（`src/lib/ratelimit.ts`）。
- 兩道檢查：`src/proxy.ts` 先擋 `/admin` 和後台介面；每一支後台介面的第一行再叫 `requireAdmin`（`src/lib/auth-server.ts`），沒登入回 401，改資料但來源不是自己的網站回 403。新增介面要在 `tests/endpoints.mjs` 登記，不然測試會失敗。

**Proxy** (`src/proxy.ts`): 上面的後台檢查，加上 `/contact` 的次數限制（同一來源 10 分鐘 5 次）和來源檢查。

**Payment** (`src/app/api/payments/ecpay/`): 付款狀態只看綠界送到 `callback` 的通知。同一筆付款只有一則通知能把它變成已付，也只有那一則會寄確認信；信用 `after()` 在回應之後寄，每個收件人在 `EmailLog` 留一筆。綠界的時間是台灣時間，用 `parseECPayDate` 讀；畫面上的時間用 `src/lib/datetime.ts`。報名和付款的次數限制在 `src/lib/checkout-limit.ts`。

**Contact form** (`src/app/contact/action.ts`): Server Action with multi-layer spam protection — honeypot field, Shannon entropy check, keyword blacklist, daily quota (100/day). Sends email via Nodemailer/Gmail SMTP.

**State management**: React Context via `ContentProvider` — manages content service instance, DB connection status, and content refresh.

## Styling

Tailwind CSS v4 with Shadcn UI (New York style). Black & white theme with gold accent (`#D4AF37`). Path alias: `@/*` → `src/*`.

## Environment Variables

```
DATABASE_URL                      # PostgreSQL connection string
NEXT_PUBLIC_DATABASE_URL          # Client-side DB availability check
UPSTASH_REDIS_KV_REST_API_URL    # Rate limiting
UPSTASH_REDIS_KV_REST_API_TOKEN  # Rate limiting
ADMIN_PASSWORD                    # 後台密碼，至少 16 個字
GMAIL_USER                        # Contact form / order confirmation sender
GMAIL_APP_PASSWORD                # Gmail app-specific password
CONTACT_RECEIVER_EMAIL            # Contact form recipient
```

## Database Schema

PostgreSQL via Prisma. Three models: `Content` (base with type/status enums), `Workshop` (1:1 with Content), `MusicMetadata` (1:1 with Content). Schema at `prisma/schema.prisma`. Content types: `WORKSHOP | MUSIC`. Publish statuses: `DRAFT | PUBLISHED | ARCHIVED`.
