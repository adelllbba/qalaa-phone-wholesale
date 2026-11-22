import { type Client, type Sale, type Supplier } from '../db/dexie';
import { type StoreSettings } from '../stores/settings';
import { formatDate, formatDZD, formatNumber } from './format';

/** تهريب HTML — كل نص قادم من المستخدم يمر عبرها قبل دخول قوالب الطباعة (فحص أمني) */
const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);

interface PrintDocOptions {
  title: string;
  htmlContent: string;
  styles: string;
}

/** طباعة عبر iframe معزول — الورق أبيض دائمًا، ألوان الوضع الداكن لا تتسرب إليه */
function printDocument({ title, htmlContent, styles }: PrintDocOptions): void {
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.top = '-9999px';
  iframe.style.left = '-9999px';
  iframe.style.width = '0px';
  iframe.style.height = '0px';
  iframe.style.border = 'none';

  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    return;
  }

  doc.open();
  doc.write(`
    <!DOCTYPE html>
    <html lang="ar" dir="rtl">
      <head>
        <meta charset="utf-8" />
        <title>${esc(title)}</title>
        <style>
          /* الخط من حزم التطبيق نفسها (نفس الأصل) — لا اعتماد على Google Fonts
             ولا مهلة ثابتة: انتظار document.fonts.ready بمهلة احتياطية (تدقيق مستقل) */
          @font-face {
            font-family: 'IBM Plex Sans Arabic';
            src: local('IBM Plex Sans Arabic'), local('IBM Plex Sans Arabic Arabic');
            font-weight: 400 700;
          }
          * {
            box-sizing: border-box;
            margin: 0;
            padding: 0;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          body {
            font-family: 'IBM Plex Sans Arabic', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            background: #ffffff !important;
            color: #000000 !important;
            line-height: 1.4;
          }
          .num {
            font-variant-numeric: tabular-nums;
            font-feature-settings: 'tnum' 1;
            font-family: inherit;
          }
          ${styles}
        </style>
      </head>
      <body>
        ${htmlContent}
      </body>
    </html>
  `);
  doc.close();

  // انتظار الخطوط (document.fonts.ready) بمهلة احتياطية 3 ثوانٍ — ثم الطباعة
  const win = iframe.contentWindow;
  void (win?.document as Document & { fonts?: FontFaceSet })?.fonts?.ready.catch(() => undefined);
  const printNow = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch (e) {
      if (import.meta.env.DEV) console.error('Print failed:', e);
    } finally {
      // إزالة الـ iframe بعد إغلاق نافذة الطباعة
      setTimeout(() => {
        if (document.body.contains(iframe)) {
          document.body.removeChild(iframe);
        }
      }, 1000);
    }
  };
  const fontsReady = (win?.document as Document & { fonts?: FontFaceSet })?.fonts?.ready;
  if (fontsReady) {
    fontsReady.then(() => setTimeout(printNow, 120)).catch(() => setTimeout(printNow, 800));
  } else {
    setTimeout(printNow, 800);
  }
}

/* ============================================================
   قالب أ: الإيصال الحراري (80mm أو 58mm)
   ============================================================ */

