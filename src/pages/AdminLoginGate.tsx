import React, { useId, useState } from 'react';
import { ShieldCheck, Eye, EyeOff, Mail, Lock, CheckCircle2 } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { BrandMark } from '../components/BrandMark';
import { SECURITY_CONFIG } from '../config/securityConfig';

type LoginTab = 'google' | 'email_link' | 'password';

export const AdminLoginGate: React.FC = () => {
  const { state, firebaseEnabled, loginAdmin, loginAdminWithGoogle, sendAdminEmailLink } =
    useStore();
  const [mode, setMode] = useState<LoginTab>(firebaseEnabled ? 'google' : 'password');
  const [email, setEmail] = useState(
    SECURITY_CONFIG.isProduction || firebaseEnabled ? '' : state.settings.adminEmail
  );
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [linkSent, setLinkSent] = useState(false);

  const emailId = useId();
  const passwordId = useId();

  const handleGoogleSignIn = async () => {
    setError(null);
    setSubmitting(true);
    try {
      const res = await loginAdminWithGoogle();
      if (!res.ok) setError(res.error ?? 'Acceso denegado.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendEmailLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLinkSent(false);
    setSubmitting(true);
    try {
      const res = await sendAdminEmailLink(email);
      if (!res.ok) {
        setError(res.error ?? 'No se pudo enviar el enlace.');
      } else {
        setLinkSent(true);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await loginAdmin(email, password);
      if (!res.ok) setError(res.error ?? 'Acceso denegado.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#1F151A] text-white flex items-center justify-center p-5 sm:p-6">
      <div className="w-full max-w-md bg-[#FDF9FA] text-[#1F151A] rounded-3xl p-7 sm:p-9 shadow-2xl border border-[#EFE0E6]">
        <div className="mb-6 flex flex-col items-center text-center">
          <BrandMark settings={state.settings} size="lg" />
          <div className="mt-4 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FBEFF3] text-[#9B3158] text-[11px] font-semibold uppercase tracking-[0.14em]">
            <ShieldCheck className="w-3.5 h-3.5" />
            Acceso Privado · Máx. 3 Cuentas
          </div>
          <h1 className="text-3xl font-editorial font-bold mt-3">Panel de Gestión</h1>
          <p className="text-xs text-[#725E67] mt-1">
            Solo las cuentas autorizadas de Valen Shop pueden administrar inventario y pedidos.
          </p>
        </div>

        {/* Mode Switcher when Firebase Auth is enabled */}
        {firebaseEnabled && (
          <div
            role="tablist"
            aria-label="Método de acceso"
            className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-[#FBEFF3] border border-[#EFE0E6] mb-5"
          >
            {[
              { id: 'google' as LoginTab, label: 'Google' },
              { id: 'email_link' as LoginTab, label: 'Enlace correo' },
              { id: 'password' as LoginTab, label: 'Clave' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={mode === t.id}
                onClick={() => {
                  setMode(t.id);
                  setError(null);
                  setLinkSent(false);
                }}
                className={`py-2 px-2 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                  mode === t.id
                    ? 'bg-white text-[#1F151A] shadow-2xs'
                    : 'text-[#725E67] hover:text-[#1F151A]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        )}

        {/* TAB 1: Google Sign-In (Primary, uses Google 2FA + server allowlist of 3 emails) */}
        {mode === 'google' && firebaseEnabled && (
          <div className="space-y-4">
            <button
              type="button"
              disabled={submitting}
              onClick={handleGoogleSignIn}
              className="w-full h-12 px-4 rounded-xl bg-white hover:bg-[#FBEFF3] border border-[#DFC7D0] text-[#1F151A] text-sm font-semibold flex items-center justify-center gap-3 shadow-xs disabled:opacity-60 press-tactile cursor-pointer"
            >
              <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                />
              </svg>
              {submitting ? 'Verificando cuenta...' : 'Continuar con Google'}
            </button>

            <p className="text-[11px] text-[#725E67] text-center leading-relaxed">
              Usa tu cuenta Gmail autorizada con verificación en 2 pasos de Google. Cualquier otro
              correo es rechazado automáticamente por el servidor.
            </p>
          </div>
        )}

        {/* TAB 2: One-time verification link sent to authorized email */}
        {mode === 'email_link' && firebaseEnabled && (
          <form onSubmit={handleSendEmailLink} className="space-y-4">
            <div>
              <label
                htmlFor={emailId}
                className="block text-xs font-semibold uppercase tracking-wider text-[#5A4850] mb-1.5"
              >
                Correo autorizado
              </label>
              <input
                id={emailId}
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="tu-correo-autorizado@gmail.com"
                className="w-full px-4 py-3 rounded-xl bg-white border border-[#EFE0E6] text-sm"
              />
            </div>

            {linkSent && (
              <div
                role="status"
                className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs flex items-start gap-2"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
                <span>
                  Enlace de acceso enviado. Abre tu bandeja de Gmail y toca el enlace desde este
                  mismo navegador.
                </span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-12 rounded-xl bg-[#B43D69] hover:bg-[#9B3158] disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <Mail className="w-4 h-4" />
              {submitting ? 'Enviando enlace...' : 'Enviar enlace de verificación al correo'}
            </button>
          </form>
        )}

        {/* TAB 3: Email + Password */}
        {mode === 'password' && (
          <form onSubmit={handlePasswordSubmit} className="space-y-4">
            <div>
              <label
                htmlFor={emailId}
                className="block text-xs font-semibold uppercase tracking-wider text-[#5A4850] mb-1.5"
              >
                Correo de administración
              </label>
              <input
                id={emailId}
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-4 py-3 rounded-xl bg-white border border-[#EFE0E6] text-sm"
              />
            </div>

            <div>
              <label
                htmlFor={passwordId}
                className="block text-xs font-semibold uppercase tracking-wider text-[#5A4850] mb-1.5"
              >
                Contraseña
              </label>
              <div className="relative">
                <input
                  id={passwordId}
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-4 py-3 pr-12 rounded-xl bg-white border border-[#EFE0E6] text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-lg flex items-center justify-center text-[#725E67] hover:text-[#1F151A] cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-12 rounded-xl bg-[#B43D69] hover:bg-[#9B3158] disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              {submitting ? 'Verificando acceso...' : 'Entrar al panel de carga'}
            </button>
          </form>
        )}

        {error && (
          <div
            role="alert"
            className="mt-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs"
          >
            {error}
          </div>
        )}

        {firebaseEnabled && (
          <div className="mt-5 px-3.5 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-900 flex items-center justify-center gap-2 font-medium">
            <Lock className="w-3.5 h-3.5 shrink-0 text-emerald-700" />
            <span>
              Blindado con Firebase Auth + lista cerrada de 3 correos en servidor (
              <strong>valenshopweb</strong>)
            </span>
          </div>
        )}

        {!SECURITY_CONFIG.isProduction && !firebaseEnabled && (
          <div className="mt-6 p-4 rounded-2xl bg-[#FBEFF3] border border-[#EFE0E6] text-xs text-[#6B3A4E] space-y-2">
            <div className="font-semibold uppercase tracking-wider text-[10px] text-[#9B3158]">
              Credenciales demo (solo modo local)
            </div>
            <div className="font-mono text-[11px] space-y-0.5">
              <div>Correo: {state.settings.adminEmail}</div>
              <div>Clave: {state.settings.adminPassword}</div>
            </div>
            <button
              type="button"
              onClick={() => loginAdmin(state.settings.adminEmail, state.settings.adminPassword)}
              className="w-full py-2 rounded-lg bg-white border border-[#DFC7D0] text-[#1F151A] font-semibold hover:bg-[#FDF9FA] transition-colors cursor-pointer"
            >
              Entrar en 1 clic (Demo)
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
