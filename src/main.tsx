import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import { toast } from 'sonner';
import App from './App';
import './index.css';
import { applyTheme, useUIStore } from './stores/ui';

// Service Worker — إشعار واضح للمستخدم عند توفر تحديث بدل التحديث الصامت
const startSW = () => {
  const updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      toast.info('يوجد تحديث جديد للتطبيق', {
        duration: 15000,
        action: {
          label: 'تحديث الآن',
          onClick: () => void updateSW(true),
        },
      });
    },
  });
};
window.requestIdleCallback(startSW, { timeout: 3000 });

// الثيم قبل أول رسم — لا وميض فاتح
applyTheme(useUIStore.getState().theme);

// تثبيت التخزين — IndexedDB لا يُطرد تحت ضغط المساحة (أمر المستشار)
void navigator.storage?.persist?.().catch(() => undefined);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
