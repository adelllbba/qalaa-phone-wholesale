/**
 * أدوات التنسيق — الدينار الجزائري والتواريخ.
 * قرار تنسيق مُوثّق: فواصل en-US (مثال "14,500 د.ج" حرفيًا)،
 * أرقام لاتينية (عرف السوق الجزائي)، والعملة لاحقة نصية حرفية — لا style:'currency'
 * لأن موضعها يتقلب بين المتصفحات.
 */
const nfAmount = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const nfInt = new Intl.NumberFormat('en-US');

/** مبلغ بالدينار: 14500 → "14,500 د.ج" — أعداد صحيحة تُعرض بلا كسور */
export function formatDZD(amount: number): string {
  if (!Number.isFinite(amount)) return '— د.ج';
  const clean = Math.abs(amount % 1) < 0.005 ? Math.round(amount) : amount;
  return `${nfAmount.format(clean)} د.ج`;
}

export function formatNumber(n: number): string {
  return Number.isFinite(n) ? nfInt.format(n) : '—';
}

/** تاريخ مختصر عربي */
export function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('ar-DZ', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

/** مفتاح اليوم المحلي YYYY-MM-DD — يخدم مقارنات created_at النصية (ISO) */
export function todayKey(d: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** بداية النطاق الزمني ISO — للفلاتر اللحظية في لوحة القيادة */
export function rangeStartISO(range: 'today' | 'week' | 'month' | 'all'): string {
  const d = new Date();
  if (range === 'today') {
    d.setHours(0, 0, 0, 0);
  } else if (range === 'week') {
    d.setDate(d.getDate() - 6);
    d.setHours(0, 0, 0, 0);
  } else if (range === 'month') {
    d.setDate(d.getDate() - 29);
    d.setHours(0, 0, 0, 0);
  } else {
    return '';
  }
  return d.toISOString();
}
