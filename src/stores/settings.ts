import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export interface StoreSettings {
  storeName: string;
  storePhone: string;
  storeAddress: string;
  receiptFooter: string;
  thermalWidth: '80mm' | '58mm';
  updateSettings: (patch: Partial<Omit<StoreSettings, 'updateSettings' | 'resetSettings'>>) => void;
  resetSettings: () => void;
}

export const DEFAULT_SETTINGS: Omit<StoreSettings, 'updateSettings' | 'resetSettings'> = {
  storeName: 'قلعة فون — بيع بالجملة',
  storePhone: '0550 00 00 00',
  storeAddress: 'الجزائر — حي النصر، برج بوعريريج',
  receiptFooter: 'شكراً لتعاملكم معنا — البضاعة المباعة لا تُرد ولا تُستبدل بعد 48 ساعة',
  thermalWidth: '80mm',
};

/** هوية المتجر — محلية لكل جهاز (المزامنة مستقبلية عبر جدول store_settings) */
export const useSettingsStore = create<StoreSettings>()(
  persist(
    (set) => ({
      ...DEFAULT_SETTINGS,
      updateSettings: (patch) => set((state) => ({ ...state, ...patch })),
      resetSettings: () => set(DEFAULT_SETTINGS),
    }),
    {
      name: 'qalaa-settings',
    },
  ),
);
