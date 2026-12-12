/**
 * Pure security policy and media/contact validation for Valen Shop.
 * Zero browser or Vite `import.meta.env` coupling so it runs identically
 * in Vite production builds and Node native tests (`node --test`).
 */

export interface SecurityEnvInput {
  VITE_OFFICIAL_WHATSAPP_NUMBER?: string;
  VITE_ALLOWED_WHATSAPP_NUMBERS?: string;
  VITE_OFFICIAL_INSTAGRAM?: string;
  VITE_OFFICIAL_TIKTOK?: string;
  VITE_ADMIN_PATH?: string;
  VITE_ADMIN_DEVICE_KEY?: string;
  VITE_DISABLE_ADMIN_PANEL?: string | boolean;
  VITE_ADMIN_ONLY_SITE?: string | boolean;
  PROD?: boolean;
}

export interface SecurityPolicy {
  readonly officialWhatsappNumber: string;
  readonly allowedWhatsappNumbers: readonly string[];
  readonly officialInstagramHandle: string;
  readonly officialTiktokHandle: string;
  readonly adminSecretPath: string;
  readonly adminDeviceKey: string;
  readonly disableAdminPanel: boolean;
  readonly adminOnlySite: boolean;
  readonly isProduction: boolean;
  readonly maxAdminLoginAttempts: number;
  readonly adminLockoutMs: number;
}

export const AUTHORIZED_ADMIN_EMAILS = Object.freeze([
  'varmvalen2003@gmail.com',
  'lubenrpg@gmail.com',
  'musabqto2003@gmail.com',
] as const);

export function isAuthorizedAdminEmail(email: string | null | undefined): boolean {
  if (!email || typeof email !== 'string') return false;
  const clean = email.trim().toLowerCase();
  return (AUTHORIZED_ADMIN_EMAILS as readonly string[]).includes(clean);
}

export function normalizeVePhone(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.startsWith('0') && digits.length === 11) {
    return `58${digits.slice(1)}`;
  }
  return digits;
}

export function sanitizeHandle(raw: string | undefined, fallback: string): string {
  const clean = String(raw || '').trim().replace(/^@/, '');
  return /^[a-zA-Z0-9._]{2,30}$/.test(clean) ? `@${clean}` : fallback;
}

export function createSecurityPolicy(env: SecurityEnvInput = {}): SecurityPolicy {
  const primaryWhatsapp = normalizeVePhone(env.VITE_OFFICIAL_WHATSAPP_NUMBER || '584120487851');
  const safePrimary = /^58\d{10}$/.test(primaryWhatsapp) ? primaryWhatsapp : '584120487851';

  const parsedAllowlist = String(
    env.VITE_ALLOWED_WHATSAPP_NUMBERS || `${safePrimary},584120557854`
  )
    .split(',')
    .map((n) => normalizeVePhone(n))
    .filter((n) => /^58\d{10}$/.test(n));

  const normalizedAdminPath = (() => {
    const raw = String(env.VITE_ADMIN_PATH || '/gestion-valen-privada').trim();
    const prefixed = raw.startsWith('/') ? raw : `/${raw}`;
    // Never allow predictable /admin path or empty root
    if (prefixed === '/' || prefixed.toLowerCase() === '/admin') {
      return '/gestion-valen-privada';
    }
    return prefixed;
  })();

  const disableAdminPanel =
    env.VITE_DISABLE_ADMIN_PANEL === true ||
    String(env.VITE_DISABLE_ADMIN_PANEL || '').toLowerCase() === 'true';

  const adminOnlySite =
    !disableAdminPanel &&
    (env.VITE_ADMIN_ONLY_SITE === true ||
      String(env.VITE_ADMIN_ONLY_SITE || '').toLowerCase() === 'true');

  return Object.freeze({
    officialWhatsappNumber: safePrimary,
    allowedWhatsappNumbers: Object.freeze(Array.from(new Set([safePrimary, ...parsedAllowlist]))),
    officialInstagramHandle: sanitizeHandle(env.VITE_OFFICIAL_INSTAGRAM, '@valen.shop.vzla'),
    officialTiktokHandle: sanitizeHandle(env.VITE_OFFICIAL_TIKTOK, '@valen.shop.vzla'),
    adminSecretPath: normalizedAdminPath,
    adminDeviceKey: String(env.VITE_ADMIN_DEVICE_KEY || '').trim(),
    disableAdminPanel,
    adminOnlySite,
    isProduction: Boolean(env.PROD),
    maxAdminLoginAttempts: 5,
    adminLockoutMs: 5 * 60 * 1000,
  });
}

/**
 * Guarantees that any WhatsApp checkout or support URL ALWAYS resolves to an
 * allowlisted official Valen Shop phone number, blocking redirect hijacking.
 */
export function resolveVerifiedWhatsappNumberWithPolicy(
  candidate: string | undefined,
  policy: Pick<SecurityPolicy, 'officialWhatsappNumber' | 'allowedWhatsappNumbers'>
): string {
  if (candidate) {
    const normalized = normalizeVePhone(candidate);
    if (policy.allowedWhatsappNumbers.includes(normalized)) {
      return normalized;
    }
  }
  return policy.officialWhatsappNumber;
}

/**
 * Validates product/brand media URLs aligned with `firestore.rules`:
 * - Safe static paths under `/stock/`, `/images/`, `/thumbs/` (no `..` traversal, bounded length)
 * - Read-only Telegram proxy `/api/tg-file?id=...`
 * - Compressed raster data URLs (`jpeg`, `jpg`, `png`, `webp` only — blocks `svg+xml`)
 * - Strictly `https://` remote URLs (blocks `http:`, `javascript:`, `data:text/html`, etc.)
 */
export function isSafeMediaUrl(url: string): boolean {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed || trimmed.length > 450_000) return false;

  if (
    trimmed.startsWith('/stock/') ||
    trimmed.startsWith('/images/') ||
    trimmed.startsWith('/thumbs/')
  ) {
    if (trimmed.length > 300 || trimmed.includes('..') || trimmed.includes('\\')) return false;
    return /^\/(stock|images|thumbs)\/[A-Za-z0-9._/-]+$/.test(trimmed);
  }

  if (trimmed.startsWith('/api/tg-file?id=')) {
    return /^\/api\/tg-file\?id=[A-Za-z0-9_-]{16,180}(&sig=[A-Za-z0-9_-]{16,64})?$/.test(trimmed);
  }

  if (/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return true;
  }

  if (trimmed.length > 2048) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function formatWhatsappDisplay(digits: string): string {
  const clean = normalizeVePhone(digits);
  if (clean.length === 12 && clean.startsWith('58')) {
    return `+58 ${clean.slice(2, 5)}-${clean.slice(5)}`;
  }
  return clean ? `+${clean}` : '';
}
