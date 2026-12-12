import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  MessageCircle,
  Package,
  Clock,
  CheckCircle2,
  Truck,
  Ban,
  Copy,
  Check,
  Gift,
  Search,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { useDialogA11y } from '../hooks/useDialogA11y';
import { OrderStatus } from '../types/store';
import { formatUsd } from '../utils/imageUtils';
import { buildWhatsappOrderUrl } from '../utils/whatsapp';
import { isFirebaseConfigured, lookupOrderTrackingInFirestore } from '../lib/firebase';

interface ClientOrdersModalProps {
  open: boolean;
  onClose: () => void;
}

const STATUS_META: Record<OrderStatus, { label: string; color: string; icon: React.ReactNode }> = {
  sent_whatsapp: {
    label: 'Enviado a WhatsApp',
    color: 'bg-amber-50 text-amber-800 border-amber-200',
    icon: <Clock className="w-3.5 h-3.5" />,
  },
  confirmed: {
    label: 'Pago confirmado',
    color: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    icon: <CheckCircle2 className="w-3.5 h-3.5" />,
  },
  shipped: {
    label: 'Enviado con guía',
    color: 'bg-[#FDEEF3] text-[#BA426C] border-[#F3CEDD]',
    icon: <Truck className="w-3.5 h-3.5" />,
  },
  delivered: {
    label: 'Entregado 💕',
    color: 'bg-emerald-100 text-emerald-900 border-emerald-200',
    icon: <CheckCircle2 className="w-3.5 h-3.5" />,
  },
  cancelled: {
    label: 'Cancelado',
    color: 'bg-rose-50 text-rose-700 border-rose-200',
    icon: <Ban className="w-3.5 h-3.5" />,
  },
};

interface RemoteTrackingInfo {
  orderNumber: string;
  status: OrderStatus;
  trackingCarrier?: string;
  trackingCode?: string;
  updatedAt?: string;
}

