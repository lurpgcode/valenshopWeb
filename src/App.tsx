import React, { Component, Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { StoreProvider } from './context/StoreContext';
import { StorefrontPage } from './pages/StorefrontPage';
import { ToastContainer } from './components/Toast';
import { SECURITY_CONFIG, isAuthorizedAdminDevice } from './config/securityConfig';

const AdminDashboardPage = lazy(() =>
  import('./pages/AdminDashboardPage').then((m) => ({ default: m.AdminDashboardPage }))
);

interface ErrorBoundaryState {
  hasError: boolean;
}

class AppErrorBoundary extends Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#FDF9FA] flex items-center justify-center p-6 text-center">
          <div className="max-w-md bg-white border border-[#EFE0E6] rounded-3xl p-7 space-y-4 shadow-sm">
            <h1 className="text-2xl font-editorial font-bold text-[#1F151A]">
              Algo salió mal al mostrar esta vista
            </h1>
            <p className="text-sm text-[#725E67]">
              Recarga la página para continuar. Tus productos y pedidos siguen seguros.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 rounded-full bg-[#B43D69] hover:bg-[#9B3158] text-white text-xs font-semibold cursor-pointer"
            >
              Recargar tienda
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const ProtectedAdminRoute: React.FC = () => {
  if (SECURITY_CONFIG.disableAdminPanel) {
    return <Navigate to="/" replace />;
  }
  if (!isAuthorizedAdminDevice()) {
    return <Navigate to="/" replace />;
  }
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#FDF9FA] flex items-center justify-center text-sm text-[#725E67]">
          Cargando panel privado...
        </div>
      }
    >
      <AdminDashboardPage />
    </Suspense>
  );
};

export const App: React.FC = () => {
  return (
    <AppErrorBoundary>
      <StoreProvider>
        <BrowserRouter>
          <Routes>
            {SECURITY_CONFIG.adminOnlySite ? (
              <>
                {/* Web 2 dedicada exclusivamente al Panel de Administración */}
                <Route path="/" element={<ProtectedAdminRoute />} />
                <Route path={SECURITY_CONFIG.adminSecretPath} element={<ProtectedAdminRoute />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </>
            ) : (
              <>
                {/* Enlace 1: Catálogo Público de Valen Shop */}
                <Route path="/" element={<StorefrontPage />} />
                <Route path="/tienda" element={<StorefrontPage />} />

                {/* Ruta /admin bloqueada públicamente -> redirige silenciosamente a la tienda */}
                <Route path="/admin" element={<Navigate to="/" replace />} />
                <Route path="/admin/*" element={<Navigate to="/" replace />} />

                {/* Enlace 2: Ruta secreta privada + verificación de dispositivo autorizado */}
                <Route path={SECURITY_CONFIG.adminSecretPath} element={<ProtectedAdminRoute />} />

                <Route path="*" element={<Navigate to="/" replace />} />
              </>
            )}
          </Routes>
          <ToastContainer />
        </BrowserRouter>
      </StoreProvider>
    </AppErrorBoundary>
  );
};

export default App;
