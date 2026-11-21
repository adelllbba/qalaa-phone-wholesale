import { CheckCircle2, FileText, MessageCircle, Plus, Printer } from 'lucide-react';
import { type Client, type Sale } from '../db/dexie';
import { printA4Invoice, printThermalReceipt } from '../utils/print';
import { buildWaLink, invoiceShareText } from '../utils/whatsapp';
import { useSettingsStore } from '../stores/settings';
import { cn } from '../utils/cn';
import { SensitiveAmount } from './SensitiveAmount';
import { Modal } from './ui';

interface SaleSuccessModalProps {
  open: boolean;
  onClose: () => void;
  sale: Sale | null;
  client: Client | null;
  clientNewDebt: number;
  warnings: string[];
  onNewSale: () => void;
}

/** نافذة ما بعد البيع: ملخص + طباعة حرارية/A4 + واتساب + فاتورة جديدة */
export function SaleSuccessModal({
  open,
  onClose,
  sale,
  client,
  clientNewDebt,
  warnings,
  onNewSale,
}: SaleSuccessModalProps) {
  const settings = useSettingsStore();
  if (!sale) return null;

  const clientName = client
    ? client.name
    : sale.client_name?.trim()
      ? sale.client_name.trim()
      : 'عميل نقدي مباشر';
  const sharePhone = client?.whatsapp || client?.phone || '';

  const share = () => {
    const text = invoiceShareText(sale, settings.storeName);
    // الفتح متزامن داخل النقر — المتصفحات تحظر النوافذ المنبثقة بعد أي await
    if (sharePhone) {
      window.open(buildWaLink(sharePhone, text), '_blank', 'noreferrer');
    } else {
      window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noreferrer');
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="تمت الفاتورة بنجاح">
      <div className="space-y-4">
        <div className="flex items-center gap-3 rounded-lg border border-profit/40 bg-profit/5 px-3.5 py-3">
          <CheckCircle2 className="h-8 w-8 shrink-0 text-profit" strokeWidth={1.5} />
          <div className="min-w-0">
            <p className="num text-sm font-bold">فاتورة {sale.invoice_number}</p>
            <p className="truncate text-xs text-muted">
              {clientName} · {sale.items.length} صنف
            </p>
          </div>
          <SensitiveAmount value={sale.total} className="ms-auto text-lg font-bold" />
        </div>

        <div className="grid grid-cols-2 gap-2 text-[12px]">
          <div className="flex items-center justify-between rounded-md border border-line bg-bg px-2.5 py-2">
            <span className="text-muted">المدفوع</span>
            <SensitiveAmount value={sale.paid_amount} className="font-semibold text-profit" />
          </div>
          <div className="flex items-center justify-between rounded-md border border-line bg-bg px-2.5 py-2">
            <span className="text-muted">الباقي</span>
            <SensitiveAmount
              value={sale.remaining_amount}
              className={cn(sale.remaining_amount > 0 ? 'font-semibold text-debt' : 'font-semibold text-profit')}
            />
          </div>
          {client && sale.remaining_amount > 0 && (
            <div className="col-span-2 flex items-center justify-between rounded-md border border-debt/30 bg-debt/5 px-2.5 py-2">
              <span className="text-muted">دين العميل الحالي</span>
              <SensitiveAmount value={clientNewDebt} className="font-bold text-debt" />
            </div>
          )}
        </div>

        {warnings.length > 0 && (
          <ul className="space-y-1 rounded-md bg-warn/10 px-3 py-2 text-[11px] font-medium text-warn">
            {warnings.map((w, i) => (
              <li key={i}>⚠ {w}</li>
            ))}
          </ul>
        )}

        {/* أزرار المشاركة والطباعة */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => printThermalReceipt(sale, client, settings, clientNewDebt)}
            className="flex h-10 items-center justify-center gap-1.5 rounded-md border border-line bg-surface text-[13px] font-semibold text-fg transition-colors hover:bg-elevated"
          >
            <Printer className="h-4 w-4" /> طباعة حراري
          </button>
          <button
            type="button"
            onClick={() => printA4Invoice(sale, client, settings)}
            className="flex h-10 items-center justify-center gap-1.5 rounded-md border border-line bg-surface text-[13px] font-semibold text-fg transition-colors hover:bg-elevated"
          >
            <FileText className="h-4 w-4" /> طباعة A4
          </button>
          <button
            type="button"
            onClick={share}
            className="col-span-2 flex h-10 items-center justify-center gap-1.5 rounded-md bg-[#25D366]/15 text-[13px] font-bold text-[#128C4A] transition-colors hover:bg-[#25D366]/25 dark:text-[#25D366]"
          >
            <MessageCircle className="h-4 w-4" /> إرسال عبر واتساب
          </button>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={onNewSale}
            className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-md bg-primary text-sm font-bold text-white transition-opacity hover:opacity-90"
          >
            <Plus className="h-4 w-4" /> فاتورة جديدة
          </button>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 items-center rounded-md border border-line px-4 text-sm text-muted transition-colors hover:bg-elevated hover:text-fg"
          >
            إغلاق
          </button>
        </div>
      </div>
    </Modal>
  );
}
