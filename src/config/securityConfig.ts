import {
  createSecurityPolicy,
  formatWhatsappDisplay,
  isSafeMediaUrl,
  resolveVerifiedWhatsappNumberWithPolicy,
} from '../domain/securityPolicy';

export { formatWhatsappDisplay, isSafeMediaUrl };

const viteEnv = (import.meta.env ?? {}) as Record<string, string | boolean | undefined>;

export const SECURITY_CONFIG = createSecurityPolicy({
  VITE_OFFICIAL_WHATSAPP_NUMBER: viteEnv.VITE_OFFICIAL_WHATSAPP_NUMBER as string | undefined,
  VITE_ALLOWED_WHATSAPP_NUMBERS: viteEnv.VITE_ALLOWED_WHATSAPP_NUMBERS as string | undefined,
  VITE_OFFICIAL_INSTAGRAM: viteEnv.VITE_OFFICIAL_INSTAGRAM as string | undefined,
  VITE_OFFICIAL_TIKTOK: viteEnv.VITE_OFFICIAL_TIKTOK as string | undefined,
  VITE_ADMIN_PATH: viteEnv.VITE_ADMIN_PATH as string | undefined,
  VITE_ADMIN_DEVICE_KEY: viteEnv.VITE_ADMIN_DEVICE_KEY as string | undefined,
  VITE_DISABLE_ADMIN_PANEL: viteEnv.VITE_DISABLE_ADMIN_PANEL,
  VITE_ADMIN_ONLY_SITE: viteEnv.VITE_ADMIN_ONLY_SITE,
  PROD: Boolean(viteEnv.PROD),
});

const DEVICE_AUTH_STORAGE_KEY = 'valen_shop_authorized_device_v1';

/**
 * Checks if this browser/device is authorized when VITE_ADMIN_DEVICE_KEY is configured.
 * Owner authorizes their own phone/PC once via ?device_key=<secret> on the private admin route.
 */
export function isAuthorizedAdminDevice(): boolean {
  if (!SECURITY_CONFIG.adminDeviceKey) return true;
  try {
    const params = new URLSearchParams(window.location.search);
    const provided = params.get('device_key');
    if (provided && provided === SECURITY_CONFIG.adminDeviceKey) {
      localStorage.setItem(DEVICE_AUTH_STORAGE_KEY, SECURITY_CONFIG.adminDeviceKey);
      const cleanUrl = window.location.pathname;
      window.history.replaceState({}, '', cleanUrl);
      return true;
    }
    return localStorage.getItem(DEVICE_AUTH_STORAGE_KEY) === SECURITY_CONFIG.adminDeviceKey;
  } catch {
    return false;
  }
}

export function resolveVerifiedWhatsappNumber(candidate?: string): string {
  return resolveVerifiedWhatsappNumberWithPolicy(candidate, SECURITY_CONFIG);
}
