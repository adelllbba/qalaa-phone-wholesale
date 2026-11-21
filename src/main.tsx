import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App';
import './index.css';
import { applyTheme, useUIStore } from './stores/ui';

// Service Worker — تسجيل مؤجّل بعد أول رسم حتى لا ينافس تحميل الحزمة الأول
const startSW = () => registerSW({ immediate: true });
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
