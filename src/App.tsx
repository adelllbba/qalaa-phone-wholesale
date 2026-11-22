import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { Toaster } from 'sonner';
import { NAV_ITEMS, type PageId } from './components/layout/nav';
import { Sidebar } from './components/layout/Sidebar';
import { BottomNav } from './components/layout/BottomNav';
import { Header } from './components/layout/Header';
import { Dashboard } from './pages/Dashboard';
import { POSPage } from './pages/POS';
import { useUIStore } from './stores/ui';
import { useAuthStore } from './stores/auth';
import type { Role } from './db/dexie';
import { initSyncListeners, useSyncStore } from './services/syncEngine';
import { isSupabaseConfigured, supabase } from './lib/supabase';

// تقسيم الحزمة: الصفحات الثقيلة تُحمَّل عند الطلب فقط — أسرع رسم أول
const ProductsPage = lazy(() => import('./pages/Products').then((m) => ({ default: m.ProductsPage })));
const ClientsPage = lazy(() => import('./pages/Clients').then((m) => ({ default: m.ClientsPage })));
const SuppliersPage = lazy(() => import('./pages/Suppliers').then((m) => ({ default: m.SuppliersPage })));
const AlertsPage = lazy(() => import('./pages/Alerts').then((m) => ({ default: m.AlertsPage })));
const SettingsPage = lazy(() => import('./pages/Settings').then((m) => ({ default: m.SettingsPage })));
const LoginPage = lazy(() => import('./pages/Login').then((m) => ({ default: m.LoginPage })));

function PageFallback() {
  return (
    <div className="flex items-center justify-center py-20">
      <div className="h-8 w-8 animate-spin rounded-full border-2 border-line border-t-primary" />
    </div>
  );
}

export default function App() {
  const [page, setPage] = useState<PageId>('dashboard');
  const theme = useUIStore((s) => s.theme);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const role = useAuthStore((s) => s.role);

  // تشغيل مستمعات المزامنة التلقائية والشبكة
  useEffect(() => {
    const cleanup = initSyncListeners();
    return cleanup;
  }, []);

  // إعادة اشتقاق الجلسة والملف الشخصي من المصدر الحقيقي (تدقيق مستقل عالٍ):
  // جلسة بلا ملف فعّال = خروج — لكن خطأ الشبكة أثناء الإقلاع لا يطرد مستخدمًا
  // بجلسة محفوظة (واقع الاتصال في الجزائر — قرار المجلس)
  useEffect(() => {
    if (!isSupabaseConfigured) return;
    void supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (!session) {
        if (useAuthStore.getState().isAuthenticated) void useAuthStore.getState().logout();
        return;
      }
      // إعادة قراءة الملف: الدور والتفعيل من الخادم لا من المحفوظ
      const { data: profile, error: profileError } = await supabase
        .from('profiles')
        .select('role, is_active')
        .eq('id', session.user.id)
        .single();
      const st = useAuthStore.getState();
      if (profileError) {
        // خطأ شبكة/خدمة — الجلسة المحفوظة تبقى (أوفلاين متسامح) والمزامنة تعيد المحاولة
        return;
      }
      if (!profile || profile.is_active === false) {
        // الصف غائب فعلاً أو الحساب موقوف — خروج صريح
        void st.logout();
        return;
      }
      if (st.role !== profile.role) st.setRole(profile.role as Role);
      // جلسة صالحة وملف فعّال — سحب فوري لأي تحديثات جاءت من الأجهزة الأخرى
      void useSyncStore.getState().syncNow();
    });
  }, []);

  // منع المساعد من دخول صفحة الموردين والمشتريات
  useEffect(() => {
    if (role === 'assistant' && page === 'suppliers') {
      setPage('dashboard');
    }
  }, [role, page]);

  const navigate = useCallback(
    (p: PageId) => {
      if (role === 'assistant' && p === 'suppliers') {
        return;
      }
      setPage(p);
      window.scrollTo({ top: 0 });
    },
    [role],
  );

  if (!isAuthenticated) {
    return (
      <div className="min-h-dvh bg-bg text-fg">
        <Suspense fallback={<PageFallback />}>
          <LoginPage />
        </Suspense>
        <Toaster position="top-center" dir="rtl" theme={theme} />
      </div>
    );
  }

  const title = NAV_ITEMS.find((n) => n.id === page)?.label ?? 'قلعة فون';

  const renderPage = () => {
    switch (page) {
      case 'dashboard':
        return <Dashboard onNavigate={navigate} />;
      case 'pos':
        return <POSPage />;
      case 'products':
        return <ProductsPage />;
      case 'clients':
        return <ClientsPage />;
      case 'suppliers':
        return <SuppliersPage />;
      case 'alerts':
        return <AlertsPage />;
      case 'settings':
        return <SettingsPage />;
      default:
        return <Dashboard onNavigate={navigate} />;
    }
  };

  return (
    <div className="min-h-dvh bg-bg text-fg">
      <div className="flex min-h-dvh">
        <Sidebar page={page} onNavigate={navigate} />
        <div className="flex min-w-0 flex-1 flex-col">
          <Header title={title} />
          <main className="flex-1 px-4 pb-28 pt-4 md:px-6 md:pb-8">
            <Suspense fallback={<PageFallback />}>{renderPage()}</Suspense>
          </main>
        </div>
      </div>
      <BottomNav page={page} onNavigate={navigate} />
      <Toaster position="top-center" dir="rtl" theme={theme} />
    </div>
  );
}
