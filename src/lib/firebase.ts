import { initializeApp, getApps, FirebaseApp } from 'firebase/app';
import {
  getAuth,
  Auth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  sendSignInLinkToEmail,
  isSignInWithEmailLink,
  signInWithEmailLink,
  signOut,
  onAuthStateChanged,
  User,
} from 'firebase/auth';
import { isAuthorizedAdminEmail } from '../domain/securityPolicy';
import {
  getFirestore,
  Firestore,
  collection,
  doc,
  getDoc,
  setDoc,
  deleteDoc,
  onSnapshot,
  query,
  where,
  orderBy,
  writeBatch,
  Unsubscribe,
} from 'firebase/firestore';
import { Order, Product, StoreSettings } from '../types/store';

const firebaseConfig = {
  apiKey: (import.meta.env.VITE_FIREBASE_API_KEY as string | undefined)?.trim(),
  authDomain: (import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined)?.trim(),
  projectId: (import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined)?.trim(),
  storageBucket: (import.meta.env.VITE_FIREBASE_STORAGE_BUCKET as string | undefined)?.trim(),
  messagingSenderId: (import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID as string | undefined)?.trim(),
  appId: (import.meta.env.VITE_FIREBASE_APP_ID as string | undefined)?.trim(),
};

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.authDomain
);

let app: FirebaseApp | null = null;
let authInstance: Auth | null = null;
let dbInstance: Firestore | null = null;

if (isFirebaseConfigured) {
  app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
  authInstance = getAuth(app);
  dbInstance = getFirestore(app);
}

export const firebaseAuth = authInstance;
export const firestoreDb = dbInstance;

function stripUndefined<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(obj)) {
    if (val === undefined) continue;
    if (Array.isArray(val)) {
      out[key] = val.map((item) =>
        item && typeof item === 'object' ? stripUndefined(item as Record<string, unknown>) : item
      );
    } else if (val && typeof val === 'object') {
      out[key] = stripUndefined(val as Record<string, unknown>);
    } else {
      out[key] = val;
    }
  }
  return out;
}

export async function verifyAdminUidInFirestore(
  uid: string,
  user?: User | null
): Promise<boolean> {
  // Primary: server-enforced allowlist of max 3 verified Google/Email owner accounts
  if (user && user.emailVerified && isAuthorizedAdminEmail(user.email)) {
    return true;
  }
  if (!firestoreDb) return false;
  try {
    const snap = await getDoc(doc(firestoreDb, 'admins', uid));
    if (!snap.exists()) return false;
    const data = snap.data();
    return data?.role === 'owner' || data?.active === true;
  } catch {
    return false;
  }
}

export async function firebaseSignInAdminWithGoogle(): Promise<{
  ok: boolean;
  error?: string;
  uid?: string;
  email?: string;
}> {
  if (!firebaseAuth) {
    return { ok: false, error: 'Firebase Authentication no está configurado.' };
  }
  try {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const cred = await signInWithPopup(firebaseAuth, provider);
    const isOwner = await verifyAdminUidInFirestore(cred.user.uid, cred.user);
    if (!isOwner) {
      await signOut(firebaseAuth);
      return {
        ok: false,
        error: `Acceso bloqueado: la cuenta ${cred.user.email || ''} no está entre los 3 correos autorizados.`,
      };
    }
    return { ok: true, uid: cred.user.uid, email: cred.user.email || undefined };
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/popup-closed-by-user') {
      return { ok: false, error: 'Cerraste la ventana de Google antes de completar el ingreso.' };
    }
    if (code === 'auth/unauthorized-domain') {
      return {
        ok: false,
        error:
          'Este dominio falta en Firebase → Authentication → Settings → Dominios autorizados.',
      };
    }
    if (code === 'auth/operation-not-allowed') {
      return {
        ok: false,
        error: 'Activa el proveedor "Google" en Firebase → Authentication → Sign-in method.',
      };
    }
    return { ok: false, error: 'No se pudo iniciar sesión con Google. Intenta de nuevo.' };
  }
}

const EMAIL_LINK_STORAGE_KEY = 'valen_admin_email_link_v1';

export async function firebaseSendAdminEmailLink(
  email: string
): Promise<{ ok: boolean; error?: string }> {
  if (!firebaseAuth) {
    return { ok: false, error: 'Firebase Authentication no está configurado.' };
  }
  const clean = email.trim().toLowerCase();
  if (!isAuthorizedAdminEmail(clean)) {
    return {
      ok: false,
      error: 'Solo los 3 correos autorizados pueden recibir enlace de verificación.',
    };
  }
  try {
    await sendSignInLinkToEmail(firebaseAuth, clean, {
      url: window.location.href,
      handleCodeInApp: true,
    });
    localStorage.setItem(EMAIL_LINK_STORAGE_KEY, clean);
    return { ok: true };
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/operation-not-allowed') {
      return {
        ok: false,
        error:
          'Activa "Vínculo de correo electrónico (acceso sin contraseña)" en Firebase → Authentication → Sign-in method.',
      };
    }
    return { ok: false, error: 'No se pudo enviar el correo de verificación.' };
  }
}

