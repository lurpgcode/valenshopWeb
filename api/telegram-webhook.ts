import crypto from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import admin from 'firebase-admin';
import {
  cleanTelegramTitle,
  detectTelegramCategory,
  parseTelegramCaption,
} from '../src/domain/telegramCatalog.js';

interface TelegramPhotoSize {
  file_id: string;
  file_size?: number;
}

interface TelegramChannelPost {
  message_id: number;
  media_group_id?: string;
  caption?: string;
  text?: string;
  photo?: TelegramPhotoSize[];
  video?: { file_id: string; file_size?: number };
  chat: { id: number; title?: string; username?: string };
  reply_to_message?: {
    message_id: number;
    media_group_id?: string;
  };
}

const CHANNEL_SLUGS: Record<string, string> = {
  Pandora: 'pandora',
  Bolsos: 'bolsos',
  'Accesorios de Caballero': 'caballero',
  Parejas: 'parejas',
  'Skin Care & Belleza': 'skincare',
  'Perfumes 1.1': 'perfumes',
  Peluches: 'peluches',
};

const MAX_IMAGES_PER_PRODUCT = 12;
const MAX_VARIANTS_PER_PRODUCT = 30;
const BATCH_CHUNK_LIMIT = 400;

function timingSafeEqualStr(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function buildSignedMediaUrl(fileId: string, secret: string): string {
  const sig = crypto.createHmac('sha256', secret).update(fileId).digest('base64url').slice(0, 24);
  return `/api/tg-file?id=${encodeURIComponent(fileId)}&sig=${encodeURIComponent(sig)}`;
}

function parseAllowedChatIds(): Set<string> {
  const raw = process.env.ALLOWED_TELEGRAM_CHAT_IDS || '';
  return new Set(
    raw
      .split(',')
      .map((s) => s.trim())
      .filter((s) => /^-?\d{5,20}$/.test(s))
  );
}

function getAdminDb() {
  if (!admin.apps.length) {
    const rawJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    if (!rawJson) {
      throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON env var is not configured.');
    }
    const serviceAccount = JSON.parse(rawJson);
    admin.initializeApp({
      credential: admin.credential.cert(serviceAccount),
    });
  }
  return admin.firestore();
}

function channelSlug(chat: TelegramChannelPost['chat']): string {
  if (chat.username) {
    return chat.username.toLowerCase().replace(/[^a-z0-9]/g, '');
  }
  const cat = detectTelegramCategory(chat);
  return CHANNEL_SLUGS[cat] || `ch${Math.abs(chat.id)}`;
}

function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) out[k] = stripUndefined(v);
    }
    return out as T;
  }
  return value;
}

