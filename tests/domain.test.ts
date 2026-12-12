import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createSecurityPolicy,
  formatWhatsappDisplay,
  isAuthorizedAdminEmail,
  isSafeMediaUrl,
  normalizeVePhone,
  resolveVerifiedWhatsappNumberWithPolicy,
} from '../src/domain/securityPolicy.ts';
import { formatBs, formatUsd, msUntilNextBcvWindow, roundUsd } from '../src/domain/money.ts';
import {
  buildWhatsappDirectUrlWithPolicy,
  buildWhatsappInviteShareUrl,
  buildWhatsappOrderMessage,
  buildWhatsappOrderUrlWithPolicy,
} from '../src/domain/whatsapp.ts';
import {
  cleanTelegramTitle,
  detectTelegramCategory,
  isSimilarProductName,
  parseTelegramCaption,
} from '../src/domain/telegramCatalog.ts';
import type { Order, StoreSettings } from '../src/types/store.ts';

const TEST_POLICY = createSecurityPolicy({
  VITE_OFFICIAL_WHATSAPP_NUMBER: '0412-0487851',
  VITE_ALLOWED_WHATSAPP_NUMBERS: '584120487851,584120557854',
  VITE_ADMIN_PATH: '/admin',
});

const TEST_SETTINGS: StoreSettings = {
  brandName: 'Valen Shop',
  brandSubtitle: 'Barquisimeto',
  tagline: 'Joyas y regalos',
  location: 'Barquisimeto',
  pickupPoints: 'Capital Plaza',
  instagramHandle: '@valen.shop.vzla',
  tiktokHandle: '@valen.shop.vzla',
  whatsappNumber: '584149999999', // Tampered attacker number on purpose!
  bcvRate: 100,
  showBsReference: true,
  accessMode: 'direct_catalog',
  welcomeNote: '',
  adminEmail: '',
  adminPassword: '',
  categories: ['Pandora'],
};

describe('Security Policy — Verified Line & Safe Media URLs', () => {
  it('normalizes Venezuelan local phone numbers to 58XXXXXXXXXX', () => {
    assert.equal(normalizeVePhone('0412-048-7851'), '584120487851');
    assert.equal(normalizeVePhone('+58 412 055 7854'), '584120557854');
    assert.equal(formatWhatsappDisplay('584120487851'), '+58 412-0487851');
  });

  it('blocks WhatsApp redirect hijacking by falling back to official allowlisted number', () => {
    assert.equal(
      resolveVerifiedWhatsappNumberWithPolicy('584149999999', TEST_POLICY),
      '584120487851'
    );
    assert.equal(
      resolveVerifiedWhatsappNumberWithPolicy('0412-0557854', TEST_POLICY),
      '584120557854'
    );
  });

  it('never permits predictable /admin path', () => {
    assert.equal(TEST_POLICY.adminSecretPath, '/gestion-valen-privada');
  });

  it('allows ONLY the 3 authorized owner Gmail accounts and blocks any other email', () => {
    assert.equal(isAuthorizedAdminEmail('varmvalen2003@gmail.com'), true);
    assert.equal(isAuthorizedAdminEmail('LUBENRPG@GMAIL.COM'), true);
    assert.equal(isAuthorizedAdminEmail('  musabqto2003@gmail.com  '), true);

    assert.equal(isAuthorizedAdminEmail('intruso@gmail.com'), false);
    assert.equal(isAuthorizedAdminEmail('varmvalen2003@gmail.com.evil.com'), false);
    assert.equal(isAuthorizedAdminEmail(''), false);
    assert.equal(isAuthorizedAdminEmail(null), false);
  });

  it('accepts safe media URLs and blocks XSS, SVG, http, and path traversal', () => {
    assert.equal(isSafeMediaUrl('/stock/anillo.jpg'), true);
    assert.equal(isSafeMediaUrl('/thumbs/stock/anillo.webp'), true);
    assert.equal(isSafeMediaUrl('/api/tg-file?id=AgACAgEAAxkBAAIB123456'), true);
    assert.equal(isSafeMediaUrl('https://cdn.example.com/bag.webp'), true);
    assert.equal(isSafeMediaUrl('data:image/jpeg;base64,/9j/4AAQSkZJRg=='), true);

    assert.equal(isSafeMediaUrl('javascript:alert(1)'), false);
    assert.equal(isSafeMediaUrl('data:image/svg+xml;base64,PHN2Zz4='), false);
    assert.equal(isSafeMediaUrl('http://insecure.example.com/a.jpg'), false);
    assert.equal(isSafeMediaUrl('/stock/../.env'), false);
    assert.equal(isSafeMediaUrl('/api/tg-file?id=short'), false);
    assert.equal(isSafeMediaUrl(''), false);
  });
});