export async function firebaseCompleteAdminEmailLinkIfPresent(): Promise<{
  attempted: boolean;
  ok: boolean;
  error?: string;
}> {
  if (!firebaseAuth || typeof window === 'undefined') {
    return { attempted: false, ok: false };
  }
  if (!isSignInWithEmailLink(firebaseAuth, window.location.href)) {
    return { attempted: false, ok: false };
  }
  const savedEmail = localStorage.getItem(EMAIL_LINK_STORAGE_KEY) || '';
  if (!isAuthorizedAdminEmail(savedEmail)) {
    return {
      attempted: true,
      ok: false,
      error: 'Abre el enlace desde el mismo navegador donde solicitaste el acceso.',
    };
  }
  try {
    const cred = await signInWithEmailLink(firebaseAuth, savedEmail, window.location.href);
    localStorage.removeItem(EMAIL_LINK_STORAGE_KEY);
    window.history.replaceState({}, '', window.location.pathname);
    const isOwner = await verifyAdminUidInFirestore(cred.user.uid, cred.user);
    if (!isOwner) {
      await signOut(firebaseAuth);
      return { attempted: true, ok: false, error: 'Correo no autorizado.' };
    }
    return { attempted: true, ok: true };
  } catch {
    return {
      attempted: true,
      ok: false,
      error: 'El enlace de verificación expiró o ya fue usado. Solicita uno nuevo.',
    };
  }
}

export async function firebaseSignInAdmin(
  email: string,
  password: string
): Promise<{ ok: boolean; error?: string; uid?: string }> {
  if (!firebaseAuth) {
    return { ok: false, error: 'Firebase Authentication no está configurado.' };
  }
  try {
    const cred = await signInWithEmailAndPassword(firebaseAuth, email.trim(), password);
    const isOwner = await verifyAdminUidInFirestore(cred.user.uid, cred.user);
    if (!isOwner) {
      await signOut(firebaseAuth);
      return {
        ok: false,
        error: 'Esta cuenta no está autorizada como administradora en Firestore.',
      };
    }
    return { ok: true, uid: cred.user.uid };
  } catch {
    return { ok: false, error: 'Correo o contraseña incorrectos.' };
  }
}

export async function firebaseSignOutAdmin(): Promise<void> {
  if (!firebaseAuth) return;
  await signOut(firebaseAuth);
}

export function subscribeFirebaseAdminAuth(
  callback: (user: User | null, isOwner: boolean) => void
): Unsubscribe {
  if (!firebaseAuth) return () => {};
  return onAuthStateChanged(firebaseAuth, async (user) => {
    if (!user) {
      callback(null, false);
      return;
    }
    const isOwner = await verifyAdminUidInFirestore(user.uid, user);
    callback(user, isOwner);
  });
}

export function subscribeProductsFromFirestore(
  includeInactive: boolean,
  onProducts: (products: Product[]) => void
): Unsubscribe {
  if (!firestoreDb) return () => {};
  const col = collection(firestoreDb, 'products');
  const q = includeInactive
    ? query(col, orderBy('createdAt', 'desc'))
    : query(col, where('active', '==', true));

  return onSnapshot(
    q,
    (snapshot) => {
      const list: Product[] = snapshot.docs.map((d) => ({
        ...(d.data() as Product),
        id: d.id,
      }));
      list.sort(
        (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
      );
      onProducts(list);
    },
    () => {
      // Fallback silently to local state if rules/network deny
    }
  );
}

export function subscribeStoreConfigFromFirestore(
  onConfig: (partial: Partial<StoreSettings>) => void
): Unsubscribe {
  if (!firestoreDb) return () => {};
  return onSnapshot(
    doc(firestoreDb, 'store', 'config'),
    (snap) => {
      if (snap.exists()) {
        onConfig(snap.data() as Partial<StoreSettings>);
      }
    },
    () => {
      // ignore
    }
  );
}

export function subscribeOrdersFromFirestore(onOrders: (orders: Order[]) => void): Unsubscribe {
  if (!firestoreDb) return () => {};
  const q = query(collection(firestoreDb, 'orders'), orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: Order[] = snapshot.docs.map((d) => ({
        ...(d.data() as Order),
        id: d.id,
      }));
      onOrders(list);
    },
    () => {
      // ignore if not authenticated as admin
    }
  );
}

