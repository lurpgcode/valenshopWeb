# Valen Shop — Domain Glossary (`GLOSSARY.md`)

Ubiquitous language for Valen Shop (`Musa.web`). Code, tests, and architecture reviews use these exact terms.

| Term | Spanish UI Term | Definition & Invariants |
|---|---|---|
| **Catalog** | *Catálogo* | Collection of `Product` entries visible to shoppers (`active === true` on public storefront; all entries in Admin). |
| **Product** | *Producto* | Sellable item with `basePrice` (USD at BCV rate), optional `wholesalePrice` (*precio al mayor*), media gallery, and ≥ 1 `Variant`. |
| **Variant** | *Presentación / Variante* | Concrete purchasable SKU/color/box option (`con caja` / `sin caja`, color, size) owning `stock` (`≥ 0`) and optional override `price`. |
| **BCV Rate** | *Tasa BCV* | Official Banco Central de Venezuela Bs/USD exchange rate, auto-synced at **9:05 AM VET (13:05 UTC)** and **1:10 PM VET (17:10 UTC)** via `/api/bcv` (fallback `ve.dolarapi.com`). |
| **Bs Reference** | *Referencia en Bs.* | Non-binding bolívar estimate (`totalUsd * bcvRate`) shown when `showBsReference` is true and `bcvRate > 0`. |
| **Verified Line** | *Línea Oficial Verificada* | Immutable allowlist of official Valen Shop WhatsApp Business numbers (`58XXXXXXXXXX`) from env config; every `wa.me` checkout/support link MUST resolve through it to prevent redirect hijacking. |
| **Access Mode** | *Modo de Acceso* | Storefront entry policy: `direct_catalog` (open catalog, no login) or `simple_pin` (gated by an active `InviteCode`, auto-unlocked via `?codigo=...`). |
| **Guest Profile** | *Perfil de Invitada* | Client's locally remembered `{ name, phone }` used to prefill WhatsApp checkout without creating an account. |
| **Cart** | *Carrito* | Device-local list of `{ productId, variantId, quantity }` clamped to available `Variant.stock`. |
| **Order** | *Pedido* | Immutable checkout snapshot (`OrderItemSnapshot[]`, `totalUsd`, delivery/payment, optional gift dedication) created with locked initial state `status = 'sent_whatsapp'` and `stockDeducted = false`. |
| **Stock Deduction** | *Descuento de Stock* | Idempotent admin action (`stockDeducted: false -> true`) that decrements `Variant.stock` (floored at `0`) once when payment is confirmed. |
| **Order Tracking** | *Guía de Envío* | Public, **zero-PII** lookup record at `orderTracking/{orderCode}` (e.g. `VALEN-1001`) exposing only `{ orderNumber, status, trackingCarrier, trackingCode, updatedAt }` for MRW/Zoom/Delivery lookup. |
| **Sync Mode** | *Modo Directo / Modo Borrador* | Per-channel Telegram ingestion state: `direct` publishes posts immediately to `products`; `draft` (*Modo Espera*) stages posts in a per-channel draft queue until flushed. |
| **Channel Command** | *Comando Auto-Borrable* | Slash command posted in a Telegram channel (`/pausar`, `/directo`, `/publicar`, `/actualizar`, `/reemplazar`, `/ocultar`, `/agotado`), auto-deleted from the channel immediately after processing. |
| **Safe Media URL** | *URL de Media Segura* | Media URL verified against the shared allowlist (`/stock/...`, `/images/...`, `/thumbs/...` without `..`, `/api/tg-file?id=...`, `https://...`, or base64 `jpeg\|jpg\|png\|webp`; blocks `javascript:`, `http:`, `data:image/svg+xml`, path traversal). |
| **Admin Device Key** | *Llave de Dispositivo* | One-time `?device_key=<secret>` browser authorization required on the private admin route (`adminSecretPath`, never `/admin`) when `VITE_ADMIN_DEVICE_KEY` is set. |
