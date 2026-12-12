import crypto from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';

const MAX_MEDIA_BYTES = 4_000_000; // Stay safely under Vercel's 4.5 MB response limit
const FETCH_TIMEOUT_MS = 8000;
const ALLOWED_PATH_RE = /^(photos|videos|thumbnails)\/[A-Za-z0-9._/-]+\.(jpg|jpeg|png|webp|mp4)$/i;

function computeFileSignature(fileId: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(fileId).digest('base64url').slice(0, 24);
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

/**
 * Hardened read-only media proxy for Telegram files synced by our 24/7 webhook.
 * - Strictly GET / HEAD only
 * - Optional/recommended HMAC signature check when TELEGRAM_WEBHOOK_SECRET is configured
 * - Strict file_path prefix & extension allowlist (photos/videos/thumbnails only)
 * - 4 MB size cap + upstream timeout + Range header pass-through for mobile video
 * - Keeps TELEGRAM_BOT_TOKEN 100% server-side
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) {
    return res.status(503).json({ error: 'Media proxy not configured' });
  }

  const rawId = typeof req.query.id === 'string' ? req.query.id.trim() : '';
  if (!/^[A-Za-z0-9_-]{16,180}$/.test(rawId)) {
    return res.status(400).json({ error: 'Invalid file id' });
  }

  // Enforce HMAC signature whenever TELEGRAM_WEBHOOK_SECRET is set (closes open-proxy abuse)
  const hmacSecret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  if (hmacSecret) {
    const providedSig = typeof req.query.sig === 'string' ? req.query.sig.trim() : '';
    const expectedSig = computeFileSignature(rawId, hmacSecret);
    if (!providedSig || !timingSafeStringEqual(providedSig, expectedSig)) {
      return res.status(403).json({ error: 'Invalid media signature' });
    }
  }

  try {
    const infoRes = await fetch(
      `https://api.telegram.org/bot${token}/getFile?file_id=${encodeURIComponent(rawId)}`,
      { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) }
    );
    const info = (await infoRes.json()) as {
      ok?: boolean;
      result?: { file_path?: string; file_size?: number };
    };

    const filePath = info?.result?.file_path;
    const fileSize = info?.result?.file_size ?? 0;

    if (
      !info?.ok ||
      !filePath ||
      filePath.includes('..') ||
      !ALLOWED_PATH_RE.test(filePath)
    ) {
      return res.status(404).json({ error: 'File not found or unsupported type' });
    }

    if (fileSize > MAX_MEDIA_BYTES) {
      return res.status(413).json({ error: 'Media exceeds serverless proxy size limit' });
    }

    const upstreamHeaders: Record<string, string> = {};
    if (typeof req.headers.range === 'string' && /^bytes=\d*-\d*$/.test(req.headers.range)) {
      upstreamHeaders.Range = req.headers.range;
    }

    const fileRes = await fetch(`https://api.telegram.org/file/bot${token}/${filePath}`, {
      headers: upstreamHeaders,
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });

    if (!fileRes.ok && fileRes.status !== 206) {
      return res.status(502).json({ error: 'Failed to fetch media' });
    }

    const lower = filePath.toLowerCase();
    let contentType = 'image/jpeg';
    if (lower.endsWith('.png')) contentType = 'image/png';
    else if (lower.endsWith('.webp')) contentType = 'image/webp';
    else if (lower.endsWith('.mp4')) contentType = 'video/mp4';

    const contentLengthHeader = Number(fileRes.headers.get('content-length') || '0');
    if (contentLengthHeader > MAX_MEDIA_BYTES) {
      return res.status(413).json({ error: 'Media exceeds serverless proxy size limit' });
    }

    res.setHeader('Content-Type', contentType);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'public, s-maxage=604800, stale-while-revalidate=2592000');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const contentRange = fileRes.headers.get('content-range');
    if (contentRange) res.setHeader('Content-Range', contentRange);

    if (req.method === 'HEAD') {
      if (contentLengthHeader > 0) res.setHeader('Content-Length', String(contentLengthHeader));
      return res.status(fileRes.status === 206 ? 206 : 200).end();
    }

    const buffer = Buffer.from(await fileRes.arrayBuffer());
    if (buffer.byteLength > MAX_MEDIA_BYTES) {
      return res.status(413).json({ error: 'Media exceeds serverless proxy size limit' });
    }
    res.setHeader('Content-Length', String(buffer.byteLength));
    return res.status(fileRes.status === 206 ? 206 : 200).send(buffer);
  } catch {
    return res.status(500).json({ error: 'Media proxy error' });
  }
}
