import type { Order, StoreSettings } from '../types/store.ts';
import { formatBs, formatUsd } from './money.ts';
import {
  type SecurityPolicy,
  normalizeVePhone,
  resolveVerifiedWhatsappNumberWithPolicy,
} from './securityPolicy.ts';

export type VerifiedLinePolicy = Pick<
  SecurityPolicy,
  'officialWhatsappNumber' | 'allowedWhatsappNumbers'
>;

export function sanitizeWhatsappNumber(raw: string): string {
  return normalizeVePhone(raw);
}

export function buildWhatsappOrderMessage(order: Order, settings: StoreSettings): string {
  const lines: string[] = [
    `💗 *NUEVO PEDIDO — ${settings.brandName}* 🌷`,
    `📋 *Orden:* ${order.orderNumber}`,
    `👤 *Cliente:* ${order.clientName}`,
    order.clientPhone ? `📱 *Teléfono:* ${order.clientPhone}` : '',
    `━━━━━━━━━━━━━━━━━━`,
    `🛍️ *Detalle de mi carrito:*`,
    '',
  ].filter(Boolean);

  order.items.forEach((item, index) => {
    lines.push(
      `${index + 1}. *${item.productName}*`,
      `   • Presentación: ${item.variantName}`,
      `   • Cantidad: ${item.quantity} × ${formatUsd(item.unitPrice)} = *${formatUsd(item.subtotal)}*`
    );
  });

  const bsText =
    settings.showBsReference && settings.bcvRate > 0
      ? ` (≈ ${formatBs(order.totalUsd, settings.bcvRate)} a tasa BCV)`
      : '';

  lines.push(
    '',
    `━━━━━━━━━━━━━━━━━━`,
    `💰 *TOTAL: ${formatUsd(order.totalUsd)} USD BCV*${bsText}`,
    `🛵 *Entrega / Envío:* ${order.deliveryMethod}`,
    `💳 *Método de pago:* ${order.paymentPreference}`
  );

  if (order.isGift) {
    lines.push(`🎁 *¿Es para regalo?:* Sí`);
    if (order.giftMessage && order.giftMessage.trim()) {
      lines.push(`💌 *Dedicatoria para tarjeta:* "${order.giftMessage.trim()}"`);
    }
  }

  if (order.notes && order.notes.trim()) {
    lines.push(`📝 *Nota adicional:* ${order.notes.trim()}`);
  }

  lines.push(
    '',
    `¡Holaaa ${settings.brandName}! 🫶🏻 Quiero confirmar disponibilidad y realizar el pago de mi pedido 💕`
  );

  return lines.join('\n');
}

export function buildWhatsappOrderUrlWithPolicy(
  order: Order,
  settings: StoreSettings,
  policy: VerifiedLinePolicy
): string {
  const phone = resolveVerifiedWhatsappNumberWithPolicy(settings.whatsappNumber, policy);
  const message = buildWhatsappOrderMessage(order, settings);
  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}

export function buildWhatsappDirectUrlWithPolicy(
  message: string,
  settings: StoreSettings,
  policy: VerifiedLinePolicy
): string {
  const phone = resolveVerifiedWhatsappNumberWithPolicy(settings.whatsappNumber, policy);
  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}

export function buildWhatsappInviteShareUrl(
  inviteUrl: string,
  inviteCode: string,
  settings: StoreSettings
): string {
  const lines = [
    `💗 *¡Holaaa! Aquí tienes el catálogo web de ${settings.brandName}* 🌷✨`,
    '',
    `Entra directo sin crear cuenta, mira las fotos y videos de lo disponible hoy a tasa BCV y arma tu carrito:`,
    inviteUrl,
  ];
  if (settings.accessMode === 'simple_pin' && inviteCode) {
    lines.push('', `🔑 *Código rápido de entrada:* ${inviteCode}`);
  }
  return `https://wa.me/?text=${encodeURIComponent(lines.join('\n'))}`;
}
