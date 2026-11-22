import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Banknote, ScrollText, Truck } from 'lucide-react';
import { toast } from 'sonner';
import { db, type Payment, type Purchase, type Supplier } from '../db/dexie';
import { createSupplierPayment, errMsg } from '../db/ops';
import { formatDate, formatDZD, formatNumber } from '../utils/format';
import { SensitiveAmount } from './SensitiveAmount';
import { SlideOver, inputCls } from './ui';
import { cn } from '../utils/cn';

interface SupplierLedgerProps {
  open: boolean;
  onClose: () => void;
  supplier: Supplier | null;
}

interface LedgerEntry {
  id: string;
  kind: 'purchase' | 'payment';
  at: string;
  title: string;
  detail: string;
  amount: number;
  /** ما أضافه للمورد أو نقصه من رصيده */
  balanceDelta: number;
}

/** كشف حساب المورد — خط زمني يدمج فواتير الشراء والدفعات */
export function SupplierLedger({ open, onClose, supplier }: SupplierLedgerProps) {
  const purchases = useLiveQuery(
    () => (supplier ? db.purchases.where('supplier_id').equals(supplier.id).toArray() : []),
    [supplier?.id],
    [] as Purchase[],
  );
  const payments = useLiveQuery(
    () =>
      supplier
        ? db.payments.where('entity_type').equals('supplier').filter((p) => p.entity_id === supplier.id).toArray()
        : [],
    [supplier?.id],
    [] as Payment[],
  );

  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const entries = useMemo<LedgerEntry[]>(() => {
    // استبعاد المحذوفات (tombstones) — مطابقة إعادة احتساب الرصيد (تدقيق مستقل)
    const list: LedgerEntry[] = [
      ...purchases
        .filter((p) => p.sync_status !== 'deleted')
        .map<LedgerEntry>((p) => ({
          id: p.id,
          kind: 'purchase',
          at: p.created_at,
          title: 'فاتورة شراء',
          detail: `${formatNumber(p.items.length)} صنف · مدفوع ${formatDZD(p.paid_amount)}${p.remaining_amount > 0 ? ` · باقي ${formatDZD(p.remaining_amount)}` : ' · مسددة كاملة'}`,
          amount: p.total,
          balanceDelta: p.remaining_amount,
        })),
      ...payments
        .filter((p) => p.sync_status !== 'deleted')
        .map<LedgerEntry>((p) => ({
          id: p.id,
          kind: 'payment',
          at: p.created_at,
          title: 'دفعة مسجلة',
          detail: p.note || 'دفعة نقدية',
          amount: p.amount,
          balanceDelta: -p.amount,
        })),
    ];
    return list.sort((a, b) => b.at.localeCompare(a.at));
  }, [purchases, payments]);

  if (!supplier) return null;

  const savePayment = async () => {
    const n = Number(amount.replace(',', '.'));
    setBusy(true);
    try {
      await createSupplierPayment(supplier.id, n, note);
      toast.success('سُجّلت الدفعة');
      setAmount('');
      setNote('');
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const balance = supplier.total_balance;

  return (
    <SlideOver open={open} onClose={onClose} wide title={`كشف حساب — ${supplier.name}`} subtitle="الخط الزمني الكامل للمشتريات والدفعات">
      <div className="space-y-4">
        {/* الرصيد الحالي */}
        <div className="flex items-center justify-between rounded-lg border border-line bg-bg px-3.5 py-3">
          <div>
            <p className="text-xs text-muted">الرصيد المستحق للمورد</p>
            <p className="num mt-0.5 text-[11px] text-muted">
              افتتاحي: <SensitiveAmount value={supplier.opening_balance ?? 0} className="text-[11px]" />
            </p>
          </div>
          <SensitiveAmount
            value={balance}
            className={cn(
              'text-xl font-bold',
              balance > 0 && 'text-debt',
              balance < 0 && 'text-profit',
            )}
          />
        </div>

        {/* تسجيل دفعة مباشرة */}
        <div className="rounded-lg border border-line p-3">
          <p className="mb-2 flex items-center gap-1.5 text-xs font-bold text-muted">
            <Banknote className="h-3.5 w-3.5" /> تسجيل دفعة للمورد
          </p>
          <div className="flex gap-2">
            <input
              type="number"
              min={0}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="المبلغ…"
              className={cn(inputCls, 'num')}
              dir="ltr"
            />
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="ملاحظة…"
              className={cn(inputCls, 'flex-1')}
            />
            <button
              type="button"
              onClick={() => void savePayment()}
              disabled={busy || !(Number(amount.replace(',', '.')) > 0)}
              className="h-9 shrink-0 rounded-md bg-profit px-3 text-[13px] font-bold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              تسجيل
            </button>
          </div>
        </div>

        {/* الخط الزمني */}
        {entries.length === 0 ? (
          <p className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-line py-10 text-center text-sm text-muted">
            <ScrollText className="h-6 w-6" strokeWidth={1.5} />
            لا حركات بعد — أول فاتورة شراء أو دفعة تظهر هنا فورًا.
          </p>
        ) : (
          <ol className="relative space-y-0 border-s border-line ps-4">
            {entries.map((e) => (
              <li key={e.id} className="relative py-2.5">
                <span
                  className={cn(
                    'absolute -start-[21px] top-4 h-2.5 w-2.5 rounded-full border-2 border-surface',
                    e.kind === 'purchase' ? 'bg-primary' : 'bg-profit',
                  )}
                />
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-[13px] font-semibold">
                      {e.kind === 'purchase' ? (
                        <Truck className="h-3.5 w-3.5 shrink-0 text-primary" />
                      ) : (
                        <Banknote className="h-3.5 w-3.5 shrink-0 text-profit" />
                      )}
                      {e.title}
                      <span className="text-[11px] font-normal text-muted">{formatDate(e.at)}</span>
                    </p>
                    <p className="mt-0.5 truncate text-[11px] text-muted">{e.detail}</p>
                  </div>
                  <div className="shrink-0 text-end">
                    <SensitiveAmount
                      value={e.amount}
                      className={cn('text-[13px] font-bold', e.kind === 'payment' && 'text-profit')}
                    />
                    <p className="num text-[10px] text-muted">
                      الرصيد {e.balanceDelta > 0 ? '+' : ''}
                      {formatDZD(e.balanceDelta)}
                    </p>
                  </div>
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>
    </SlideOver>
  );
}
