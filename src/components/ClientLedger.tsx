import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Banknote, Printer, ScrollText, ShoppingCart } from 'lucide-react';
import { toast } from 'sonner';
import { db, type Client, type Payment, type Sale } from '../db/dexie';
import { createClientPayment, errMsg, recomputeClientDebt } from '../db/ops';
import { formatDate, formatDZD } from '../utils/format';
import { buildWaLink, debtReminderText } from '../utils/whatsapp';
import { printA4Invoice, printThermalReceipt } from '../utils/print';
import { useSettingsStore } from '../stores/settings';
import { SensitiveAmount } from './SensitiveAmount';
import { SlideOver, inputCls } from './ui';
import { cn } from '../utils/cn';

interface ClientLedgerProps {
  open: boolean;
  onClose: () => void;
  client: Client | null;
}

interface LedgerEntry {
  id: string;
  kind: 'sale' | 'payment' | 'opening';
  at: string;
  title: string;
  detail: string;
  amount: number;
  balanceDelta: number;
}

/** كشف حساب العميل — خط زمني: الافتتاحي + المبيعات + الدفعات، مع إعادة الطباعة والواتساب */
export function ClientLedger({ open, onClose, client }: ClientLedgerProps) {
  const sales = useLiveQuery(
    () => (client ? db.sales.where('client_id').equals(client.id).toArray() : []),
    [client?.id],
    [] as Sale[],
  );
  const payments = useLiveQuery(
    () =>
      client
        ? db.payments.where('entity_type').equals('client').filter((p) => p.entity_id === client.id).toArray()
        : [],
    [client?.id],
    [] as Payment[],
  );
  const settings = useSettingsStore();

  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const entries = useMemo<LedgerEntry[]>(() => {
    if (!client) return [];
    const list: LedgerEntry[] = [];
    if ((client.opening_balance ?? 0) > 0) {
      list.push({
        id: 'opening',
        kind: 'opening',
        at: client.updated_at,
        title: 'رصيد افتتاحي',
        detail: 'دين قديم قبل استعمال النظام',
        amount: client.opening_balance ?? 0,
        balanceDelta: client.opening_balance ?? 0,
      });
    }
    for (const s of sales) {
      if (s.sync_status === 'deleted') continue;
      list.push({
        id: s.id,
        kind: 'sale',
        at: s.created_at,
        title: `فاتورة ${s.invoice_number}`,
        detail: `${s.items.length} صنف · مدفوع ${formatDZD(s.paid_amount)}${s.remaining_amount > 0 ? ` · باقي ${formatDZD(s.remaining_amount)}` : ' · مسددة كاملة'}`,
        amount: s.total,
        balanceDelta: s.remaining_amount,
      });
    }
    for (const p of payments) {
      if (p.sync_status === 'deleted') continue;
      list.push({
        id: p.id,
        kind: 'payment',
        at: p.created_at,
        title: 'دفعة مسجلة',
        detail: p.note || 'دفعة نقدية',
        amount: p.amount,
        balanceDelta: -p.amount,
      });
    }
    return list.sort((a, b) => b.at.localeCompare(a.at));
  }, [client, sales, payments]);

  if (!client) return null;

  const savePayment = async () => {
    const n = Number(amount.replace(',', '.'));
    setBusy(true);
    try {
      await createClientPayment(client.id, n, note);
      const newDebt = await recomputeClientDebt(client.id);
      toast.success(`سُجّلت الدفعة — الدين الآن ${formatDZD(newDebt ?? client.total_debt - n)}`);
      setAmount('');
      setNote('');
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const debt = client.total_debt;

  return (
    <SlideOver open={open} onClose={onClose} wide title={`كشف حساب — ${client.name}`} subtitle="الخط الزمني الكامل للفواتير والدفعات">
      <div className="space-y-4">
        {/* الرصيد الحالي */}
        <div className="flex items-center justify-between rounded-lg border border-line bg-bg px-3.5 py-3">
          <div>
            <p className="text-xs text-muted">دين العميل الحالي</p>
            <p className="num mt-0.5 text-[11px] text-muted">
              افتتاحي: <SensitiveAmount value={client.opening_balance ?? 0} className="text-[11px]" />
            </p>
          </div>
          <SensitiveAmount
            value={debt}
            className={cn('text-xl font-bold', debt > 0 && 'text-debt', debt < 0 && 'text-profit')}
          />
        </div>

        {/* تسجيل دفعة مباشرة */}
        <div className="rounded-lg border border-line p-3">
          <p className="mb-2 flex items-center gap-1.5 text-xs font-bold text-muted">
            <Banknote className="h-3.5 w-3.5" /> تسجيل دفعة سريعة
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
          {client.whatsapp && (
            <a
              href={buildWaLink(client.whatsapp, debtReminderText(client, debt))}
              target="_blank"
              rel="noreferrer"
              className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-profit hover:underline"
            >
              إرسال تذكير واتساب بالرصيد الحالي
            </a>
          )}
        </div>

        {/* الخط الزمني */}
        {entries.length === 0 ? (
          <p className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-line py-10 text-center text-sm text-muted">
            <ScrollText className="h-6 w-6" strokeWidth={1.5} />
            لا حركات بعد — أول فاتورة أو دفعة تظهر هنا فورًا.
          </p>
        ) : (
          <ol className="relative space-y-0 border-s border-line ps-4">
            {entries.map((e) => (
              <li key={e.id} className="relative py-2.5">
                <span
                  className={cn(
                    'absolute -start-[21px] top-4 h-2.5 w-2.5 rounded-full border-2 border-surface',
                    e.kind === 'sale' ? 'bg-primary' : e.kind === 'payment' ? 'bg-profit' : 'bg-muted',
                  )}
                />
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-[13px] font-semibold">
                      {e.kind === 'sale' && <ShoppingCart className="h-3.5 w-3.5 shrink-0 text-primary" />}
                      {e.kind === 'payment' && <Banknote className="h-3.5 w-3.5 shrink-0 text-profit" />}
                      {e.title}
                      <span className="text-[11px] font-normal text-muted">{formatDate(e.at)}</span>
                    </p>
                    <p className="mt-0.5 truncate text-[11px] text-muted">{e.detail}</p>
                    {e.kind === 'sale' && (
                      <div className="mt-1 flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const sale = sales.find((s) => s.id === e.id);
                            if (sale) printThermalReceipt(sale, client, settings, client.total_debt);
                          }}
                          className="inline-flex items-center gap-1 text-[10px] font-semibold text-muted transition-colors hover:text-fg"
                        >
                          <Printer className="h-3 w-3" /> حراري
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const sale = sales.find((s) => s.id === e.id);
                            if (sale) printA4Invoice(sale, client, settings);
                          }}
                          className="inline-flex items-center gap-1 text-[10px] font-semibold text-muted transition-colors hover:text-fg"
                        >
                          <Printer className="h-3 w-3" /> A4
                        </button>
                      </div>
                    )}
                    {e.kind === 'payment' && e.detail !== 'دفعة نقدية' && (
                      <p className="text-[10px] text-muted">{e.detail}</p>
                    )}
                  </div>
                  <div className="shrink-0 text-end">
                    <SensitiveAmount
                      value={e.amount}
                      className={cn('text-[13px] font-bold', e.kind === 'payment' && 'text-profit', e.kind === 'opening' && 'text-warn')}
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
