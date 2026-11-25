import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { db, type Role } from '../db/dexie';
import { useSyncStore } from '../services/syncEngine';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: Role;
}

interface AuthState {
  user: AuthUser | null;
  role: Role;
  isAuthenticated: boolean;
  isDemoMode: boolean;
  loginWithSupabase: (email: string, pass: string) => Promise<{ success: boolean; error?: string }>;
  loginAsDemo: (role?: Role, name?: string) => void;
  refreshProfileFromServer: () => Promise<void>;
  logout: () => Promise<void>;
}

async function clearAllLocalData(): Promise<void> {
  await Promise.all(db.tables.map((t) => t.clear()));
  useSyncStore.getState().resetWatermark();
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      user: isSupabaseConfigured
        ? null
        : {
            id: 'demo-admin-id',
            email: 'admin@qalaaphone.dz',
            name: 'مدير المتجر',
            role: 'admin',
          },
      role: isSupabaseConfigured ? 'assistant' : 'admin',
      isAuthenticated: !isSupabaseConfigured,
      isDemoMode: !isSupabaseConfigured,

      loginWithSupabase: async (email, password) => {
        if (!isSupabaseConfigured) {
          return {
            success: false,
            error: 'خدمة Supabase غير مهيأة — يرجى ضبط VITE_SUPABASE_URL و VITE_SUPABASE_ANON_KEY أو استخدام الدخول التجريبي',
          };
        }

        try {
          const { data, error } = await supabase.auth.signInWithPassword({
            email: email.trim(),
            password,
          });

          if (error) {
            return { success: false, error: error.message };
          }

          if (!data.user) {
            return { success: false, error: 'تعذر العثور على بيانات المستخدم' };
          }

          let role: Role = 'assistant';
          let name = data.user.email?.split('@')[0] ?? 'مستخدم';

          const { data: profile } = await supabase
            .from('profiles')
            .select('role, full_name, is_active')
            .eq('id', data.user.id)
            .single();

          if (profile) {
            if (profile.is_active === false) {
              await supabase.auth.signOut().catch(() => undefined);
              return { success: false, error: 'هذا الحساب موقوف — راجع مدير المتجر' };
            }
            role = profile.role as Role;
            if (profile.full_name) name = profile.full_name;
          } else {
            const localProf = await db.profiles.get(data.user.id);
            if (localProf) {
              if (localProf.is_active === false) {
                await supabase.auth.signOut().catch(() => undefined);
                return { success: false, error: 'هذا الحساب موقوف — راجع مدير المتجر' };
              }
              role = localProf.role;
              name = localProf.full_name || name;
            } else {
              await supabase.auth.signOut().catch(() => undefined);
              return { success: false, error: 'لا ملف شخصي لهذا الحساب — أنشئه من لوحة المدير أولًا' };
            }
          }

          const prevUserId = get().user?.id;
          if (prevUserId && prevUserId !== data.user.id) {
            await clearAllLocalData();
          }

          // عزل المساعد: لا تبقى جداول الموردين أو المشتريات أو التدقيق مخزنة محليًا
          if (role === 'assistant') {
            await Promise.all([db.suppliers.clear(), db.purchases.clear(), db.audit_logs.clear()]);
          }

          const authUser: AuthUser = {
            id: data.user.id,
            email: data.user.email ?? email,
            name,
            role,
          };

          set({
            user: authUser,
            role,
            isAuthenticated: true,
            isDemoMode: false,
          });

          void useSyncStore.getState().syncNow();

          return { success: true };
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : 'حدث خطأ أثناء تسجيل الدخول';
          return { success: false, error: msg };
        }
      },

      loginAsDemo: (role: Role = 'admin', name = '') => {
        const defaultName = role === 'admin' ? 'مدير النظام (تجريبي)' : 'المساعد التجريبي';
        const user: AuthUser = {
          id: role === 'admin' ? 'demo-admin-id' : 'demo-assistant-id',
          email: role === 'admin' ? 'admin@qalaaphone.dz' : 'assistant@qalaaphone.dz',
          name: name.trim() || defaultName,
          role,
        };

        set({
          user,
          role,
          isAuthenticated: true,
          isDemoMode: true,
        });
      },

      refreshProfileFromServer: async () => {
        if (!isSupabaseConfigured || get().isDemoMode) return;
        const { data: sessionData } = await supabase.auth.getSession();
        if (!sessionData.session) {
          await get().logout();
          return;
        }
        if (typeof navigator !== 'undefined' && !navigator.onLine) return;

        const { data: profile } = await supabase
          .from('profiles')
          .select('role, full_name, is_active')
          .eq('id', sessionData.session.user.id)
          .single();

        if (!profile) return;
        if (profile.is_active === false) {
          await get().logout();
          return;
        }

        const serverRole = profile.role as Role;
        const currentUser = get().user;
        if (currentUser && (currentUser.role !== serverRole || get().role !== serverRole)) {
          if (serverRole === 'assistant') {
            await Promise.all([db.suppliers.clear(), db.purchases.clear(), db.audit_logs.clear()]);
          }
          set({
            role: serverRole,
            user: {
              ...currentUser,
              role: serverRole,
              name: profile.full_name || currentUser.name,
            },
          });
        }
      },

      logout: async () => {
        const wasCloud = isSupabaseConfigured && !get().isDemoMode;
        try {
          if (isSupabaseConfigured) {
            await supabase.auth.signOut();
          }
        } catch {
          // تجاهل الأخطاء أوفلاين
        }

        if (wasCloud) {
          await clearAllLocalData().catch(() => undefined);
        }

        set({
          user: null,
          role: 'assistant',
          isAuthenticated: false,
        });
      },
    }),
    {
      name: 'qalaa-auth',
    },
  ),
);