describe('Money & BCV Exchange Math', () => {
  it('rounds USD reliably without IEEE-754 cent drift', () => {
    assert.equal(roundUsd(14.95 * 3), 44.85);
    assert.equal(formatUsd(14.95 * 3), '$44.85');
    assert.equal(formatUsd(Number.NaN), '$0.00');
  });

  it('handles zero or negative BCV rates safely', () => {
    assert.equal(formatBs(20, 0), '');
    assert.equal(formatBs(20, -5), '');
    assert.match(formatBs(10, 50.25), /^Bs\.\s502[,.]50$/);
  });

  it('computes exact ms until next 9:05 AM / 1:10 PM VET BCV window', () => {
    // 12:05 UTC is exactly 1 hour before 13:05 UTC (9:05 AM VET)
    assert.equal(msUntilNextBcvWindow(new Date('2026-06-01T12:05:00Z')), 3_600_000);
    // 14:10 UTC is exactly 3 hours before 17:10 UTC (1:10 PM VET)
    assert.equal(msUntilNextBcvWindow(new Date('2026-06-01T14:10:00Z')), 10_800_000);
    // 18:05 UTC rolls over to next day 13:05 UTC (19 hours)
    assert.equal(msUntilNextBcvWindow(new Date('2026-06-01T18:05:00Z')), 68_400_000);
  });
});

describe('WhatsApp Checkout Seam', () => {
  const sampleOrder: Order = {
    id: 'ord-1',
    orderNumber: '#VALEN-AB12CD',
    clientId: 'guest-1',
    clientName: 'María Pérez',
    clientEmail: '',
    clientPhone: '0412-1112233',
    items: [
      {
        productId: 'p1',
        productName: 'Set Pandora Tulipán',
        variantId: 'v1',
        variantName: 'Rosa',
        unitPrice: 18,
        quantity: 2,
        subtotal: 36,
      },
    ],
    totalUsd: 36,
    deliveryMethod: 'Envío nacional — MRW',
    paymentPreference: 'Pago Móvil (Tasa BCV)',
    isGift: true,
    giftMessage: 'Feliz aniversario',
    status: 'sent_whatsapp',
    stockDeducted: false,
    createdAt: '2026-06-01T12:00:00Z',
  };

  it('always routes checkout and direct support links to the Verified Line even if settings are tampered', () => {
    const orderUrl = buildWhatsappOrderUrlWithPolicy(sampleOrder, TEST_SETTINGS, TEST_POLICY);
    assert.ok(orderUrl.startsWith('https://wa.me/584120487851?text='));

    const directUrl = buildWhatsappDirectUrlWithPolicy('Hola', TEST_SETTINGS, TEST_POLICY);
    assert.ok(directUrl.startsWith('https://wa.me/584120487851?text='));
  });

  it('includes gift dedication and omits PIN when in direct_catalog mode', () => {
    const msg = buildWhatsappOrderMessage(sampleOrder, TEST_SETTINGS);
    assert.ok(msg.includes('#VALEN-AB12CD'));
    assert.ok(msg.includes('Feliz aniversario'));

    const shareUrl = buildWhatsappInviteShareUrl(
      'https://valenshop-web.vercel.app/',
      'VALEN2026',
      TEST_SETTINGS
    );
    assert.ok(!decodeURIComponent(shareUrl).includes('VALEN2026'));
  });
});

describe('Telegram Catalog Caption Parser', () => {
  it('parses Venezuelan retail/wholesale syntax including D:/M: and comma decimals', () => {
    const p1 = parseTelegramCaption('✨ Relojes Poedagar\nD: 30$ bcv\nM: 25$');
    assert.equal(p1.retail, 30);
    assert.equal(p1.wholesale, 25);
    assert.equal(p1.isSoldOut, false);

    const p2 = parseTelegramCaption('Bolso Chanel\n25,50$ al detal\n20$ al mayor\nAGOTADO');
    assert.equal(p2.retail, 25.5);
    assert.equal(p2.wholesale, 20);
    assert.equal(p2.isSoldOut, true);
  });

  it('does NOT misparse clothing sizes like "Talla M 38" as wholesale price $38', () => {
    const parsed = parseTelegramCaption('Anillo Pandora Talla M 38\nDetal: 14$');
    assert.equal(parsed.retail, 14);
    assert.equal(parsed.wholesale, null);
  });

  it('parses con caja / sin caja variants cleanly', () => {
    const parsed = parseTelegramCaption('Set Pandora\nCon caja: 22$\nSin caja: 16$');
    assert.equal(parsed.conCaja, 22);
    assert.equal(parsed.sinCaja, 16);
    assert.equal(parsed.retail, 16);
  });

  it('maps all Valen Shop channel categories and cleans titles / fuzzy duplicates', () => {
    assert.equal(detectTelegramCategory({ username: 'Vlcaballeros' }), 'Accesorios de Caballero');
    assert.equal(detectTelegramCategory({ username: 'bolsosvalen' }), 'Bolsos');
    assert.equal(detectTelegramCategory({ title: 'Skin Care Valen' }), 'Skin Care & Belleza');
    assert.equal(
      cleanTelegramTitle('✨ Set Pandora Tulipán\nDetal: 18$', 'Pandora', 12),
      'Set Pandora Tulipán'
    );
    assert.equal(isSimilarProductName('Relojes Poedagar', 'Relojes Podeagar'), true);
    assert.equal(isSimilarProductName('Relojes Poedagar', 'Bolso Chanel'), false);
  });
});
