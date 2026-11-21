import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { db, type Role } from '../db/dexie';
import { useUIStore } from './ui';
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
  setRole: (role: Role) => void;
  logout: () => Promise<void>;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      // قرار النشر: عند توفر إعدادات السحابة يبدأ الزائر بجدار الدخول،
      // وفي الوضع المستقل (بلا Supabase) يدخل كمسؤول تجريبي محلي فورًا.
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

          // جلب الملف الشخصي والصلاحية — مع فحص التفعيل (بوابة RBAC الفعلية)
          let role: Role = 'assistant';
          let name = data.user.email?.split('@')[0] ?? 'مستخدم';

          const { data: profile } = await supabase
            .from('profiles')
            .select('role, full_name, is_active')
            .eq('id', data.user.id)
            .single();

          if (profile) {
            if (profile.is_active === false) {
              return { success: false, error: 'هذا الحساب موقوف — راجع مدير المتجر' };
            }
            role = profile.role as Role;
            if (profile.full_name) name = profile.full_name;
          } else {
            // فحص محلي في Dexie
            const localProf = await db.profiles.get(data.user.id);
            if (localProf) {
              if (!localProf.is_active) {
                return { success: false, error: 'هذا الحساب موقوف — راجع مدير المتجر' };
              }
              role = localProf.role;
              name = localProf.full_name || name;
            }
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

          // إذا كان مساعدًا، فرض وضع الخصوصية دائمًا
          if (role === 'assistant') {
            useUIStore.getState().togglePrivacy?.();
            if (!useUIStore.getState().privacyMode) useUIStore.getState().togglePrivacy();
          }

          // مزامنة فورية عند الدخول — أول سحب للبيانات بلا انتظار الـ60 ثانية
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

        if (role === 'assistant') {
          if (!useUIStore.getState().privacyMode) useUIStore.getState().togglePrivacy();
        }
      },

      setRole: (role: Role) => {
        set((s) => ({
          role,
          user: s.user ? { ...s.user, role } : null,
        }));
        if (role === 'assistant' && !useUIStore.getState().privacyMode) {
          useUIStore.getState().togglePrivacy();
        }
      },

      logout: async () => {
        try {
          if (isSupabaseConfigured) {
            await supabase.auth.signOut();
          }
        } catch {
          // تجاهل الأخطاء أوفلاين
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
      onRehydrateStorage: () => (state) => {
        if (state?.role === 'assistant' && !useUIStore.getState().privacyMode) {
          useUIStore.getState().togglePrivacy();
        }
      },
    },
  ),
);
