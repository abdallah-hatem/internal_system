# S&F v2 Remake — Spec & Website CMS API Contract

Date: 2026-12-17
Branch: `v2` (worktree `../internal_system_v2`)

## 1. Goals & Scope

- **Keep** the hardened NestJS 11 + Prisma 6 + PostgreSQL accounting, cycle, FIFO inventory, sales, partner account, and settlement engine (`apps/api`) and all live production data.
- **Remove** `apps/storefront` completely (no shop login portal, cart, hold sweeps, or order requests).
- **Add** `packages/shared` (`@sf/shared`) for shared Zod schemas, API envelope/types, pure money/phone formatters, and design tokens.
- **Remake `apps/web`** (Office Dashboard) with a completely new design system (Light + Dark, EN + AR RTL) plus a **Website CMS** section.
- **Build `apps/site`** (B2B Public Website) — fast, edge-cached, Arabic-first + English product showcase controlled 100% from the Office Dashboard, with toggleable wholesale pricing, WhatsApp order links, and a B2B Inquiry/Quote form.
- **Host on VPS** (Coolify + Docker + Traefik + PostgreSQL 18 + Cloudflare CDN + R2 storage & verified nightly backups).

## 2. Website CMS API Contract (`apps/api/src/modules/website/`)

All schemas live once in `packages/shared/src/website.ts`.

### Public Read & Lead Endpoints (no auth, no `Set-Cookie` headers — edge-cacheable)

| Method | Path | Response (`{ data }`) | Notes |
|---|---|---|---|
| `GET` | `/api/v1/public/website/config` | `SiteSettings` | Brand copy (EN/AR), hero media, WhatsApp/phone, global price toggle, maintenance flag. `Cache-Control: public, s-maxage=300, stale-while-revalidate=600`. |
| `GET` | `/api/v1/public/website/categories` | `PublicCategory[]` | Only categories with ≥ 1 published active product, sorted by `sortOrder`. |
| `GET` | `/api/v1/public/website/products` | `PaginatedResponse<PublicProduct>` | Query: `categoryId`, `search`, `featured`, `page`, `pageSize`. Returns only `status = ACTIVE && publishedOnWebsite = true`. Never exposes landed cost, batches, or exact unit count (only `IN_STOCK` / `LOW_STOCK` / `OUT_OF_STOCK`). |
| `GET` | `/api/v1/public/website/products/:id` | `PublicProduct` | 404 if unpublished or inactive. |
| `POST` | `/api/v1/public/website/inquiries` | `{ id, createdAt }` | Body: `CreateWebsiteInquiry` (Zod-validated, rate-limited). Saves inquiry and pushes Arabic notification to active core partners. |

### Office Dashboard Management Endpoints (`CORE_PARTNER` role required)

| Method | Path | Body / Response | Notes |
|---|---|---|---|
| `GET` | `/api/v1/website/settings` | `SiteSettings` | Reads singleton settings (auto-seeds defaults if absent). |
| `PUT` | `/api/v1/website/settings` | `SiteSettings` | Updates settings, logs audit entry, triggers Cloudflare cache purge (when configured). |
| `PUT` | `/api/v1/website/products/:id` | `UpdateProductWebsite` | Sets publish flag, featured flag, sort order, badges (EN/AR), price visibility override (`INHERIT | SHOW | HIDE`), gallery URLs. |
| `GET` | `/api/v1/website/inquiries` | `PaginatedResponse<WebsiteInquiry>` | Filter by `status`, search by shop/phone. |
| `PATCH` | `/api/v1/website/inquiries/:id` | `{ status, note? }` | Marks inquiry `CONTACTED`, `CONVERTED`, or `ARCHIVED`. |

## 3. Data Model Additions (Additive Migration)

1. `site_settings` (singleton table: `id = 'default'`, brand/hero/contact/toggles, `updated_at`, `updated_by_id`).
2. Columns on `products` (additive, safe defaults):
   - `published_on_website Boolean @default(false)`
   - `website_featured Boolean @default(false)`
   - `website_sort_order Int @default(0)`
   - `website_badge_en String?`
   - `website_badge_ar String?`
   - `website_price_visibility String @default("INHERIT")` (`INHERIT | SHOW | HIDE`)
   - `website_gallery_urls Json @default("[]")`
3. `website_inquiries` (`id`, `shop_name`, `contact_name`, `phone`, `city`, `product_id?`, `message`, `status`, `note?`, `created_at`, `updated_at`).

## 4. Design Gate

No screens in `apps/web` or `apps/site` are built until the owner picks a visual direction from the 3 mockups (or a mix with external AI inspiration) and locks tokens into `docs/DESIGN.md`.
