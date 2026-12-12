/**
 * Single source of truth for USD pricing, BCV bolívar conversion,
 * and Venezuela (UTC-4) official BCV refresh schedule math.
 */

export function roundUsd(amount: number): number {
  if (!Number.isFinite(amount)) return 0;
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}

export function formatUsd(amount: number): string {
  return `$${roundUsd(amount).toFixed(2)}`;
}

export function usdToBs(usd: number, bcvRate: number): number | null {
  if (!Number.isFinite(usd) || !Number.isFinite(bcvRate) || bcvRate <= 0) {
    return null;
  }
  return roundUsd(usd * bcvRate);
}

export function formatBs(usd: number, bcvRate: number): string {
  const bs = usdToBs(usd, bcvRate);
  if (bs === null) return '';
  return `Bs. ${bs.toLocaleString('es-VE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * Calculates milliseconds until the next official BCV update window in Venezuela time (UTC-4):
 * 9:05 AM VET (13:05 UTC) and 1:10 PM VET (17:10 UTC).
 */
export function msUntilNextBcvWindow(now = new Date()): number {
  const utcNow = now.getTime();
  const candidates: number[] = [];

  for (const dayOffset of [0, 1]) {
    for (const [utcHour, utcMin] of [
      [13, 5], // 9:05 AM Venezuela (UTC-4)
      [17, 10], // 1:10 PM Venezuela (UTC-4)
    ]) {
      const target = Date.UTC(
        now.getUTCFullYear(),
        now.getUTCMonth(),
        now.getUTCDate() + dayOffset,
        utcHour,
        utcMin,
        0,
        0
      );
      if (target > utcNow + 1000) {
        candidates.push(target - utcNow);
      }
    }
  }

  return candidates.length > 0 ? Math.min(...candidates) : 30 * 60 * 1000;
}