export async function saveProductToFirestore(product: Product): Promise<void> {
  if (!firestoreDb) return;
  const payload = stripUndefined({ ...product });
  delete payload.id;
  await setDoc(doc(firestoreDb, 'products', product.id), payload, { merge: true });
}

export async function deleteProductFromFirestore(productId: string): Promise<void> {
  if (!firestoreDb) return;
  await deleteDoc(doc(firestoreDb, 'products', productId));
}

export async function saveStoreConfigToFirestore(settings: StoreSettings): Promise<void> {
  if (!firestoreDb) return;
  // NEVER write admin credentials into public store/config document!
  const safePublicConfig: Record<string, unknown> = stripUndefined({
    brandName: settings.brandName,
    brandSubtitle: settings.brandSubtitle,
    tagline: settings.tagline,
    location: settings.location,
    pickupPoints: settings.pickupPoints,
    instagramHandle: settings.instagramHandle,
    tiktokHandle: settings.tiktokHandle,
    bcvRate: settings.bcvRate,
    bcvAutoSync: settings.bcvAutoSync,
    bcvLastUpdated: settings.bcvLastUpdated,
    showBsReference: settings.showBsReference,
    logoUrl: settings.logoUrl,
    heroImageUrl: settings.heroImageUrl,
    accessMode: settings.accessMode,
    categories: settings.categories,
    welcomeNote: settings.welcomeNote,
  });
  await setDoc(doc(firestoreDb, 'store', 'config'), safePublicConfig, { merge: true });
}

export async function createOrderInFirestore(order: Order): Promise<void> {
  if (!firestoreDb) return;
  // Matches exact hardened schema in firestore.rules (no client-set tracking fields!)
  const safeOrderPayload = stripUndefined({
    orderNumber: order.orderNumber,
    clientName: order.clientName,
    clientPhone: order.clientPhone,
    items: order.items,
    totalUsd: order.totalUsd,
    totalBsEstimate: order.totalBsEstimate,
    deliveryMethod: order.deliveryMethod,
    paymentPreference: order.paymentPreference,
    isGift: Boolean(order.isGift),
    giftMessage: order.giftMessage,
    notes: order.notes,
    status: 'sent_whatsapp',
    stockDeducted: false,
    createdAt: order.createdAt,
  });
  await setDoc(doc(firestoreDb, 'orders', order.id), safeOrderPayload);
}

export async function updateOrderInFirestore(order: Order): Promise<void> {
  if (!firestoreDb) return;
  const payload = stripUndefined({
    status: order.status,
    stockDeducted: order.stockDeducted,
    trackingCarrier: order.trackingCarrier,
    trackingCode: order.trackingCode,
  });
  await setDoc(doc(firestoreDb, 'orders', order.id), payload, { merge: true });

  // Also publish non-PII tracking lookup doc at orderTracking/{cleanCode}
  const cleanCode = order.orderNumber.replace(/^#/, '').trim().toUpperCase();
  if (cleanCode) {
    const trackingPayload = stripUndefined({
      orderNumber: order.orderNumber,
      status: order.status,
      trackingCarrier: order.trackingCarrier || '',
      trackingCode: order.trackingCode || '',
      updatedAt: new Date().toISOString(),
    });
    await setDoc(doc(firestoreDb, 'orderTracking', cleanCode), trackingPayload, { merge: true });
  }
}

export async function lookupOrderTrackingInFirestore(orderCodeInput: string): Promise<{
  orderNumber: string;
  status: Order['status'];
  trackingCarrier?: string;
  trackingCode?: string;
  updatedAt?: string;
} | null> {
  if (!firestoreDb) return null;
  const cleanCode = orderCodeInput.replace(/^#/, '').trim().toUpperCase();
  if (!cleanCode) return null;
  try {
    const snap = await getDoc(doc(firestoreDb, 'orderTracking', cleanCode));
    if (!snap.exists()) return null;
    return snap.data() as {
      orderNumber: string;
      status: Order['status'];
      trackingCarrier?: string;
      trackingCode?: string;
      updatedAt?: string;
    };
  } catch {
    return null;
  }
}

export async function seedCatalogToFirestore(
  products: Product[],
  settings: StoreSettings
): Promise<number> {
  if (!firestoreDb) return 0;
  await saveStoreConfigToFirestore(settings);

  // Batch writes (max 450 docs per batch)
  const batch = writeBatch(firestoreDb);
  products.slice(0, 400).forEach((prod) => {
    const payload = stripUndefined({ ...prod });
    delete payload.id;
    batch.set(doc(firestoreDb!, 'products', prod.id), payload, { merge: true });
  });
  await batch.commit();
  return products.length;
}