async function deleteTelegramMessage(botToken: string, chatId: number, messageId: number) {
  try {
    await fetch(`https://api.telegram.org/bot${botToken}/deleteMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, message_id: messageId }),
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    // Non-fatal
  }
}

async function commitBatchedOps(
  db: admin.firestore.Firestore,
  ops: Array<(batch: admin.firestore.WriteBatch) => void>
) {
  for (let i = 0; i < ops.length; i += BATCH_CHUNK_LIMIT) {
    const batch = db.batch();
    for (const op of ops.slice(i, i + BATCH_CHUNK_LIMIT)) {
      op(batch);
    }
    await batch.commit();
  }
}

/**
 * Hardened 24/7 Vercel Webhook for Valen Shop Telegram channels.
 * Security controls:
 * - Constant-time verification of X-Telegram-Bot-Api-Secret-Token
 * - Mandatory ALLOWED_TELEGRAM_CHAT_IDS channel allowlist (blocks unauthorized channels)
 * - Atomic Firestore transactions for concurrent album (`media_group_id`) photos
 * - Safe `/reemplazar` (aborts if draft queue is empty; scopes to sourceChannel; chunks batches)
 * - Signed `/api/tg-file?id=...&sig=...` URLs and token-redacted logging
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(200).json({ ok: true, service: 'valenshop-telegram-webhook' });
  }

  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const expectedSecret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  const receivedSecret = req.headers['x-telegram-bot-api-secret-token'];

  if (!botToken || !expectedSecret) {
    return res.status(503).json({ ok: false, error: 'Webhook not configured' });
  }

  if (typeof receivedSecret !== 'string' || !timingSafeEqualStr(receivedSecret, expectedSecret)) {
    return res.status(401).json({ ok: false, error: 'Unauthorized webhook token' });
  }

  const update = req.body as {
    channel_post?: TelegramChannelPost;
    edited_channel_post?: TelegramChannelPost;
  };
  const post = update?.channel_post || update?.edited_channel_post;
  if (!post || !post.chat?.id) {
    return res.status(200).json({ ok: true, ignored: true });
  }

  // CRITICAL [C-1]: Verify the channel ID is explicitly allowlisted before touching Firestore
  const allowedChatIds = parseAllowedChatIds();
  if (allowedChatIds.size === 0 || !allowedChatIds.has(String(post.chat.id))) {
    return res.status(200).json({ ok: true, ignored: 'unauthorized_channel' });
  }

  try {
    const db = getAdminDb();
    const slug = channelSlug(post.chat);
    const category = detectTelegramCategory(post.chat);
    const sourceLabel = post.chat.username ? `@${post.chat.username}` : post.chat.title || slug;
    const rawCaption = (post.caption || post.text || '').trim();

    // 1. Auto-deleting channel commands
    if (rawCaption.startsWith('/')) {
      const cmd = rawCaption.split(/\s+/)[0].toLowerCase().split('@')[0];
      const modeRef = db.collection('telegramSync').doc(slug);
      const draftsCol = db.collection('telegramDrafts').doc(slug).collection('items');

      if (cmd === '/pausar' || cmd === '/borrador' || cmd === '/esperar') {
        await modeRef.set({ mode: 'draft', updatedAt: new Date().toISOString() }, { merge: true });
        await deleteTelegramMessage(botToken, post.chat.id, post.message_id);
        return res.status(200).json({ ok: true, command: cmd, mode: 'draft' });
      }

      if (cmd === '/directo' || cmd === '/automatico') {
        await modeRef.set({ mode: 'direct', updatedAt: new Date().toISOString() }, { merge: true });
        await deleteTelegramMessage(botToken, post.chat.id, post.message_id);
        return res.status(200).json({ ok: true, command: cmd, mode: 'direct' });
      }

      if (cmd === '/publicar' || cmd === '/actualizar' || cmd === '/reemplazar') {
        const draftsSnap = await draftsCol.get();
        if (draftsSnap.empty) {
          // Never wipe live products if there are no queued drafts
          await deleteTelegramMessage(botToken, post.chat.id, post.message_id);
          return res.status(200).json({ ok: true, command: cmd, published: 0 });
        }

        const ops: Array<(batch: admin.firestore.WriteBatch) => void> = [];

        if (cmd === '/reemplazar') {
          const oldSnap = await db
            .collection('products')
            .where('sourceChannel', '==', sourceLabel)
            .get();
          oldSnap.docs.forEach((docSnap) => {
            ops.push((b) => b.delete(docSnap.ref));
          });
        }

        draftsSnap.docs.forEach((docSnap) => {
          const data = docSnap.data();
          ops.push((b) => b.set(db.collection('products').doc(docSnap.id), data, { merge: true }));
          ops.push((b) => b.delete(docSnap.ref));
        });

        ops.push((b) =>
          b.set(modeRef, { mode: 'direct', updatedAt: new Date().toISOString() }, { merge: true })
        );

        await commitBatchedOps(db, ops);
        await deleteTelegramMessage(botToken, post.chat.id, post.message_id);
        return res.status(200).json({ ok: true, command: cmd, published: draftsSnap.size });
      }

      if ((cmd === '/ocultar' || cmd === '/agotado') && post.reply_to_message) {
        const replyKey = post.reply_to_message.media_group_id
          ? `tg-live-${slug}-g${post.reply_to_message.media_group_id}`
          : `tg-live-${slug}-m${post.reply_to_message.message_id}`;
        const prodRef = db.collection('products').doc(replyKey);
        const snap = await prodRef.get();
        if (snap.exists) {
          if (cmd === '/ocultar') {
            await prodRef.delete();
          } else {
            const current = snap.data() as { variants?: Array<Record<string, unknown>> };
            const zeroed = (current.variants || []).map((v) => ({ ...v, stock: 0 }));
            await prodRef.update({ variants: zeroed });
          }
        }
        await deleteTelegramMessage(botToken, post.chat.id, post.message_id);
        return res.status(200).json({ ok: true, command: cmd, target: replyKey });
      }

      await deleteTelegramMessage(botToken, post.chat.id, post.message_id);
      return res.status(200).json({ ok: true, ignoredCommand: cmd });
    }

    // 2. Photo / video product post
    const bestPhoto = post.photo?.length ? post.photo[post.photo.length - 1] : null;
    const videoFile = post.video || null;
    if (!bestPhoto && !videoFile) {
      return res.status(200).json({ ok: true, ignored: 'no_media' });
    }

    const mediaUrl = bestPhoto
      ? buildSignedMediaUrl(bestPhoto.file_id, expectedSecret)
      : buildSignedMediaUrl(videoFile!.file_id, expectedSecret);

    const groupKey = post.media_group_id
      ? `tg-live-${slug}-g${post.media_group_id}`
      : `tg-live-${slug}-m${post.message_id}`;

    const modeSnap = await db.collection('telegramSync').doc(slug).get();
    const isDraftMode = modeSnap.exists && modeSnap.data()?.mode === 'draft';
    const targetRef = isDraftMode
      ? db.collection('telegramDrafts').doc(slug).collection('items').doc(groupKey)
      : db.collection('products').doc(groupKey);

    const prices = parseTelegramCaption(rawCaption);
    const hasExplicitPrice = prices.retail !== null;
    const nowIso = new Date().toISOString();

    // Atomic transaction prevents concurrent album (`media_group_id`) photo webhooks from racing
    await db.runTransaction(async (tx) => {
      const existingSnap = await tx.get(targetRef);

      if (existingSnap.exists) {
        const current = existingSnap.data() as {
          name?: string;
          description?: string;
          basePrice?: number;
          wholesalePrice?: number;
          images?: string[];
          videos?: string[];
          variants?: Array<{
            id: string;
            name: string;
            colorHex?: string;
            size?: string;
            price?: number;
            stock: number;
            image?: string;
          }>;
          active?: boolean;
        };

        const images = Array.isArray(current.images) ? [...current.images] : [];
        const videos = Array.isArray(current.videos) ? [...current.videos] : [];
        const variants = Array.isArray(current.variants) ? [...current.variants] : [];

        if (bestPhoto && !images.includes(mediaUrl) && images.length < MAX_IMAGES_PER_PRODUCT) {
          images.push(mediaUrl);
          if (variants.length < MAX_VARIANTS_PER_PRODUCT) {
            const idx = variants.length + 1;
            variants.push({
              id: `${groupKey}-v${idx}`,
              name: `Modelo #${idx}`,
              colorHex: '#C84B78',
              size: (prices.wholesale ?? current.wholesalePrice)
                ? `Mayor: $${prices.wholesale ?? current.wholesalePrice}`
                : 'Tasa BCV',
              stock: prices.isSoldOut ? 0 : 4,
              image: mediaUrl,
            });
          }
        } else if (videoFile && !videos.includes(mediaUrl) && videos.length < 4) {
          videos.push(mediaUrl);
        }

        const updated: Record<string, unknown> = { images, videos, variants };
        if (rawCaption.length >= 3) {
          updated.name = cleanTelegramTitle(rawCaption, category, post.message_id);
          updated.description = rawCaption.slice(0, 2900);
          if (hasExplicitPrice && prices.retail !== null) {
            updated.basePrice = prices.retail;
            updated.active = true;
          }
          if (prices.wholesale !== null) {
            updated.wholesalePrice = prices.wholesale;
          }
        }

        tx.set(targetRef, stripUndefined(updated), { merge: true });
      } else {
        const title = cleanTelegramTitle(rawCaption, category, post.message_id);
        const variants =
          prices.conCaja !== null && prices.sinCaja !== null
            ? [
                {
                  id: `${groupKey}-v1`,
                  name: 'Sin caja',
                  colorHex: '#C84B78',
                  size: prices.wholesale ? `Mayor: $${prices.wholesale}` : 'Tasa BCV',
                  price: prices.sinCaja,
                  stock: prices.isSoldOut ? 0 : 4,
                  image: bestPhoto ? mediaUrl : undefined,
                },
                {
                  id: `${groupKey}-v2`,
                  name: 'Con caja',
                  colorHex: '#1F151A',
                  size: prices.wholesale ? `Mayor: $${prices.wholesale}` : 'Tasa BCV',
                  price: prices.conCaja,
                  stock: prices.isSoldOut ? 0 : 4,
                  image: bestPhoto ? mediaUrl : undefined,
                },
              ]
            : [
                {
                  id: `${groupKey}-v1`,
                  name: 'Modelo #1',
                  colorHex: '#C84B78',
                  size: prices.wholesale ? `Mayor: $${prices.wholesale}` : 'Tasa BCV',
                  stock: prices.isSoldOut ? 0 : 4,
                  image: bestPhoto ? mediaUrl : undefined,
                },
              ];

        const newProduct = stripUndefined({
          id: groupKey,
          name: title,
          category,
          description: (rawCaption || `${title} — Disponible en Valen Shop a tasa BCV.`).slice(
            0,
            2900
          ),
          basePrice: prices.retail ?? 0,
          wholesalePrice: prices.wholesale ?? undefined,
          badge: hasExplicitPrice ? 'Nuevo ✨' : 'Pendiente precio',
          images: bestPhoto ? [mediaUrl] : [],
          videos: videoFile ? [mediaUrl] : [],
          variants,
          featured: category === 'Pandora',
          // Never publish a priceless post live at a fake price — wait for caption/price
          active: hasExplicitPrice && !prices.isSoldOut,
          sourceChannel: sourceLabel,
          createdAt: nowIso,
        });

        tx.set(targetRef, newProduct, { merge: true });
      }
    });

    return res.status(200).json({ ok: true, id: groupKey, draft: isDraftMode });
  } catch (err) {
    const safeMsg = String(err instanceof Error ? err.message : 'webhook_error').replaceAll(
      botToken,
      '[REDACTED]'
    );
    console.error('Telegram webhook error:', safeMsg);
    return res.status(500).json({ ok: false, error: 'Internal webhook error' });
  }
}