export function printThermalReceipt(
  sale: Sale,
  client: Client | null,
  settings: StoreSettings,
  clientNewDebt?: number,
): void {
  const is58 = settings.thermalWidth === '58mm';
  const width = is58 ? '58mm' : '80mm';

  const styles = `
    @page { size: ${width} auto; margin: 0; }
    body { width: ${width}; padding: 6px 8px; font-size: ${is58 ? '10px' : '11px'}; }
    .store-name { font-size: ${is58 ? '13px' : '15px'}; font-weight: 700; }
    .divider { border-top: 1px dashed #000; margin: 5px 0; }
    .flex-between { display: flex; justify-content: space-between; gap: 6px; }
    .items-table { width: 100%; border-collapse: collapse; }
    .items-table td { padding: 1.5px 0; vertical-align: top; }
    .bold { font-weight: 700; }
    .debt-banner {
      font-weight: 700;
      border: 1px solid #000;
      padding: 3px 6px;
      margin-top: 4px;
      text-align: center;
    }
    .footer { text-align: center; font-size: 9px; margin-top: 6px; }
  `;

  const clientName = client
    ? `${client.name}${client.shop_name ? ` (${client.shop_name})` : ''}`
    : sale.client_name?.trim()
      ? sale.client_name.trim()
      : 'عميل نقدي مباشر';

  const itemsHtml = sale.items
    .map((item, idx) => {
      const lineTotal = item.qty * item.unit_price;
      const unitText = item.qty_cartons ? ` (${item.qty_cartons}ك)` : '';
      return `
        <tr>
          <td class="text-start" style="width: 48%;">
            <div class="bold">${idx + 1}. ${esc(item.name)}</div>
            <div style="font-size: 9px; color: #333;">${formatNumber(item.qty)}ق${unitText} × ${formatDZD(item.unit_price)}</div>
          </td>
          <td class="text-end num bold" style="width: 52%; vertical-align: bottom;">
            ${formatDZD(lineTotal)}
          </td>
        </tr>
      `;
    })
    .join('');

  const html = `
    <div class="text-center">
      <div class="store-name">${esc(settings.storeName)}</div>
      ${settings.storePhone ? `<div>هاتف: <span class="num">${esc(settings.storePhone)}</span></div>` : ''}
      ${settings.storeAddress ? `<div>${esc(settings.storeAddress)}</div>` : ''}
    </div>

    <div class="divider"></div>

    <div class="flex-between">
      <span>رقم الفاتورة:</span>
      <span class="num bold">${esc(sale.invoice_number)}</span>
    </div>
    <div class="flex-between">
      <span>التاريخ:</span>
      <span class="num">${formatDate(sale.created_at)}</span>
    </div>
    <div class="flex-between">
      <span>العميل:</span>
      <span class="bold">${esc(clientName)}</span>
    </div>

    <div class="divider"></div>

    <table class="items-table">
      <thead>
        <tr>
          <th class="text-start">الصنف والكمية</th>
          <th class="text-end">الإجمالي</th>
        </tr>
      </thead>
      <tbody>
        ${itemsHtml}
      </tbody>
    </table>

    <div class="divider"></div>

    <div class="flex-between">
      <span>المجموع الفرعي:</span>
      <span class="num">${formatDZD(sale.subtotal)}</span>
    </div>
    ${sale.discount > 0 ? `<div class="flex-between"><span>الخصم:</span><span class="num">-${formatDZD(sale.discount)}</span></div>` : ''}
    <div class="flex-between bold" style="font-size: ${is58 ? '12px' : '13px'};">
      <span>الإجمالي:</span>
      <span class="num">${formatDZD(sale.total)}</span>
    </div>
    <div class="flex-between">
      <span>المدفوع:</span>
      <span class="num">${formatDZD(sale.paid_amount)}</span>
    </div>
    ${sale.remaining_amount > 0 ? `<div class="flex-between"><span>الباقي:</span><span class="num bold">${formatDZD(sale.remaining_amount)}</span></div>` : ''}
    ${clientNewDebt !== undefined && clientNewDebt > 0 ? `<div class="debt-banner num">دين العميل الحالي: ${formatDZD(clientNewDebt)}</div>` : ''}
    <div class="footer">${esc(settings.receiptFooter)}</div>
  `;

  printDocument({ title: `فاتورة-${sale.invoice_number}`, htmlContent: html, styles });
}

/* ============================================================
   قالب ب: فاتورة A4 الرسمية
   ============================================================ */

