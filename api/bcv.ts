import type { VercelRequest, VercelResponse } from '@vercel/node';

const UPSTREAM_TIMEOUT_MS = 5000;
const MAX_REASONABLE_BCV_RATE = 1_000_000;

function isValidIsoDate(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 40 && !Number.isNaN(Date.parse(value));
}

/**
 * Serverless endpoint that fetches the official Banco Central de Venezuela (BCV) USD rate.
 * Cached on Vercel Edge Network for 15 minutes (`s-maxage=900`), refreshed across all visitors.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  try {
    const response = await fetch('https://ve.dolarapi.com/v1/dolares/oficial', {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'ValenShop-BCV-Sync/1.0',
      },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });

    if (!response.ok) {
      return res.status(502).json({
        ok: false,
        error: `Upstream BCV API responded with ${response.status}`,
      });
    }

    const data = (await response.json()) as {
      promedio?: number;
      fechaActualizacion?: string;
      nombre?: string;
    };

    const rate = Number(data?.promedio);
    if (!Number.isFinite(rate) || rate <= 0 || rate > MAX_REASONABLE_BCV_RATE) {
      return res.status(502).json({
        ok: false,
        error: 'Invalid BCV rate returned by upstream API',
      });
    }

    res.setHeader('Cache-Control', 'public, s-maxage=900, stale-while-revalidate=3600');
    return res.status(200).json({
      ok: true,
      rate: Number(rate.toFixed(4)),
      updatedAt: isValidIsoDate(data.fechaActualizacion)
        ? data.fechaActualizacion
        : new Date().toISOString(),
      source: 'BCV Oficial',
    });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'BCV fetch failed',
    });
  }
}
