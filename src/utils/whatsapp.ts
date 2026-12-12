import type { Order, StoreSettings } from '../types/store';
import { SECURITY_CONFIG } from '../config/securityConfig';
import {
  buildWhatsappDirectUrlWithPolicy,
  buildWhatsappInviteShareUrl,
  buildWhatsappOrderMessage,
  buildWhatsappOrderUrlWithPolicy,
  sanitizeWhatsappNumber,
} from '../domain/whatsapp';
import { formatBs } from '../domain/money';

export {
  buildWhatsappInviteShareUrl,
  buildWhatsappOrderMessage,
  formatBs,
  sanitizeWhatsappNumber,
};

export function buildWhatsappOrderUrl(order: Order, settings: StoreSettings): string {
  return buildWhatsappOrderUrlWithPolicy(order, settings, SECURITY_CONFIG);
}

export function buildWhatsappDirectUrl(message: string, settings: StoreSettings): string {
  return buildWhatsappDirectUrlWithPolicy(message, settings, SECURITY_CONFIG);
}
