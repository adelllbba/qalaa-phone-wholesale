import { useEffect, useState } from 'react';
import { Printer } from 'lucide-react';
import { toast } from 'sonner';
import { type Client } from '../db/dexie';
import { createClientPayment, errMsg, recomputeClientDebt, round2 } from '../db/ops';
import { useSettingsStore } from '../stores/settings';
import { printPaymentReceipt } from '../utils/print';
import { buildWaLink, debtReminderText } from '../utils/whatsapp';
import { SensitiveAmount } from './SensitiveAmount';
import { Field, Modal, inputCls } from './ui';
import { cn } from '../utils/cn';

interface ClientPaymentModalProps {
  open: boolean;
  onClose: () => void;
  client: Client | null;
}

/** تسجيل دفعة سريعة من عميل — تنقص دينه ذريًا + وصل طباعة + تذكير واتساب */
export function ClientPaymentModal({ open, onClose, client }: ClientPaymentModalProps) {
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const settings = useSettingsStore();

  useEffect(() => {
    if (!open) return;
    setAmount('');
    setNote('');
  }, [open, client]);

  const debt = client?.total_debt ?? 0;
  const paidNum = Number(amount.replace(',', '.')) || 0;
  const newDebt = round2(debt - paidNum);

  const save = async (withReceipt: boolean) => {
    if (!client) return;
    const n = Number(amount.replace(',', '.'));
    setBusy(true);
    try {
      await createClientPayment(client.id, n, note);
      const finalDebt = (await recomputeClientDebt(client.id)) ?? round2(debt - n);
      toast.success(`سُجّلت الدفعة — دين «${client.name}» الآن ${round2(finalDebt)}`);

      if (withReceipt) {
        const updatedClient: Client = { ...client, total_debt: finalDebt };
        printPaymentReceipt(
          { amount: round2(n), note: note.trim(), created_at: new Date().toISOString() },
          updatedClient,
          settings,
          finalDebt,
        );
      }
      onClose();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={`تسجيل دفعة — ${client?.name ?? ''}`}>
      {client && (
        <div className="space-y-4">
          <div className="flex items-center justify-between rounded-lg border border-line bg-bg px-3 py-2.5">
            <span className="text-xs text-muted">الدين الحالي</span>
            <SensitiveAmount
              value={debt}
              className={cn('text-sm font-bold', debt > 0 && 'text-debt', debt < 0 && 'text-profit')}
            />
          </div>

          <Field label="مبلغ الدفعة (د.ج) *" hint="يجب أن يكون أكبر من صفر">
            <div className="flex gap-2">
              <input
                type="number"
                min={0}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className={cn(inputCls, 'num')}
                dir="ltr"
              />
              {debt > 0 && (
                <button
                  type="button"
                  onClick={() => setAmount(String(debt))}
                  className="h-9 shrink-0 rounded-md border border-line px-2.5 text-[12px] font-semibold text-primary transition-colors hover:bg-primary/10"
                >
                  كامل الدين
                </button>
              )}
            </div>
          </Field>
          {paidNum > 0 && (
            <p className="num rounded-md bg-elevated px-2.5 py-1.5 text-[11px] text-muted">
              الدين بعد الدفعة:{' '}
              <SensitiveAmount value={newDebt} className={cn('font-bold', newDebt > 0 ? 'text-debt' : 'text-profit')} />
            </p>
          )}

          <Field label="ملاحظة (اختياري)">
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="مثل: دفعة نقدية باليد"
              className={inputCls}
            />
          </Field>

          {client.whatsapp && paidNum > 0 && (
            <a
              href={buildWaLink(client.whatsapp, debtReminderText(client, newDebt))}
              target="_blank"
              rel="noreferrer"
              className="inline-flex text-[11px] font-semibold text-profit hover:underline"
            >
              إرسال وصل الاستلام عبر واتساب
            </a>
          )}

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={() => void save(false)}
              disabled={busy || !(paidNum > 0)}
              className="flex h-10 flex-1 items-center justify-center rounded-md bg-profit text-sm font-bold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              تسجيل الدفعة
            </button>
            <button
              type="button"
              onClick={() => void save(true)}
              disabled={busy || !(paidNum > 0)}
              title="تسجيل + طباعة وصل حراري"
              className="flex h-10 items-center gap-1.5 rounded-md border border-profit/40 bg-profit/10 px-3 text-[13px] font-bold text-profit transition-colors hover:bg-profit/20 disabled:opacity-50"
            >
              <Printer className="h-4 w-4" /> وصل
            </button>
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="flex h-10 items-center rounded-md border border-line px-4 text-sm text-muted transition-colors hover:bg-elevated hover:text-fg"
            >
              إلغاء
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