export function printA4Invoice(sale: Sale, client: Client | null, settings: StoreSettings): void {
  const clientName = client
    ? `${client.name}${client.shop_name ? ` — ${client.shop_name}` : ''}`
    : sale.client_name?.trim()
      ? sale.client_name.trim()
      : 'عميل نقدي مباشر';

  const styles = `
    @page { size: A4; margin: 12mm; }
    body { padding: 0; font-size: 12px; }
    .header { text-align: center; border: 2px solid #000; padding: 10px; }
    .store-title { font-size: 20px; font-weight: 700; }
    .meta-grid { display: flex; justify-content: space-between; margin-top: 10px; gap: 10px; }
    .meta-box { border: 1px solid #000; padding: 8px 12px; flex: 1; }
    .meta-box h4 { font-size: 11px; color: #333; margin-bottom: 4px; }
    .items-table { width: 100%; border-collapse: collapse; margin-top: 12px; }
    .items-table th, .items-table td { border: 1px solid #000; padding: 6px 8px; text-align: center; }
    .items-table th { background: #f0f0f0; font-size: 11px; }
    .totals { margin-top: 12px; margin-inline-start: auto; width: 260px; }
    .totals-row { display: flex; justify-content: space-between; padding: 4px 10px; }
    .totals-row.grand { border-top: 2px solid #000; border-bottom: 2px solid #000; font-weight: 700; font-size: 14px; }
    .signatures { display: flex; justify-content: space-between; margin-top: 40px; padding: 0 30px; }
    .signature { text-align: center; width: 200px; }
    .signature .line { border-top: 1px solid #000; margin-top: 30px; padding-top: 4px; font-size: 11px; }
    .footer { text-align: center; font-size: 10px; color: #333; margin-top: 16px; }
  `;

  const itemsHtml = sale.items
    .map((item, idx) => {
      // الجدول بالقطع دائمًا (المعادلة: القطع × سعر القطعة) — عدد الكراتين ملاحظة مستقلة
      const lineTotal = item.qty * item.unit_price;
      const cartonNote = item.qty_cartons
        ? ` <span style="font-size: 9px; color: #333;">(${formatNumber(item.qty_cartons)} كرطونة)</span>`
        : '';
      return `
        <tr>
          <td class="num">${idx + 1}</td>
          <td style="text-align: start;">${esc(item.name)}${cartonNote}</td>
          <td>قطعة</td>
          <td class="num">${formatNumber(item.qty)}</td>
          <td class="num">${formatDZD(item.unit_price)}</td>
          <td class="num bold">${formatDZD(lineTotal)}</td>
        </tr>
      `;
    })
    .join('');

  const html = `
    <div class="header">
      <div class="store-title">${esc(settings.storeName)}</div>
      ${settings.storePhone ? `<div>الهاتف: <span class="num">${esc(settings.storePhone)}</span> · ${esc(settings.storeAddress)}</div>` : ''}
    </div>

    <div class="meta-grid">
      <div class="meta-box">
        <h4>بيانات العميل</h4>
        <div style="font-weight: 700;">${esc(clientName)}</div>
        ${client?.phone ? `<div class="num">هاتف: ${esc(client.phone)}</div>` : ''}
      </div>
      <div class="meta-box">
        <h4>بيانات الفاتورة</h4>
        <div>رقم: <span class="num" style="font-weight: 700;">${esc(sale.invoice_number)}</span></div>
        <div>التاريخ: <span class="num">${formatDate(sale.created_at)}</span></div>
      </div>
    </div>

    <table class="items-table">
      <thead>
        <tr>
          <th style="width: 6%;">#</th>
          <th style="width: 38%;">الصنف</th>
          <th style="width: 12%;">الوحدة</th>
          <th style="width: 12%;">الكمية</th>
          <th style="width: 16%;">سعر الوحدة</th>
          <th style="width: 16%;">الإجمالي</th>
        </tr>
      </thead>
      <tbody>
        ${itemsHtml}
      </tbody>
    </table>

    <div class="totals">
      <div class="totals-row"><span>المجموع الفرعي</span><span class="num">${formatDZD(sale.subtotal)}</span></div>
      ${sale.discount > 0 ? `<div class="totals-row"><span>الخصم</span><span class="num">-${formatDZD(sale.discount)}</span></div>` : ''}
      <div class="totals-row grand"><span>الإجمالي</span><span class="num">${formatDZD(sale.total)}</span></div>
      <div class="totals-row"><span>المدفوع</span><span class="num">${formatDZD(sale.paid_amount)}</span></div>
      ${sale.remaining_amount > 0 ? `<div class="totals-row"><span>الباقي</span><span class="num bold">${formatDZD(sale.remaining_amount)}</span></div>` : ''}
    </div>

    <div class="signatures">
      <div class="signature"><div class="line">توقيع البائع</div></div>
      <div class="signature"><div class="line">توقيع العميل</div></div>
    </div>

    <div class="footer">${esc(settings.receiptFooter)}</div>
  `;

  printDocument({ title: `فاتورة-${sale.invoice_number}`, htmlContent: html, styles });
}

/* ============================================================
   قالب ج: وصل استلام دفعة (حراري)
   ============================================================ */