export const ClientOrdersModal: React.FC<ClientOrdersModalProps> = ({ open, onClose }) => {
  const { state, myOrderIds, notify } = useStore();
  const [lookupQuery, setLookupQuery] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [loadingLookup, setLoadingLookup] = useState(false);
  const [remoteTracking, setRemoteTracking] = useState<RemoteTrackingInfo | null>(null);
  const [liveByOrderNumber, setLiveByOrderNumber] = useState<Record<string, RemoteTrackingInfo>>(
    {}
  );

  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogA11y(open, onClose, dialogRef);

  // Refresh live Firestore status & MRW/Zoom tracking guides for this phone's own saved orders
  useEffect(() => {
    if (!open || !isFirebaseConfigured) return;
    const myLocalOrders = state.orders.filter((o) => myOrderIds.includes(o.id));
    if (myLocalOrders.length === 0) return;
    let cancelled = false;
    Promise.all(
      myLocalOrders.slice(0, 10).map(async (order) => {
        const clean = order.orderNumber.replace(/^#/, '').toUpperCase();
        const found = await lookupOrderTrackingInFirestore(clean);
        return found ? ([clean, found] as const) : null;
      })
    ).then((entries) => {
      if (cancelled) return;
      const next: Record<string, RemoteTrackingInfo> = {};
      for (const entry of entries) {
        if (entry) next[entry[0]] = entry[1];
      }
      setLiveByOrderNumber(next);
    });
    return () => {
      cancelled = true;
    };
  }, [open, state.orders, myOrderIds]);

  useEffect(() => {
    if (!open || !isFirebaseConfigured) {
      setRemoteTracking(null);
      setLoadingLookup(false);
      return;
    }
    const clean = lookupQuery.trim().replace(/^#/, '').toUpperCase();
    if (!clean.startsWith('VALEN-') || clean.length < 9) {
      setRemoteTracking(null);
      setLoadingLookup(false);
      return;
    }
    let cancelled = false;
    setLoadingLookup(true);
    const timer = window.setTimeout(async () => {
      const found = await lookupOrderTrackingInFirestore(clean);
      if (!cancelled) {
        setRemoteTracking(found);
        setLoadingLookup(false);
      }
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, lookupQuery]);

  const visibleOrders = useMemo(() => {
    const q = lookupQuery.trim().toLowerCase();
    const base = q
      ? state.orders.filter((o) => {
          const orderMatch = o.orderNumber.toLowerCase().includes(q);
          const digits = q.replace(/\D/g, '');
          const phoneMatch =
            digits.length >= 4 && o.clientPhone.replace(/\D/g, '').includes(digits);
          return orderMatch || phoneMatch;
        })
      : state.orders.filter((o) => myOrderIds.includes(o.id));

    return base.map((order) => {
      const key = order.orderNumber.replace(/^#/, '').toUpperCase();
      const live = liveByOrderNumber[key];
      if (!live) return order;
      return {
        ...order,
        status: live.status ?? order.status,
        trackingCarrier: live.trackingCarrier ?? order.trackingCarrier,
        trackingCode: live.trackingCode ?? order.trackingCode,
      };
    });
  }, [state.orders, myOrderIds, lookupQuery, liveByOrderNumber]);

  if (!open) return null;

  const copyTracking = async (orderId: string, code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedId(orderId);
      notify(`Guía ${code} copiada.`);
      window.setTimeout(() => setCopiedId(null), 2000);
    } catch {
      notify('No se pudo copiar la guía.', 'error');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#23191E]/55 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Mis Pedidos y Guías MRW / Zoom"
        tabIndex={-1}
        className="w-full max-w-2xl max-h-[86dvh] bg-[#FDF9FA] rounded-3xl shadow-2xl border border-[#EFE0E6] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-5 bg-white border-b border-[#EFE0E6] flex items-center justify-between">
          <div>
            <h2 className="text-2xl font-editorial font-bold text-[#1F151A]">
              Mis Pedidos &amp; Guías MRW / Zoom
            </h2>
            <p className="text-xs text-[#725E67]">
              Sin crear cuenta: busca por tu número de orden o teléfono para ver tu guía de envío.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar pedidos"
            className="w-10 h-10 rounded-full hover:bg-[#FBEFF3] flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Simple Search Bar */}
        <div className="px-6 pt-4 pb-2 bg-[#FDF9FA]">
          <div className="relative">
            <Search className="w-4 h-4 text-[#725E67] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              aria-label="Buscar por número de orden o teléfono"
              value={lookupQuery}
              onChange={(e) => setLookupQuery(e.target.value)}
              placeholder="Buscar por # de orden (ej. #VALEN-A1B2C3) o tu teléfono..."
              className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white border border-[#EFE0E6] text-sm"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6 pt-3 space-y-4">
          {loadingLookup && (
            <div className="text-center py-6 text-xs text-[#725E67]">
              Consultando estado y guía de tu orden...
            </div>
          )}

          {remoteTracking && (
            <div className="bg-white rounded-2xl border border-[#F2DCE4] p-5 space-y-3">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#FDEEF3]">
                <span className="font-bold text-sm text-[#23191E]">
                  {remoteTracking.orderNumber}
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full border ${
                    STATUS_META[remoteTracking.status].color
                  }`}
                >
                  {STATUS_META[remoteTracking.status].icon}
                  {STATUS_META[remoteTracking.status].label}
                </span>
              </div>
              {remoteTracking.trackingCode ? (
                <div className="p-3.5 rounded-xl bg-[#FDEEF3] border border-[#F3CEDD] flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <Truck className="w-4 h-4 text-[#BA426C] shrink-0" />
                    <div className="text-xs">
                      <span className="text-[#76626B] block">
                        Guía de envío ({remoteTracking.trackingCarrier || 'Encomienda'}):
                      </span>
                      <span className="font-mono font-bold text-sm text-[#23191E]">
                        {remoteTracking.trackingCode}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      copyTracking(remoteTracking.orderNumber, remoteTracking.trackingCode!)
                    }
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white border border-[#EBC0D1] text-xs font-semibold text-[#23191E] hover:bg-[#FFF8FA] cursor-pointer"
                  >
                    {copiedId === remoteTracking.orderNumber ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copiedId === remoteTracking.orderNumber ? 'Copiada' : 'Copiar guía'}
                  </button>
                </div>
              ) : (
                <p className="text-xs text-[#76626B]">
                  Tu pedido está registrado. Apenas despachemos por MRW o Zoom verás tu número de
                  guía aquí.
                </p>
              )}
            </div>
          )}

          {visibleOrders.length === 0 && !remoteTracking ? (
            <div className="py-12 text-center space-y-2">
              <Package className="w-10 h-10 text-[#D95B87] mx-auto" />
              <p className="font-editorial text-xl font-bold">
                {lookupQuery.trim()
                  ? 'No encontramos ningún pedido con ese dato'
                  : 'Aún no has realizado pedidos desde este equipo'}
              </p>
              <p className="text-sm text-[#76626B]">
                Cuando envíes tu carrito a WhatsApp, podrás consultar tu estado y guía aquí mismo.
              </p>
            </div>
          ) : (
            visibleOrders.map((order) => {
              const meta = STATUS_META[order.status];
              return (
                <div
                  key={order.id}
                  className="bg-white rounded-2xl border border-[#F2DCE4] p-5 space-y-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#FDEEF3]">
                    <div>
                      <span className="font-bold text-sm text-[#23191E]">{order.orderNumber}</span>
                      <span className="text-xs text-[#76626B] ml-2.5">
                        {new Date(order.createdAt).toLocaleDateString('es-VE', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                        })}
                      </span>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full border ${meta.color}`}
                    >
                      {meta.icon}
                      {meta.label}
                    </span>
                  </div>

                  {/* Tracking Number Highlight Box */}
                  {order.trackingCode && (
                    <div className="p-3.5 rounded-xl bg-[#FDEEF3] border border-[#F3CEDD] flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <Truck className="w-4 h-4 text-[#BA426C] shrink-0" />
                        <div className="text-xs">
                          <span className="text-[#76626B] block">
                            Guía de envío ({order.trackingCarrier || 'Encomienda'}):
                          </span>
                          <span className="font-mono font-bold text-sm text-[#23191E]">
                            {order.trackingCode}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => copyTracking(order.id, order.trackingCode!)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white border border-[#EBC0D1] text-xs font-semibold text-[#23191E] hover:bg-[#FFF8FA] cursor-pointer"
                      >
                        {copiedId === order.id ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        {copiedId === order.id ? 'Copiada' : 'Copiar guía'}
                      </button>
                    </div>
                  )}

                  <div className="space-y-2">
                    {order.items.map((item, idx) => (
                      <div key={idx} className="flex items-center justify-between text-sm">
                        <div className="min-w-0 pr-3">
                          <span className="font-semibold text-[#23191E]">{item.productName}</span>
                          <span className="text-xs text-[#76626B] block">
                            {item.variantName} · Cantidad: {item.quantity}
                          </span>
                        </div>
                        <span className="font-bold shrink-0">{formatUsd(item.subtotal)}</span>
                      </div>
                    ))}
                  </div>

                  {order.isGift && order.giftMessage && (
                    <div className="flex items-start gap-2 text-xs text-[#7A2F4E] bg-[#FFF8FA] p-2.5 rounded-xl border border-[#F2DCE4]">
                      <Gift className="w-3.5 h-3.5 text-[#D95B87] shrink-0 mt-0.5" />
                      <span>
                        <strong>Dedicatoria:</strong> &ldquo;{order.giftMessage}&rdquo;
                      </span>
                    </div>
                  )}

                  <div className="pt-3 border-t border-[#FDEEF3] flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs text-[#76626B]">
                      <span>{order.deliveryMethod}</span> · <span>{order.paymentPreference}</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-base font-bold text-[#23191E]">
                        Total: {formatUsd(order.totalUsd)} BCV
                      </span>
                      <a
                        href={buildWhatsappOrderUrl(order, state.settings)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1F8A5B] text-white text-xs font-semibold hover:bg-[#18724B] transition-colors"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        WhatsApp
                      </a>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
