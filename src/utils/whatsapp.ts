/**
 * مشاركة الواتساب — بناء روابط wa.me آمنة.
 * الأرقام تُنقّى من كل ما عدا الأرقام، والنص يُشفَّر دائمًا.
 */
import { type Client, type Sale, type SaleItem } from '../db/dexie';
import { formatDZD } from './format';

/** تجهيز رقم جزائري: 05xxxxxxxx / +213xxxxxxxxx → 213xxxxxxxxx */
export function sanitizePhone(phone: string): string {
  let digits = phone.replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('0')) digits = `213${digits.slice(1)}`;
  return digits;
}

export function buildWaLink(phone: string, text: string): string {
  return `https://wa.me/${sanitizePhone(phone)}?text=${encodeURIComponent(text)}`;
}

/** رسالة تذكير ودي بالدين — لسان Algeria المسلوبي، بلا تهويل */
export function debtReminderText(client: Client, debt: number): string {
  const name = client.shop_name ? `${client.name} (${client.shop_name})` : client.name;
  return (
    `السلام عليكم ${name} 🙏\n` +
    `معكم ${'قلعة فون — بيع بالجملة'}\n\n` +
    `نتذكّركم بلطف بالرصيد المتبقي: ${formatDZD(debt)}\n` +
    `جزاكم الله خيرًا على تعاونكم — ونعمل لكم دائمًا بالأسعار الجملية.`
  );
}

/** نص مشاركة الفاتورة عبر الواتساب — ملخص مرتب */
export function invoiceShareText(sale: Sale, storeName: string): string {
  const lines = sale.items
    .map((it: SaleItem) => `• ${it.name} × ${it.qty} — ${formatDZD(it.qty * it.unit_price)}`)
    .join('\n');
  const paidLine =
    sale.remaining_amount > 0
      ? `المدفوع: ${formatDZD(sale.paid_amount)} · الباقي: ${formatDZD(sale.remaining_amount)}`
      : 'مسددة بالكامل ✅';
  const clientLine = sale.client_name?.trim() ? `العميل: ${sale.client_name.trim()}\n` : '';
  return (
    `*${storeName}*\n` +
    `فاتورة رقم: ${sale.invoice_number}\n` +
    clientLine +
    `———————————\n${lines}\n———————————\n` +
    `الإجمالي: ${formatDZD(sale.total)}\n${paidLine}`
  );
}
