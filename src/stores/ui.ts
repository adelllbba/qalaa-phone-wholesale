import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type Theme = 'dark' | 'light';

/** إجراء معلق يفتح نافذة على صفحة الهدف عند وصولها (أزرار لوحة القيادة السريعة) */
export type PendingAction = 'new-payment' | 'new-client' | 'new-purchase' | 'new-product' | 'new-supplier-payment' | null;

interface UIState {
  theme: Theme;
  privacyMode: boolean;
  sidebarCollapsed: boolean;
  pendingAction: PendingAction;
  setTheme: (t: Theme) => void;
  toggleTheme: () => void;
  togglePrivacy: () => void;
  toggleSidebar: () => void;
  setPendingAction: (a: PendingAction) => void;
}

/** يطبّق الثيم على جذر المستند — مصدر الحقيقة واحد */
export function applyTheme(t: Theme): void {
  document.documentElement.classList.toggle('dark', t === 'dark');
}

export const useUIStore = create<UIState>()(
  persist(
    (set, get) => ({
      theme: 'dark',
      privacyMode: false,
      sidebarCollapsed: false,
      pendingAction: null,
      setTheme: (t) => {
        set({ theme: t });
        applyTheme(t);
      },
      toggleTheme: () => get().setTheme(get().theme === 'dark' ? 'light' : 'dark'),
      togglePrivacy: () => set((s) => ({ privacyMode: !s.privacyMode })),
      toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
      setPendingAction: (a) => set({ pendingAction: a }),
    }),
    {
      name: 'qalaa-ui',
      partialize: (s) => ({ theme: s.theme, privacyMode: s.privacyMode, sidebarCollapsed: s.sidebarCollapsed }),
      onRehydrateStorage: () => (state) => {
        if (state) applyTheme(state.theme);
      },
    },
  ),
);
