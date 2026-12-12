import { msUntilNextBcvWindow } from '../domain/money';

export { msUntilNextBcvWindow };

export interface BcvRateResult {
  rate: number;
  updatedAt: string;
  source: string;
}

/**
 * Fetches the official Banco Central de Venezuela (BCV) USD rate.
 * Uses Vercel's Edge-cached `/api/bcv` endpoint (no cache-busting query string!)
 * and seamlessly falls back to `ve.dolarapi.com` in local dev.
 */
export async function fetchOfficialBcvRate(): Promise<BcvRateResult | null> {
  // 1. Try our own Edge-cached Vercel API endpoint first
  try {
    const res = await fetch('/api/bcv', {
      headers: { Accept: 'application/json' },
    });
    if (res.ok) {
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const data = (await res.json()) as {
          ok?: boolean;
          rate?: number;
          updatedAt?: string;
          source?: string;
        };
        if (data.ok && typeof data.rate === 'number' && data.rate > 0) {
          return {
            rate: Number(data.rate.toFixed(4)),
            updatedAt: data.updatedAt || new Date().toISOString(),
            source: data.source || 'BCV Oficial',
          };
        }
      }
    }
  } catch {
    // Fallback below
  }

  // 2. Direct official BCV public JSON mirror (used in local dev or fallback)
  try {
    const res = await fetch('https://ve.dolarapi.com/v1/dolares/oficial', {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      promedio?: number;
      fechaActualizacion?: string;
    };
    if (typeof data.promedio === 'number' && data.promedio > 0) {
      return {
        rate: Number(data.promedio.toFixed(4)),
        updatedAt: data.fechaActualizacion || new Date().toISOString(),
        source: 'BCV Oficial',
      };
    }
  } catch {
    return null;
  }

  return null;
}