export function printPaymentReceipt(
  payment: { amount: number; note: string; created_at: string },
  client: Client,
  settings: StoreSettings,
  clientNewDebt: number,
): void {
  const is58 = settings.thermalWidth === '58mm';
  const width = is58 ? '58mm' : '80mm';

  const styles = `
    @page { size: ${width} auto; margin: 0; }
    body { width: ${width}; padding: 6px 8px; font-size: ${is58 ? '10px' : '11px'}; }
    .store-name { font-size: ${is58 ? '13px' : '15px'}; font-weight: 700; text-align: center; }
    .divider { border-top: 1px dashed #000; margin: 5px 0; }
    .flex-between { display: flex; justify-content: space-between; gap: 6px; }
    .banner {
      font-weight: 700; font-size: ${is58 ? '12px' : '14px'};
      border: 1px solid #000; padding: 5px; margin: 5px 0; text-align: center;
    }
    .footer { text-align: center; font-size: 9px; margin-top: 6px; }
  `;

  const html = `
    <div class="store-name">${esc(settings.storeName)}</div>
    ${settings.storePhone ? `<div style="text-align:center;">هاتف: <span class="num">${esc(settings.storePhone)}</span></div>` : ''}

    <div class="divider"></div>
    <div class="banner">وصل استلام دفعة</div>

    <div class="flex-between"><span>العميل:</span><span class="bold">${esc(client.name)}</span></div>
    ${client.shop_name ? `<div class="flex-between"><span>المحل:</span><span>${esc(client.shop_name)}</span></div>` : ''}
    <div class="flex-between"><span>التاريخ:</span><span class="num">${formatDate(payment.created_at)}</span></div>

    <div class="divider"></div>
    <div class="banner num">${formatDZD(payment.amount)}</div>
    ${payment.note ? `<div class="flex-between"><span>ملاحظة:</span><span>${esc(payment.note)}</span></div>` : ''}
    <div class="flex-between"><span>الرصيد الحالي:</span><span class="num bold">${formatDZD(clientNewDebt)}</span></div>

    <div class="divider"></div>
    <div class="footer">${esc(settings.receiptFooter)}</div>
  `;

  printDocument({ title: `وصل-دفعة-${client.name}`, htmlContent: html, styles });
}

/** وصل دفعة مورد — نفس محرك الإيصال الحراري بصياغة الموردين (المجلس 5) */
export function printSupplierPaymentReceipt(
  payment: { amount: number; note: string; created_at: string },
  supplier: Supplier,
  settings: StoreSettings,
  supplierNewBalance: number,
): void {
  const is58 = settings.thermalWidth === '58mm';
  const width = is58 ? '58mm' : '80mm';

  const styles = `
    @page { size: ${width} auto; margin: 0; }
    body { width: ${width}; padding: 6px 8px; font-size: ${is58 ? '10px' : '11px'}; }
    .store-name { font-size: ${is58 ? '13px' : '15px'}; font-weight: 700; text-align: center; }
    .divider { border-top: 1px dashed #000; margin: 5px 0; }
    .flex-between { display: flex; justify-content: space-between; gap: 6px; }
    .banner {
      font-weight: 700; font-size: ${is58 ? '12px' : '14px'};
      border: 1px solid #000; padding: 5px; margin: 5px 0; text-align: center;
    }
    .footer { text-align: center; font-size: 9px; margin-top: 6px; }
  `;

  const html = `
    <div class="store-name">${esc(settings.storeName)}</div>
    ${settings.storePhone ? `<div style="text-align:center;">هاتف: <span class="num">${esc(settings.storePhone)}</span></div>` : ''}

    <div class="divider"></div>
    <div class="banner">وصل تسديد دفعة — مورد</div>

    <div class="flex-between"><span>المورد:</span><span class="bold">${esc(supplier.name)}</span></div>
    <div class="flex-between"><span>التاريخ:</span><span class="num">${formatDate(payment.created_at)}</span></div>

    <div class="divider"></div>
    <div class="banner num">${formatDZD(payment.amount)}</div>
    ${payment.note ? `<div class="flex-between"><span>ملاحظة:</span><span>${esc(payment.note)}</span></div>` : ''}
    <div class="flex-between"><span>الرصيد الحالي:</span><span class="num bold">${formatDZD(supplierNewBalance)}</span></div>

    <div class="divider"></div>
    <div class="footer">${esc(settings.receiptFooter)}</div>
  `;

  printDocument({ title: `وصل-دفعة-${supplier.name}`, htmlContent: html, styles });
}
