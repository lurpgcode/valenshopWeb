/**
 * Single source of truth for Telegram channel caption parsing, category detection,
 * command parsing, and fuzzy product deduplication across:
 * - Vercel 24/7 webhook (`api/telegram-webhook.ts`)
 * - Admin Desktop JSON importer (`src/components/TelegramImportModal.tsx`)
 * - Local scripts & automated tests (`node --test`)
 */

export interface ParsedTelegramPrices {
  retail: number | null;
  wholesale: number | null;
  conCaja: number | null;
  sinCaja: number | null;
  isSoldOut: boolean;
}

export function normalizePriceNumber(raw: string): number | null {
  const n = Number(String(raw).replace(',', '.'));
  if (!Number.isFinite(n) || n < 0.01 || n > 10_000) return null;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function parseTelegramCaption(text: string): ParsedTelegramPrices {
  const clean = String(text || '');
  const isSoldOut = /\b(agotad[oa]s?|sin\s+stock|sold\s*out|no\s+disponible)\b/i.test(clean);

  // Explicit retail labels: "Detal: 30$", "30$ al detal", "D:30$", "D: $30"
  // NOTE: use [ \t]* (never \s*) so labels never match numbers on the NEXT line!
  const retailMatch =
    clean.match(/\bdetal[ \t]*:?[ \t]*\$?[ \t]*(\d+(?:[.,]\d+)?)/i) ||
    clean.match(/(?:^|[\s\n])D[ \t]*:[ \t]*\$?[ \t]*(\d+(?:[.,]\d+)?)/i) ||
    clean.match(/(?:^|[\s\n])D[ \t]*\$[ \t]*(\d+(?:[.,]\d+)?)/i) ||
    clean.match(/(\d+(?:[.,]\d+)?)[ \t]*\$[ \t]*(?:al[ \t]+)?detal\b/i);

  // Explicit wholesale labels: "Mayor: 25$", "25$ al mayor", "M:25$", "M: $25"
  // NOTE: single-letter M requires a colon or `$` so "Talla M 38" NEVER misparses as wholesale $38.
  const wholesaleMatch =
    clean.match(/\bmayor(?:ista)?[ \t]*:?[ \t]*\$?[ \t]*(\d+(?:[.,]\d+)?)/i) ||
    clean.match(/(?:^|[\s\n])M[ \t]*:[ \t]*\$?[ \t]*(\d+(?:[.,]\d+)?)/i) ||
    clean.match(/(?:^|[\s\n])M[ \t]*\$[ \t]*(\d+(?:[.,]\d+)?)/i) ||
    clean.match(/(\d+(?:[.,]\d+)?)[ \t]*\$[ \t]*(?:al[ \t]+)?mayor\b/i);

  // Box variants common in Pandora/jewelry catalogs
  const conCajaMatch =
    clean.match(/con\s+caja[^$\d\n]{0,18}\$?\s*(\d+(?:[.,]\d+)?)/i) ||
    clean.match(/(\d+(?:[.,]\d+)?)\s*\$\s*con\s+caja/i);
  const sinCajaMatch =
    clean.match(/sin\s+caja[^$\d\n]{0,18}\$?\s*(\d+(?:[.,]\d+)?)/i) ||
    clean.match(/(\d+(?:[.,]\d+)?)\s*\$\s*sin\s+caja/i);

  let retail = retailMatch ? normalizePriceNumber(retailMatch[1]) : null;
  const wholesale = wholesaleMatch ? normalizePriceNumber(wholesaleMatch[1]) : null;
  const conCaja = conCajaMatch ? normalizePriceNumber(conCajaMatch[1]) : null;
  const sinCaja = sinCajaMatch ? normalizePriceNumber(sinCajaMatch[1]) : null;

  if (retail === null && (conCaja !== null || sinCaja !== null)) {
    retail = sinCaja ?? conCaja;
  }

  if (retail === null) {
    const allPrices: number[] = [];
    for (const m of clean.matchAll(/\$\s*(\d+(?:[.,]\d+)?)|(\d+(?:[.,]\d+)?)\s*\$/g)) {
      const val = normalizePriceNumber(m[1] || m[2]);
      if (val !== null) allPrices.push(val);
    }
    if (allPrices.length > 0) {
      retail = Math.max(...allPrices);
    }
  }

  return { retail, wholesale, conCaja, sinCaja, isSoldOut };
}

export function detectTelegramCategory(chat?: { title?: string; username?: string }): string {
  const hay = `${chat?.title || ''} ${chat?.username || ''}`.toLowerCase();
  if (hay.includes('bolso') || hay.includes('cartera')) return 'Bolsos';
  if (hay.includes('caballero') || hay.includes('vlcaballero') || hay.includes('hombre')) {
    return 'Accesorios de Caballero';
  }
  if (hay.includes('pareja')) return 'Parejas';
  if (hay.includes('skin') || hay.includes('belleza') || hay.includes('maquillaje')) {
    return 'Skin Care & Belleza';
  }
  if (hay.includes('perfume')) return 'Perfumes 1.1';
  if (hay.includes('peluche')) return 'Peluches';
  return 'Pandora';
}

export function cleanTelegramTitle(rawText: string, category: string, msgNum: number): string {
  const lines = String(rawText || '')
    .split(/\n+/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(
      (l) =>
        l.length >= 3 &&
        !/^(detal|mayor|precio|tasa|bcv|envios|envíos|disponible|agotado|d\s*:|m\s*:|con\s+caja|sin\s+caja|\$?\d+([.,]\d+)?\$?)/i.test(
          l
        )
    );

  const first = lines[0] || `${category} Nuevo #${msgNum}`;
  const cleaned = first
    .replace(/\b(detal|mayor|bcv)\b.*$/i, '')
    .replace(/\$?\d+(?:[.,]\d+)?\s*\$/g, '')
    .replace(/^[✨💗🌷💍⌚👜🎀👑🤍🖤❤️🔥💎⭐📌\s-]+/, '')
    .trim();

  const finalTitle = cleaned.length >= 3 ? cleaned : `${category} Nuevo #${msgNum}`;
  return finalTitle.slice(0, 72);
}

export function normalizeComparableTitle(name: string): string {
  return String(name || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isSimilarProductName(a: string, b: string): boolean {
  const na = normalizeComparableTitle(a);
  const nb = normalizeComparableTitle(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  if (na.length < 5 || nb.length < 5) return false;
  if (Math.abs(na.length - nb.length) > 3) return false;

  const ta = na.split(' ');
  const tb = nb.split(' ');
  if (ta[0] !== tb[0]) return false;

  let mismatches = Math.abs(na.length - nb.length);
  const minLen = Math.min(na.length, nb.length);
  for (let i = 0; i < minLen; i++) {
    if (na[i] !== nb[i]) mismatches += 1;
  }
  return mismatches <= 2;
}
